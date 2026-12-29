// 额度中心：各平台余额（能查则查）+ 各模型本应用用量
import { PROVIDERS, PROVIDER_MAP, providerName } from './catalog.js';
import { icon, escapeHtml, timeAgo, toast } from './ui.js';
import { api } from './api.js';

const ui = {
  root: null,
  ctx: null,
  cache: null,
  usage: null,
  error: null,
  refreshing: new Set(),
  allRefreshing: false,
  loadedAt: 0,
  autoRefreshedAt: 0,
  loading: null,
};

function money(n, currency) {
  const sym = currency === 'USD' ? '$' : currency === 'CNY' ? '¥' : '';
  return `${sym}${Number(n).toFixed(2)}`;
}

function statusMeta(r) {
  if (!r) return { text: '尚未查询', cls: 'muted' };
  switch (r.status) {
    case 'ok': return r.stale ? { text: '显示上次结果', cls: 'warn' } : { text: r.unlimited ? '不限额度' : r.supported === false ? '已连接' : '余额已同步', cls: 'ok' };
    case 'unsupported': return { text: '不支持自动查询', cls: 'warn' };
    case 'need_credentials': return { text: r.label || '待配置凭据', cls: 'warn' };
    case 'unconfigured': return { text: '未配置 Key', cls: 'muted' };
    case 'error': return { text: '查询失败', cls: 'err' };
    default: return { text: '未知状态', cls: 'muted' };
  }
}

function quotaBrief(r) {
  if (!r) return '尚未查询';
  if (r.status === 'ok' && typeof r.balance === 'number') return `可用余额 ${money(r.balance, r.currency)}`;
  if (r.status === 'ok' && r.unlimited) return '不限额度';
  if (r.status === 'ok') return r.label || '正常';
  if (r.status === 'unsupported') return '不支持自动查询';
  if (r.status === 'need_credentials') return r.label || '待配置凭据';
  if (r.status === 'unconfigured') return '未配置 Key';
  if (r.status === 'error') return '查询失败';
  return '—';
}

function cardHtml(p, results, config) {
  const r = results[p.id] || null;
  const refreshing = ui.refreshing.has(p.id);
  const st = refreshing ? { text: '查询中…', cls: 'muted', spin: true } : statusMeta(r);
  const keyCfg = config.providers?.[p.id];
  let big;
  if (!r) {
    big = `<span class="quota-big plain">—</span><span class="quota-big-unit">点击「刷新」查询</span>`;
  } else if (r.status === 'ok' && typeof r.balance === 'number') {
    big = `<span class="quota-big">${escapeHtml(money(r.balance, r.currency))}</span><span class="quota-big-unit">${escapeHtml(r.label || '可用余额')}${r.currency ? ` · ${escapeHtml(r.currency)}` : ''}</span>`;
  } else if (r.status === 'ok' && r.unlimited) {
    big = `<span class="quota-big plain">∞ 不限额度</span><span class="quota-big-unit">${escapeHtml(r.label || '')}</span>`;
  } else if (r.status === 'ok') {
    big = `<span class="quota-big plain">${escapeHtml(r.label || '已连接')}</span>`;
  } else if (r.status === 'unsupported') {
    big = `<span class="quota-big plain">无公开余额接口</span>`;
  } else if (r.status === 'need_credentials') {
    big = `<span class="quota-big plain">${escapeHtml(r.label || '待配置凭据')}</span>`;
  } else if (r.status === 'unconfigured') {
    big = `<span class="quota-big plain">未配置 API Key</span>`;
  } else if (r.status === 'error') {
    big = `<span class="quota-big plain" style="color:var(--err)">查询失败</span>`;
  } else {
    big = `<span class="quota-big plain">—</span>`;
  }

  const details = (r?.details || []).map((d) => `<span class="q-detail">${escapeHtml(d.label)} <b>${escapeHtml(d.value)}</b></span>`).join('');
  const canConfigure = p.id !== 'mock';
  const showConfigBtn = ['need_credentials', 'unconfigured', 'unsupported', 'error'].includes(r?.status) || !r;

  return `<article class="quota-card" style="--c:${p.color}">
    <div class="quota-head">
      <div class="quota-name"><span class="pdot"></span><span class="qname">${escapeHtml(p.name)}</span> <small>${escapeHtml(p.sub)}</small></div>
      <span class="q-status ${st.cls}">${st.spin ? '<span class="spinner mini-spinner"></span>' : ''}${escapeHtml(st.text)}</span>
    </div>
    <div class="quota-main">${big}</div>
    ${details ? `<div class="quota-details">${details}</div>` : ''}
    <p class="quota-msg">${escapeHtml(r?.message || (p.billing?.note || ''))}</p>
    <div class="quota-foot">
      <span class="quota-time">${r?.checkedAt ? `更新于 ${escapeHtml(timeAgo(r.checkedAt))}${r.source ? ` · ${escapeHtml(r.source)}` : ''}` : '尚未查询'}</span>
      <span class="quota-foot-actions">
        ${showConfigBtn && canConfigure ? `<button type="button" class="btn-ghost sm" data-act="open-settings" data-id="${p.id}" data-focus="${r?.status === 'need_credentials' ? 'billing' : ''}">${icon('settings', 13)} ${r?.status === 'need_credentials' ? '去填余额凭据' : '配置'}</button>` : ''}
        ${p.id !== 'mock' ? `<button type="button" class="btn-ghost sm" data-act="refresh-one" data-id="${p.id}" ${refreshing ? 'disabled' : ''}>${icon('refresh', 13)} 刷新</button>` : ''}
      </span>
    </div>
  </article>`;
}

