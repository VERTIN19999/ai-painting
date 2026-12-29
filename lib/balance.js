// 余额 / 额度查询：能查的平台自动查（AK/SK 签名、第三方余额接口探测），不能查的如实说明
import crypto from 'node:crypto';
import { getProviderCreds, setBalanceResult, getBalanceCache } from './store.js';
import { PROVIDERS } from '../public/js/catalog.js';

function trimSlash(u) {
  return String(u || '').trim().replace(/\/+$/, '');
}

function normalizeMinimaxBase(u) {
  let base = trimSlash(u || 'https://api.minimax.cn');
  base = base.replace(/\/v1$/i, '');
  return base;
}

function num(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function money(v, digits = 2) {
  const n = num(v);
  return n === null ? '—' : n.toFixed(digits);
}

async function fetchJsonOnce(url, { method = 'GET', headers = {}, timeoutMs = 9000 } = {}) {
  try {
    const res = await fetch(url, { method, headers, signal: AbortSignal.timeout(timeoutMs) });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { ok: res.ok, status: res.status, json, text };
  } catch (err) {
    return { ok: false, status: 0, json: null, error: err?.name === 'TimeoutError' ? '请求超时' : err?.cause?.message || err?.message || String(err) };
  }
}

/** 网络抖动时自动重试一次（仅针对超时 / 5xx） */
async function fetchJson(url, opts = {}) {
  let r = await fetchJsonOnce(url, opts);
  if (r.status === 0 || r.status === 502 || r.status === 503 || r.status === 504) {
    await new Promise((resolve) => setTimeout(resolve, 600));
    r = await fetchJsonOnce(url, opts);
  }
  return r;
}

/* ------------------------------------------------------------------ */
/* 火山引擎 费用中心 QueryBalanceAcct（AK/SK，V4 签名）                  */
/* ------------------------------------------------------------------ */

function volcHmac(key, msg) {
  return crypto.createHmac('sha256', key).update(msg).digest();
}

export function signVolcRequest({ accessKeyId, secretAccessKey, action = 'QueryBalanceAcct', version = '2022-01-01', host = 'billing.volcengineapi.com', region = 'cn-beijing', service = 'billing', now = new Date() }) {
  const xDate = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const shortDate = xDate.slice(0, 8);
  const query = `Action=${action}&Version=${version}`;
  const payloadHash = crypto.createHash('sha256').update('').digest('hex');
  const canonicalRequest = ['GET', '/', query, `host:${host}`, `x-date:${xDate}`, '', 'host;x-date', payloadHash].join('\n');
  const crHash = crypto.createHash('sha256').update(canonicalRequest).digest('hex');
  const scope = `${shortDate}/${region}/${service}/request`;
  const stringToSign = ['HMAC-SHA256', xDate, scope, crHash].join('\n');
  let k = volcHmac(secretAccessKey, shortDate);
  k = volcHmac(k, region);
  k = volcHmac(k, service);
  k = volcHmac(k, 'request');
  const signature = crypto.createHmac('sha256', k).update(stringToSign).digest('hex');
  return {
    url: `https://${host}/?${query}`,
    headers: {
      'X-Date': xDate,
      Authorization: `HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=host;x-date, Signature=${signature}`,
    },
  };
}

export async function queryVolcBalance({ accessKeyId, secretAccessKey, now }) {
  const { url, headers } = signVolcRequest({ accessKeyId, secretAccessKey, now });
  const r = await fetchJson(url, { headers });
  if (r.status === 0) throw new Error(`火山引擎接口请求失败：${r.error}`);
  const err = r.json?.ResponseMetadata?.Error;
  if (err) throw new Error(`火山引擎返回错误：${err.Code || ''}${err.Message ? ` ${err.Message}` : ''}`);
  if (!r.ok || !r.json?.Result) throw new Error(`火山引擎接口返回异常（HTTP ${r.status}）`);
  const d = r.json.Result;
  return {
    status: 'ok',
    supported: true,
    balance: num(d.AvailableBalance),
    currency: 'CNY',
    label: '云账户可用余额',
    details: [
      { label: '现金余额', value: `¥${money(d.CashBalance)}` },
      { label: '信控额度', value: `¥${money(d.CreditLimit)}` },
      { label: '冻结金额', value: `¥${money(d.FreezeAmount)}` },
      { label: '欠费金额', value: `¥${money(d.ArrearsBalance)}` },
    ],
    message: '火山引擎云账户可用余额（全产品共享，不含方舟资源包 / 免费额度）',
    source: 'billing.volcengineapi.com · QueryBalanceAcct',
  };
}

/* ------------------------------------------------------------------ */
/* 阿里云 费用中心 QueryAccountBalance（AK/SK，RPC 签名）                */
/* ------------------------------------------------------------------ */

export function pctEncode(str) {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

export function signAliyunRpc({ accessKeyId, secretAccessKey, action = 'QueryAccountBalance', version = '2017-12-14', endpoint = 'business.aliyuncs.com', extra = {}, now = new Date(), nonce }) {
  const params = {
    Action: action,
    Version: version,
    Format: 'JSON',
    AccessKeyId: accessKeyId,
    SignatureMethod: 'HMAC-SHA1',
    SignatureVersion: '1.0',
    SignatureNonce: nonce || crypto.randomUUID(),
    Timestamp: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    ...extra,
  };
  const canonical = Object.keys(params)
    .sort()
    .map((k) => `${pctEncode(k)}=${pctEncode(params[k])}`)
    .join('&');
  const stringToSign = `GET&${pctEncode('/')}&${pctEncode(canonical)}`;
  const signature = crypto.createHmac('sha1', `${secretAccessKey}&`).update(stringToSign).digest('base64');
  return { url: `https://${endpoint}/?${canonical}&Signature=${pctEncode(signature)}`, params, stringToSign };
}

export async function queryAliyunBalance({ accessKeyId, secretAccessKey, intl = false, now }) {
  const endpoint = intl ? 'business.ap-southeast-1.aliyuncs.com' : 'business.aliyuncs.com';
  const { url } = signAliyunRpc({ accessKeyId, secretAccessKey, endpoint, now });
  const r = await fetchJson(url, { timeoutMs: 12000 });
  if (r.status === 0) throw new Error(`阿里云接口请求失败：${r.error}`);
  const j = r.json;
  if (!j || j.Success === false || !j.Data) {
    throw new Error(`阿里云返回错误：${j?.Code || ''}${j?.Message ? ` ${j.Message}` : ''}` || `阿里云接口返回异常（HTTP ${r.status}）`);
  }
  const d = j.Data;
  return {
    status: 'ok',
    supported: true,
    balance: num(d.AvailableAmount),
    currency: d.Currency || 'CNY',
    label: '账户可用额度',
    details: [
      { label: '现金余额', value: `${d.Currency === 'USD' ? '$' : '¥'}${money(d.AvailableCashAmount)}` },
      { label: '信控额度', value: `${d.Currency === 'USD' ? '$' : '¥'}${money(d.CreditAmount)}` },
    ],
    message: '阿里云账户可用额度（不含代金券，全产品共享）',
    source: `business.aliyuncs.com · QueryAccountBalance`,
  };
}

/* ------------------------------------------------------------------ */
/* OpenAI 兼容：自动探测第三方余额接口                                   */
/* ------------------------------------------------------------------ */

function dateStr(d) {
  return d.toISOString().slice(0, 10);
}

async function probeOpenAiBalance({ apiKey, baseURL }) {
  const base = trimSlash(baseURL || 'https://api.openai.com/v1');
  let origin = base;
  let host = '';
  try {
    const u = new URL(base);
    origin = u.origin;
    host = u.hostname;
  } catch { /* ignore */ }
  const headers = { Authorization: `Bearer ${apiKey}` };
  const tried = [];
  const statuses = [];

  // 1) 硅基流动
  if (/siliconflow/i.test(host)) {
    const r = await fetchJson(`${origin}/v1/user/info`, { headers });
    statuses.push(r.status);
    if (r.ok && r.json?.data && num(r.json.data.totalBalance) !== null) {
      const d = r.json.data;
      return {
        status: 'ok', supported: true, balance: num(d.totalBalance), currency: 'CNY', label: '账户余额',
        details: [
          { label: '充值余额', value: `¥${money(d.chargeBalance)}` },
          { label: '赠送余额', value: `¥${money(d.balance)}` },
        ],
        message: '硅基流动账户余额', source: 'siliconflow · /v1/user/info',
      };
    }
    tried.push('siliconflow');
  }

  // 2) OpenRouter
  if (/openrouter/i.test(host)) {
    const k = await fetchJson(`${origin}/api/v1/key`, { headers });
    statuses.push(k.status);
    if (k.ok && k.json?.data) {
      const d = k.json.data;
      const c = await fetchJson(`${origin}/api/v1/credits`, { headers });
      statuses.push(c.status);
      const details = [];
      let balance = null;
      if (c.ok && c.json?.data && num(c.json.data.total_credits) !== null) {
        const total = num(c.json.data.total_credits);
        const used = num(c.json.data.total_usage) || 0;
        balance = total - used;
        details.push({ label: '已用额度', value: `$${money(used)}` }, { label: '累计充值', value: `$${money(total)}` });
      } else if (num(d.limit_remaining) !== null) {
        balance = num(d.limit_remaining);
      }
      if (num(d.usage) !== null) details.push({ label: '当前 Key 已用', value: `$${money(d.usage)}` });
      if (num(d.limit) !== null) details.push({ label: 'Key 额度上限', value: `$${money(d.limit)}` });
      if (balance !== null) {
        return {
          status: 'ok', supported: true, balance, currency: 'USD', label: c.ok ? '账户 Credits 余额' : 'Key 剩余额度',
          details, message: 'OpenRouter 额度（1 credit = $1）', source: c.ok ? 'openrouter · /api/v1/credits' : 'openrouter · /api/v1/key',
        };
      }
    }
    tried.push('openrouter');
  }

  // 3) 通用探测（并行）
  const end = new Date();
  const start = new Date(end.getTime() - 90 * 24 * 3600 * 1000);
  const qs = `start_date=${dateStr(start)}&end_date=${dateStr(end)}`;

  const billingSubscription = async () => {
    const s = await fetchJson(`${base}/dashboard/billing/subscription`, { headers });
    statuses.push(s.status);
    if (!s.ok || !s.json || num(s.json.hard_limit_usd) === null) return null;
    const hard = num(s.json.hard_limit_usd);
    const u = await fetchJson(`${base}/dashboard/billing/usage?${qs}`, { headers });
    statuses.push(u.status);
    const usedCents = u.ok && u.json ? num(u.json.total_usage) : null;
    const used = usedCents === null ? null : usedCents / 100;
    if (hard >= 1e8) {
      return {
        status: 'ok', supported: true, balance: null, unlimited: true, currency: 'USD', label: '不限额度令牌',
        details: used === null ? [] : [{ label: '累计已用', value: `$${money(used)}` }],
        message: '该令牌为不限额度（中转站无限额度令牌）', source: 'dashboard/billing',
      };
    }
    if (used === null) {
      return {
        status: 'ok', supported: true, balance: null, currency: 'USD', label: '令牌额度',
        details: [{ label: '总额度', value: `$${money(hard)}` }],
        message: '已取到总额度，但用量接口不可用，无法计算剩余额度', source: 'dashboard/billing/subscription',
      };
    }
    return {
      status: 'ok', supported: true, balance: hard - used, currency: 'USD', label: '令牌剩余额度',
      details: [{ label: '总额度', value: `$${money(hard)}` }, { label: '已用', value: `$${money(used)}` }],
      message: 'one-api / new-api 兼容计费接口（总额度 − 已用）', source: 'dashboard/billing',
    };
  };

  const genericBalance = async () => {
    const r = await fetchJson(`${base}/balance`, { headers });
    statuses.push(r.status);
    if (r.ok && r.json && num(r.json.balance) !== null) {
      const details = [];
      if (num(r.json.total_balance) !== null) details.push({ label: '总余额', value: `${r.json.currency === 'CNY' ? '¥' : '$'}${money(r.json.total_balance)}` });
      if (num(r.json.reserved_balance) !== null) details.push({ label: '临时预留', value: `${r.json.currency === 'CNY' ? '¥' : '$'}${money(r.json.reserved_balance)}` });
      return {
        status: 'ok', supported: true, balance: num(r.json.balance), currency: r.json.currency || 'USD', label: '账户余额',
        details, message: '钱包余额（GET /balance）', source: '/balance',
      };
    }
    return null;
  };

  const deepseekBalance = async () => {
    const r = await fetchJson(`${origin}/user/balance`, { headers });
    statuses.push(r.status);
    const infos = r.ok ? r.json?.balance_infos : null;
    if (Array.isArray(infos) && infos.length && num(infos[0].total_balance) !== null) {
      const d = infos[0];
      return {
        status: 'ok', supported: true, balance: num(d.total_balance), currency: d.currency || 'CNY', label: '账户余额',
        details: [
          { label: '充值余额', value: money(d.topped_up_balance) },
          { label: '赠送余额', value: money(d.granted_balance) },
        ],
        message: '账户余额（/user/balance）', source: '/user/balance',
      };
    }
    return null;
  };

  const usageBalance = async () => {
    const r = await fetchJson(`${base}/usage`, { headers });
    statuses.push(r.status);
    if (r.ok && r.json && num(r.json.balance) !== null) {
      return {
        status: 'ok', supported: true, balance: num(r.json.balance), currency: r.json.currency || 'USD', label: '钱包余额',
        details: [], message: '钱包余额（GET /usage）', source: '/usage',
      };
    }
    return null;
  };

  const settled = await Promise.allSettled([billingSubscription(), genericBalance(), deepseekBalance(), usageBalance()]);
  const picked = settled.map((s) => (s.status === 'fulfilled' ? s.value : null)).find(Boolean);
  if (picked) return picked;

  const httpStatuses = statuses.filter((st) => st > 0);
  if (httpStatuses.length && httpStatuses.every((st) => st === 401 || st === 403)) {
    return {
      status: 'error', supported: false, balance: null, label: 'Key 校验失败',
      message: `API Key 无效或没有权限（HTTP ${httpStatuses.includes(401) ? 401 : 403}），请检查设置中的 Key 是否正确`,
      source: 'auto-probe',
    };
  }
  if (/openai\.com$/i.test(host)) {
    return {
      status: 'unsupported', supported: false, balance: null, label: '无公开余额接口',
      message: 'OpenAI 官方未向普通 API Key 开放余额查询，请在 platform.openai.com 的 Usage / Billing 查看',
      source: 'auto-probe',
    };
  }
  return {
    status: 'unsupported', supported: false, balance: null, label: '未探测到余额接口',
    message: `未在该服务商探测到可用的余额接口${tried.length ? `（已尝试：${tried.join('、')}）` : ''}，请在服务商控制台查看额度`,
    source: 'auto-probe',
  };
}

/* ------------------------------------------------------------------ */
/* MiniMax：官方 Admin API 余额 / M Plan 周期额度 / 普通 Key 余额探测       */
/* ------------------------------------------------------------------ */

function mmDetails(j, cur) {
  const sym = cur === 'USD' ? '$' : '¥';
  const items = [];
  const add = (label, v) => {
    if (num(v) !== null) items.push({ label, value: `${sym}${money(v)}` });
  };
  add('现金余额', j.cash_balance);
  add('代金券余额', j.voucher_balance);
  add('授信 / 透支额度', j.overdraft_limit != null ? j.overdraft_limit : j.credit_balance);
  add('欠费金额', j.owed_amount);
  return items;
}

function minimaxAdminResult(j) {
  const cur = j.currency || 'CNY';
  return {
    status: 'ok', supported: true, balance: num(j.available_amount), currency: cur, label: '按量付费可用余额',
    details: mmDetails(j, cur),
    message: 'MiniMax 按量付费钱包余额（不含资源包、M Plan 套餐额度与积分）',
    source: '/v1/admin/balance',
  };
}

function parseMiniMaxPlan(j) {
  const arr = j?.model_remains;
  if (!Array.isArray(arr) || !arr.length) return null;
  const m = arr.find((x) => x && x.model_name === 'general') || arr[0] || {};
  const pct = (v) => {
    const n = parseFloat(String(v ?? '').replace('%', ''));
    return Number.isFinite(n) ? n : null;
  };
  const left = (remKey, totalKey, usedKey) => {
    const rem = pct(m[remKey]);
    if (rem !== null) return rem;
    const total = pct(m[totalKey]);
    const used = pct(m[usedKey]);
    if (total !== null && used !== null) return Math.max(0, total - used);
    return null;
  };
  const intervalLeft = left('current_interval_remaining_percent', 'current_interval_total_percent', 'current_interval_used_percent');
  const weeklyLeft = left('current_weekly_remaining_percent', 'current_weekly_total_percent', 'current_weekly_used_percent');
  const details = [];
  if (intervalLeft !== null) details.push({ label: '5 小时窗口剩余', value: `${Math.round(intervalLeft)}%` });
  if (weeklyLeft !== null) details.push({ label: '周窗口剩余', value: `${Math.round(weeklyLeft)}%` });
  const exhausted = m.current_interval_status === 2 || m.current_weekly_status === 2;
  if (!details.length && !exhausted) return null;
  if (!details.length) details.push({ label: '状态', value: '额度已用尽' });
  return {
    status: 'ok', supported: true, balance: null, label: 'M Plan 周期额度', details,
    message: `MiniMax M Plan 订阅额度（周期剩余百分比，非账户余额）${m.current_interval_status === 2 ? ' · 5 小时窗口已用尽' : ''}${m.current_weekly_status === 2 ? ' · 周窗口已用尽' : ''}`,
    source: 'token_plan/remains',
  };
}

export async function probeMinimax({ apiKey, baseURL, billing }) {
  const base = normalizeMinimaxBase(baseURL || 'https://api.minimax.cn');
  let origin = base;
  try {
    origin = new URL(base).origin;
  } catch { /* ignore */ }
  const headers = { Authorization: `Bearer ${apiKey}` };
  const adminKey = billing?.adminKey || '';
  const failText = (r) =>
    r.status === 0 ? `失败（${r.error || '网络错误'}）` : r.status === 401 || r.status === 403 ? `无权限（HTTP ${r.status}）` : `HTTP ${r.status}`;

  // 1) 官方 Admin API：/v1/admin/balance（Admin API Key）
  if (adminKey) {
    const r = await fetchJson(`${base}/v1/admin/balance`, { headers: { Authorization: `Bearer ${adminKey}` }, timeoutMs: 15000 });
    if (r.ok && r.json && num(r.json.available_amount) !== null) return minimaxAdminResult(r.json);
    const msg = r.json?.base_resp?.status_msg || r.json?.error?.message || r.json?.message || r.error || `HTTP ${r.status}`;
    return { status: 'error', supported: false, balance: null, label: '余额查询失败', message: `MiniMax Admin API 查询失败：${msg}`, source: '/v1/admin/balance' };
  }

  const tried = [];
  let networkFailures = 0;
  let permissionHint = false;

  if (/^sk-cp/i.test(apiKey)) {
    // 2) 订阅 Key（sk-cp-…）：M Plan 周期额度
    const a = await fetchJson(`${base}/backend/account/token_plan/remains_percent`, { headers, timeoutMs: 15000 });
    const p1 = a.ok ? parseMiniMaxPlan(a.json) : null;
    if (p1) return p1;
    tried.push(a.ok ? 'M Plan 额度接口：无额度数据' : `M Plan 额度接口${failText(a)}`);
    const b = await fetchJson(`${base}/v1/token_plan/remains`, { headers, timeoutMs: 15000 });
    const p2 = b.ok ? parseMiniMaxPlan(b.json) : null;
    if (p2) return p2;
    tried.push(b.ok ? '/v1/token_plan/remains：无额度数据' : `/v1/token_plan/remains ${failText(b)}`);
    if (a.status === 0) networkFailures += 1;
    if (b.status === 0) networkFailures += 1;
  } else {
    // 3) 按量付费 Key：账户余额接口（实测 Bearer API Key 可直接查询）
    const q = await fetchJson(`${origin}/account/query_balance`, { headers, timeoutMs: 15000 });
    if (q.ok && q.json) {
      const j = q.json;
      const br = j.base_resp;
      const avail = num(j.available_amount ?? j.available_balance ?? j.balance);
      if (avail !== null) {
        const cur = j.currency || 'CNY';
        return {
          status: 'ok', supported: true, balance: avail, currency: cur, label: '账户余额',
          details: mmDetails(j, cur), message: 'MiniMax 按量付费账户余额', source: '/account/query_balance',
        };
      }
      if (br && br.status_code && br.status_code !== 0) tried.push(`/account/query_balance：${br.status_msg || `code ${br.status_code}`}`);
      else tried.push('/account/query_balance：返回格式无法识别');
    } else {
      tried.push(`/account/query_balance ${failText(q)}`);
      if (q.status === 0) networkFailures += 1;
    }
    const a = await fetchJson(`${base}/v1/admin/balance`, { headers, timeoutMs: 15000 });
    if (a.ok && a.json && num(a.json.available_amount) !== null) return minimaxAdminResult(a.json);
    const aerr = a.json?.error || {};
    if (a.status === 0) networkFailures += 1;
    if (a.status === 403 || /token_type_mismatch|not an admin key/i.test(`${aerr.code || ''} ${aerr.message || ''}`)) permissionHint = true;
    tried.push(`/v1/admin/balance ${permissionHint ? '需要 Admin Key' : failText(a)}`);
  }

  // 纯网络失败：不要误报「待配置 Admin Key」
  if (networkFailures >= 2 || (networkFailures >= 1 && tried.every((t) => /失败（/.test(t)))) {
    return {
      status: 'error', supported: false, balance: null, label: '查询失败',
      details: [{ label: '自动探测', value: tried.join('；') }],
      message: '查询 MiniMax 额度时网络请求失败（已自动重试仍未成功），请检查本机网络后点「刷新」重试',
    };
  }
  return {
    status: 'need_credentials', supported: false, balance: null, label: '待配置 Admin Key', hint: 'billing',
    details: [{ label: '自动探测（余额接口）', value: tried.join('；') }],
    message: permissionHint
      ? '你的 MiniMax API Key 已连接、可正常生图，但它不是 Admin Key，无法调用官方余额接口；可在「设置 → MiniMax」填写 Admin API Key（管理密钥）后查询按量付费余额，或到 MiniMax 控制台查看。'
      : '暂未查询到 MiniMax 余额。在「设置 → MiniMax」填写 Admin API Key（管理密钥）后，可通过官方 /v1/admin/balance 查询按量付费余额；订阅 Key（sk-cp-…）可查询 M Plan 周期额度百分比',
  };
}

/* ------------------------------------------------------------------ */
/* Gemini：无余额接口，只校验 Key                                         */
/* ------------------------------------------------------------------ */

async function probeGemini({ apiKey, baseURL }) {
  const base = trimSlash(baseURL || 'https://generativelanguage.googleapis.com');
  const r = await fetchJson(`${base}/v1beta/models?pageSize=50`, { headers: { 'x-goog-api-key': apiKey }, timeoutMs: 12000 });
  if (r.status === 0) return { status: 'error', supported: false, message: `Gemini 接口请求失败：${r.error}` };
  if (!r.ok) {
    const msg = r.json?.error?.message || `API Key 校验失败（HTTP ${r.status}）`;
    return { status: 'error', supported: false, balance: null, label: 'Key 校验失败', message: msg, source: '/v1beta/models' };
  }
  const count = Array.isArray(r.json?.models) ? r.json.models.length : null;
  return {
    status: 'unsupported', supported: false, balance: null, label: '无公开余额接口',
    details: [{ label: 'API Key', value: `有效${count !== null ? ` · 可见模型 ${count} 个` : ''}` }],
    message: 'Google 未提供余额查询 API，请在 Google AI Studio 查看用量与账单（Google Cloud 项目账单）',
    source: '/v1beta/models',
  };
}

/* ------------------------------------------------------------------ */
/* 统一入口                                                            */
/* ------------------------------------------------------------------ */

export async function queryProviderBalance(id) {
  const creds = getProviderCreds(id);
  let result;
  try {
    if (id === 'mock') {
      result = { status: 'ok', supported: false, balance: null, label: '演示模式', message: '占位图生成不调用模型、不计费，无额度限制', source: 'demo' };
    } else if (!creds.apiKey) {
      result = { status: 'unconfigured', supported: false, message: '尚未配置 API Key，请到「设置」填写', source: null };
    } else if (id === 'ark') {
      if (!creds.billing) {
        result = {
          status: 'need_credentials', supported: false, label: '待配置 AK/SK', hint: 'billing',
          details: [{ label: 'API Key', value: '已配置，可正常生图' }, { label: '余额凭据', value: '未配置' }],
          message: 'API Key 已连接，可正常生成图片；但方舟的账户余额需要额外填写火山引擎只读 AK/SK 才能查询（设置 → 火山方舟 → 余额查询凭据）',
        };
      } else {
        result = await queryVolcBalance(creds.billing);
      }
    } else if (id === 'dashscope') {
      if (!creds.billing) {
        result = {
          status: 'need_credentials', supported: false, label: '待配置 AK/SK', hint: 'billing',
          details: [{ label: 'API Key', value: '已配置，可正常生图' }, { label: '余额凭据', value: '未配置' }],
          message: 'API Key 已连接，可正常生成图片；但百炼的账户余额需要额外填写阿里云只读 AK/SK 才能查询（设置 → 阿里百炼 → 余额查询凭据，建议用只读 RAM 子用户）',
        };
      } else {
        result = await queryAliyunBalance({ ...creds.billing, intl: /dashscope-intl/i.test(creds.baseURL || '') });
      }
    } else if (id === 'minimax') {
      result = await probeMinimax({ apiKey: creds.apiKey, baseURL: creds.baseURL, billing: creds.billing });
    } else if (id === 'gemini') {
      result = await probeGemini(creds);
    } else if (id === 'openai') {
      result = await probeOpenAiBalance(creds);
    } else {
      result = { status: 'unsupported', supported: false, message: '未知平台' };
    }
  } catch (err) {
    result = { status: 'error', supported: false, balance: null, message: err?.message || String(err) };
  }
  // 本次刷新失败时，保留上次成功查询到的余额，避免卡片一下变成「查询失败」什么也看不到
  const prev = getBalanceCache().results?.[id];
  if (result.status === 'error' && prev && prev.status === 'ok') {
    result = {
      ...prev,
      stale: true,
      lastError: result.message || '刷新失败',
      lastAttemptAt: new Date().toISOString(),
      message: `${prev.message || ''}（本次刷新失败：${result.message || '网络错误'}；当前显示上次成功结果）`,
    };
  }
  return setBalanceResult(id, result);
}

export async function refreshBalances(ids) {
  const list = Array.isArray(ids) && ids.length ? ids : PROVIDERS.map((p) => p.id);
  await Promise.all(
    list.map(async (id) => {
      try {
        await queryProviderBalance(id);
      } catch { /* queryProviderBalance 已兜底 */ }
    }),
  );
  return getBalanceCache();
}