function usageTableHtml(usage, results, config) {
  const models = usage.models || [];
  let html = '';
  for (const p of PROVIDERS) {
    const rows = models.filter((m) => m.provider === p.id);
    if (!rows.length) continue;
    const r = results[p.id];
    const cfg = config.providers?.[p.id];
    const keyText = p.id === 'mock' ? '演示模式' : cfg?.hasKey ? 'Key 已配置' : 'Key 未配置';
    const keyCls = p.id === 'mock' || cfg?.hasKey ? 'ok' : 'warn';
    html += `<tr class="group-row">
      <td colspan="6" style="--c:${p.color}"><span class="pdot"></span>${escapeHtml(p.name)} · ${escapeHtml(p.sub)}
        <span style="float:right;font-weight:400;color:var(--text-faint)">${escapeHtml(quotaBrief(r))} · <span class="row-flag ${keyCls}">${keyText}</span></span>
      </td>
    </tr>`;
    for (const m of rows) {
      const used = m.calls > 0;
      html += `<tr>
        <td><div class="m-name">${escapeHtml(m.name)}${m.known ? '' : ' <span class="meta-tag">历史自定义</span>'}</div><div class="m-id">${escapeHtml(m.model)}</div></td>
        <td class="num ${m.calls ? 'strong' : ''}">${m.calls}</td>
        <td class="num ${m.images ? 'strong' : ''}">${m.images}</td>
        <td class="num ${m.errors ? 'err' : ''}">${m.errors}</td>
        <td class="num">${m.lastUsedAt ? escapeHtml(timeAgo(m.lastUsedAt)) : '—'}</td>
        <td class="row-flag ${used ? '' : ''}">${used ? '已使用' : '未使用'}</td>
      </tr>`;
    }
  }
  return html || '<tr><td colspan="6" style="text-align:center;color:var(--text-faint);padding:26px">暂无模型数据</td></tr>';
}

function render() {
  const root = ui.root;
  if (!root || !ui.ctx) return;
  const config = ui.ctx.getConfig() || { providers: {} };
  const results = ui.cache?.results || {};
  const usage = ui.usage || { models: [], totals: { calls: 0, images: 0, errors: 0 }, today: { calls: 0, images: 0, errors: 0 } };

  let cny = 0, usd = 0, hasCny = false, hasUsd = false;
  for (const r of Object.values(results)) {
    if (r?.status === 'ok' && typeof r.balance === 'number') {
      if ((r.currency || 'CNY') === 'CNY') { cny += r.balance; hasCny = true; }
      else if (r.currency === 'USD') { usd += r.balance; hasUsd = true; }
    }
  }
  const balanceText = [hasCny ? `¥${cny.toFixed(2)}` : '', hasUsd ? `$${usd.toFixed(2)}` : ''].filter(Boolean).join('  +  ') || '—';
  const configured = PROVIDERS.filter((p) => p.id !== 'mock' && config.providers?.[p.id]?.hasKey).length;
  const realProviders = PROVIDERS.filter((p) => p.id !== 'mock').length;
  const totals = usage.totals || { calls: 0, images: 0, errors: 0 };
  const today = usage.today || { calls: 0, images: 0, errors: 0 };
  const hasAnyResult = Object.keys(results).length > 0;

  root.innerHTML = `
    <div class="page-head">
      <div>
        <div class="page-kicker">QUOTA &amp; USAGE <span>/ 额度中心</span></div>
        <h1 class="page-title">额度中心<small>平台余额 × 模型用量</small></h1>
        <p class="page-desc">各绘画平台的余额与额度规则不同：火山方舟、阿里百炼的 API Key 不能直接查余额，填写云账号只读 AK/SK 后这里会自动同步云账户可用余额；MiniMax 填写 Admin API Key（管理密钥）后走官方余额接口，订阅 Key（sk-cp-…）则显示 M Plan 周期剩余百分比；OpenAI 兼容服务会自动探测余额接口；Gemini 没有公开余额接口，仅校验 Key 是否有效。下方同时统计每个模型在本应用内的调用与出图数量。</p>
      </div>
      <div style="display:flex;gap:8px;align-items:center">
        <button type="button" class="btn-ghost" data-act="refresh-all" ${ui.allRefreshing ? 'disabled' : ''}>
          ${ui.allRefreshing ? '<span class="spinner mini-spinner"></span> 正在查询全部平台…' : `${icon('refresh', 15)} 刷新全部额度`}
        </button>
      </div>
    </div>

    ${ui.error ? `<div class="error-box" style="max-width:100%;margin-bottom:14px">加载额度数据失败：${escapeHtml(ui.error)}</div>` : ''}

    <div class="quota-summary">
      <div class="qsum-card" style="--c:#8b5cf6">
        <div class="qsum-label">${icon('settings', 14)} 已配置平台</div>
        <div class="qsum-value">${configured}<small>/ ${realProviders} 个平台</small></div>
        <div class="qsum-sub">${configured ? PROVIDERS.filter((p) => p.id !== 'mock' && config.providers?.[p.id]?.hasKey).map((p) => p.name).join(' · ') : '尚未配置 API Key，可在设置中填写'}</div>
      </div>
      <div class="qsum-card" style="--c:#34d399">
        <div class="qsum-label">${icon('wallet', 14)} 可查询余额合计</div>
        <div class="qsum-value">${escapeHtml(balanceText)}</div>
        <div class="qsum-sub">${hasAnyResult ? '来自本次查询成功的平台（不同币种分别显示）' : '点击右上角「刷新全部额度」开始查询'}</div>
      </div>
      <div class="qsum-card" style="--c:#f472b6">
        <div class="qsum-label">${icon('image', 14)} 本应用累计生成</div>
        <div class="qsum-value">${totals.images}<small>张 · 调用 ${totals.calls} 次</small></div>
        <div class="qsum-sub">今日已生成 ${today.images} 张（调用 ${today.calls} 次${today.errors ? `，失败 ${today.errors} 次` : ''}）</div>
      </div>
    </div>

    <div class="quota-grid">
      ${PROVIDERS.map((p) => cardHtml(p, results, config)).join('')}
    </div>

    <section class="tpl-section">
      <div class="tpl-section-head">
        <h2 class="tpl-section-title">${icon('layers', 17)} 各模型本应用用量 <small>按平台分组 · 含目录内全部模型</small></h2>
      </div>
      <div class="quota-table-wrap">
        <div class="quota-table-scroll">
          <table class="quota-table">
            <thead>
              <tr><th>模型</th><th>调用次数</th><th>生成张数</th><th>失败次数</th><th>最近使用</th><th>状态</th></tr>
            </thead>
            <tbody>${usageTableHtml(usage, results, config)}</tbody>
          </table>
        </div>
      </div>
      <p class="quota-note">
        · 用量仅统计在本应用内发起的请求（成功一张记 1 张，失败记 1 次错误），保存在本机 <code>data/usage.json</code>。<br/>
        · 各平台官方并未提供「按模型查看剩余额度 / 免费额度」的公开 API，模型级的精确剩余额度（如免费 token、资源包）请以各平台控制台为准；本页展示的是平台账户余额与本应用用量。<br/>
        · 余额查询均为只读操作，不会产生费用；火山引擎返回「云账户可用余额」（含信控、不含资源包），阿里云返回「账户可用额度」（不含代金券），MiniMax 返回「按量付费钱包余额」（不含资源包 / M Plan 套餐额度 / 积分）或 M Plan 周期剩余百分比（普通 API Key 调用的非正式余额接口可能随官方调整失效，届时请填写 Admin API Key 或到控制台查看）。
      </p>
    </section>`;
}

async function load() {
  if (ui.loading) return ui.loading;
  ui.loading = (async () => {
    try {
      const [cache, usage] = await Promise.all([api.balances(), api.usage()]);
      ui.cache = { updatedAt: cache.updatedAt || null, results: cache.results || {} };
      ui.usage = usage;
      ui.loadedAt = Date.now();
      ui.error = null;
      render();
      // 首次进入 / 缓存超过 60 秒时自动刷新一遍
      if (Date.now() - ui.autoRefreshedAt > 60000) {
        ui.autoRefreshedAt = Date.now();
        refresh(null, true);
      }
    } catch (err) {
      ui.error = err.message || String(err);
      render();
    } finally {
      ui.loading = null;
    }
  })();
  return ui.loading;
}

async function refresh(ids, silent = false) {
  const list = ids && ids.length ? ids : PROVIDERS.filter((p) => p.id !== 'mock').map((p) => p.id);
  for (const id of list) ui.refreshing.add(id);
  if (!ids) ui.allRefreshing = true;
  render();
  try {
    const res = await api.refreshBalances(ids && ids.length ? ids : undefined);
    ui.cache = { updatedAt: res.updatedAt || null, results: res.results || {} };
    try { ui.usage = await api.usage(); } catch { /* ignore */ }
  } catch (err) {
    if (!silent) toast(`刷新额度失败：${err.message}`, 'error');
  } finally {
    for (const id of list) ui.refreshing.delete(id);
    ui.allRefreshing = false;
    render();
  }
}

export function renderQuotaView(root, ctx) {
  ui.root = root;
  ui.ctx = ctx;
  root.onclick = (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    if (act === 'refresh-all') refresh(null);
    else if (act === 'refresh-one') refresh([btn.dataset.id]);
    else if (act === 'open-settings') ctx.openSettings(btn.dataset.id, btn.dataset.focus || null);
    else if (act === 'go-studio') ctx.goStudio();
  };
  render();
  load();
}
