// 本地数据存储：配置、图库、模板、用量、余额缓存（全部落在 data/ 下，JSON 文件）
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { PROVIDERS, PROVIDER_MAP, MODELS } from '../public/js/catalog.js';
import { extForMime, sniffMime } from './image.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(HERE, '..');
export const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const IMAGES_DIR = path.join(DATA_DIR, 'images');

for (const dir of [DATA_DIR, IMAGES_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

const FILE = {
  config: path.join(DATA_DIR, 'config.json'),
  gallery: path.join(DATA_DIR, 'gallery.json'),
  templates: path.join(DATA_DIR, 'templates.json'),
  usage: path.join(DATA_DIR, 'usage.json'),
  balance: path.join(DATA_DIR, 'balance-cache.json'),
};

function readJson(file, fallback) {
  try {
    const text = fs.readFileSync(file, 'utf8');
    if (!text.trim()) return structuredClone(fallback);
    return JSON.parse(text);
  } catch {
    return structuredClone(fallback);
  }
}

function writeJson(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

export function newId(prefix = 'img') {
  return `${prefix}_${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
}

/* ------------------------------------------------------------------ */
/* 配置                                                                */
/* ------------------------------------------------------------------ */

function defaultConfig() {
  const providers = {};
  for (const p of PROVIDERS) {
    if (p.id === 'mock') continue;
    const d = p.defaults || {};
    const item = {
      apiKey: '',
      baseURL: d.baseURL || '',
      visionModel: d.visionModel || '',
    };
    if (p.id === 'openai') item.editMode = d.editMode || 'auto';
    if (p.billing?.type === 'aksk') item.billing = { accessKeyId: '', secretAccessKey: '' };
    if (p.billing?.type === 'adminKey') item.billing = { adminKey: '' };
    providers[p.id] = item;
  }
  return {
    providers,
    defaults: { provider: 'ark', ratio: '1:1', tier: '2K', count: 1, models: {} },
  };
}

function normalizeConfig(raw) {
  const base = defaultConfig();
  if (!raw || typeof raw !== 'object') return base;
  for (const id of Object.keys(base.providers)) {
    const saved = raw.providers?.[id];
    if (!saved || typeof saved !== 'object') continue;
    const target = base.providers[id];
    for (const k of Object.keys(target)) {
      if (k === 'billing') {
        if (saved.billing && typeof saved.billing === 'object') {
          target.billing = {
            accessKeyId: String(saved.billing.accessKeyId || ''),
            secretAccessKey: String(saved.billing.secretAccessKey || ''),
            adminKey: String(saved.billing.adminKey || ''),
          };
        }
      } else if (typeof saved[k] === 'string') {
        target[k] = saved[k];
      }
    }
  }
  if (raw.defaults && typeof raw.defaults === 'object') {
    const d = raw.defaults;
    if (PROVIDER_MAP[d.provider]) base.defaults.provider = d.provider;
    if (typeof d.ratio === 'string') base.defaults.ratio = d.ratio;
    if (typeof d.tier === 'string') base.defaults.tier = d.tier;
    if (Number.isFinite(Number(d.count))) base.defaults.count = Math.min(6, Math.max(1, Math.round(Number(d.count))));
    if (d.models && typeof d.models === 'object') base.defaults.models = { ...d.models };
  }
  // 迁移已下线的旧默认模型 ID（老配置里保存过旧默认值时自动替换为当前可用默认值）
  const MODEL_MIGRATION = {
    ark: { 'doubao-seed-1-6-vision-250815': 'doubao-seed-2-1-turbo-260628' },
  };
  for (const [pid, map] of Object.entries(MODEL_MIGRATION)) {
    const item = base.providers[pid];
    if (item && map[item.visionModel]) item.visionModel = map[item.visionModel];
  }
  return base;
}

export function getConfig() {
  return normalizeConfig(readJson(FILE.config, null));
}

const ENV_KEYS = {
  ark: [['ARK_API_KEY'], ['ARK_BASE_URL']],
};

function envApiKey(id) {
  const p = PROVIDER_MAP[id];
  if (!p?.keyEnv) return '';
  const names = [p.keyEnv];
  if (id === 'gemini') names.push('GOOGLE_API_KEY');
  for (const n of names) {
    const v = process.env[n];
    if (v && v.trim()) return v.trim();
  }
  return '';
}

function envBilling(id) {
  if (id === 'ark') {
    const ak = process.env.VOLC_ACCESS_KEY_ID || process.env.VOLCENGINE_ACCESS_KEY_ID || '';
    const sk = process.env.VOLC_SECRET_ACCESS_KEY || process.env.VOLCENGINE_SECRET_ACCESS_KEY || '';
    if (ak && sk) return { type: 'aksk', accessKeyId: ak, secretAccessKey: sk, source: 'env' };
  }
  if (id === 'dashscope') {
    const ak = process.env.ALIYUN_ACCESS_KEY_ID || process.env.ALIBABA_CLOUD_ACCESS_KEY_ID || '';
    const sk = process.env.ALIYUN_ACCESS_KEY_SECRET || process.env.ALIBABA_CLOUD_ACCESS_KEY_SECRET || '';
    if (ak && sk) return { type: 'aksk', accessKeyId: ak, secretAccessKey: sk, source: 'env' };
  }
  if (id === 'minimax') {
    const adminKey = process.env.MINIMAX_ADMIN_API_KEY || '';
    if (adminKey) return { type: 'adminKey', adminKey, source: 'env' };
  }
  return null;
}

function hintKey(key) {
  if (!key) return '';
  if (key.length <= 10) return '••••••';
  return `${key.slice(0, 4)}••••${key.slice(-4)}`;
}

/** 供服务端调用：拿到完整凭据（含环境变量回退） */
export function getProviderCreds(id) {
  const cfg = getConfig().providers[id] || {};
  const apiKey = (cfg.apiKey || '').trim() || envApiKey(id);
  const keySource = (cfg.apiKey || '').trim() ? 'config' : envApiKey(id) ? 'env' : null;
  const btype = PROVIDER_MAP[id]?.billing?.type;
  let billing = null;
  if (btype === 'aksk' && cfg.billing && cfg.billing.accessKeyId && cfg.billing.secretAccessKey) {
    billing = { type: 'aksk', accessKeyId: cfg.billing.accessKeyId.trim(), secretAccessKey: cfg.billing.secretAccessKey.trim(), source: 'config' };
  } else if (btype === 'adminKey' && cfg.billing && cfg.billing.adminKey) {
    billing = { type: 'adminKey', adminKey: cfg.billing.adminKey.trim(), source: 'config' };
  } else {
    billing = envBilling(id);
  }
  return {
    provider: id,
    apiKey,
    keySource,
    baseURL: (cfg.baseURL || PROVIDER_MAP[id]?.defaults?.baseURL || '').trim(),
    visionModel: (cfg.visionModel || PROVIDER_MAP[id]?.defaults?.visionModel || '').trim(),
    editMode: cfg.editMode || 'auto',
    billing,
  };
}

/** 供前端使用：只回传脱敏信息 */
export function getPublicConfig() {
  const cfg = getConfig();
  const providers = {};
  for (const p of PROVIDERS) {
    if (p.id === 'mock') continue;
    const saved = cfg.providers[p.id] || {};
    const apiKey = (saved.apiKey || '').trim() || envApiKey(p.id);
    const keySource = (saved.apiKey || '').trim() ? 'config' : envApiKey(p.id) ? 'env' : null;
    const btype = p.billing?.type;
    let billing = null;
    if (btype === 'aksk' && saved.billing && saved.billing.accessKeyId && saved.billing.secretAccessKey) {
      billing = { source: 'config', hint: hintKey(saved.billing.accessKeyId) };
    } else if (btype === 'adminKey' && saved.billing && saved.billing.adminKey) {
      billing = { source: 'config', hint: hintKey(saved.billing.adminKey) };
    } else if (envBilling(p.id)) {
      const eb = envBilling(p.id);
      billing = { source: 'env', hint: hintKey(eb.accessKeyId || eb.adminKey || '') };
    }
    providers[p.id] = {
      baseURL: saved.baseURL || p.defaults.baseURL || '',
      visionModel: saved.visionModel || p.defaults.visionModel || '',
      editMode: saved.editMode || 'auto',
      hasKey: Boolean(apiKey),
      keyHint: hintKey(apiKey),
      keySource,
      hasBilling: Boolean(billing),
      billingHint: billing?.hint || '',
      billingSource: billing?.source || null,
    };
  }
  return { providers, defaults: cfg.defaults };
}

export function updateConfig(patch) {
  const cfg = getConfig();
  if (patch && typeof patch === 'object') {
    const pp = patch.providers && typeof patch.providers === 'object' ? patch.providers : {};
    for (const id of Object.keys(pp)) {
      if (!cfg.providers[id]) continue;
      const inc = pp[id] || {};
      const target = cfg.providers[id];
      if (inc.clearKey) target.apiKey = '';
      if (typeof inc.apiKey === 'string' && inc.apiKey.trim()) target.apiKey = inc.apiKey.trim();
      if (typeof inc.baseURL === 'string') target.baseURL = inc.baseURL.trim();
      if (typeof inc.visionModel === 'string') target.visionModel = inc.visionModel.trim();
      if (id === 'openai' && typeof inc.editMode === 'string' && ['auto', 'edits', 'json'].includes(inc.editMode)) {
        target.editMode = inc.editMode;
      }
      if (target.billing) {
        if (inc.clearBilling) {
          target.billing = { accessKeyId: '', secretAccessKey: '', adminKey: '' };
        }
        const b = inc.billing && typeof inc.billing === 'object' ? inc.billing : {};
        if (typeof b.accessKeyId === 'string' && b.accessKeyId.trim()) target.billing.accessKeyId = b.accessKeyId.trim();
        if (typeof b.secretAccessKey === 'string' && b.secretAccessKey.trim()) target.billing.secretAccessKey = b.secretAccessKey.trim();
        if (typeof b.adminKey === 'string' && b.adminKey.trim()) target.billing.adminKey = b.adminKey.trim();
      }
    }
    if (patch.defaults && typeof patch.defaults === 'object') {
      const d = patch.defaults;
      if (PROVIDER_MAP[d.provider]) cfg.defaults.provider = d.provider;
      if (typeof d.ratio === 'string') cfg.defaults.ratio = d.ratio;
      if (typeof d.tier === 'string') cfg.defaults.tier = d.tier;
      if (Number.isFinite(Number(d.count))) cfg.defaults.count = Math.min(6, Math.max(1, Math.round(Number(d.count))));
      if (d.models && typeof d.models === 'object') {
        cfg.defaults.models = { ...cfg.defaults.models, ...d.models };
      }
    }
  }
  writeJson(FILE.config, cfg);
  return getPublicConfig();
}

/* ------------------------------------------------------------------ */
/* 图库                                                                */
/* ------------------------------------------------------------------ */

export function listGallery() {
  const items = readJson(FILE.gallery, []);
  return Array.isArray(items) ? items : [];
}

const galleryLocks = [];
function withGallery(fn) {
  // 简单串行化，避免并发写入互相覆盖
  const run = async () => {
    const items = listGallery();
    const result = await fn(items);
    writeJson(FILE.gallery, items);
    return result;
  };
  const p = (galleryLocks[galleryLocks.length - 1] || Promise.resolve()).then(run, run);
  galleryLocks.push(p.catch(() => {}));
  return p;
}

export function saveImageBuffer(buffer, mime) {
  const realMime = mime && mime !== 'application/octet-stream' ? mime : sniffMime(buffer);
  const id = newId('img');
  const file = `${id}.${extForMime(realMime)}`;
  fs.writeFileSync(path.join(IMAGES_DIR, file), buffer);
  return { id, file, url: `/media/${file}`, mime: realMime };
}

export async function addGalleryItems(records) {
  return withGallery((items) => {
    for (const rec of records) items.unshift(rec);
    return records;
  });
}

export async function updateGalleryItem(id, patch) {
  return withGallery((items) => {
    const item = items.find((x) => x.id === id);
    if (!item) return null;
    if (patch && typeof patch.favorite === 'boolean') item.favorite = patch.favorite;
    return item;
  });
}

export async function removeGalleryItem(id) {
  return withGallery((items) => {
    const idx = items.findIndex((x) => x.id === id);
    if (idx < 0) return null;
    const [removed] = items.splice(idx, 1);
    try {
      if (removed.file) fs.unlinkSync(path.join(IMAGES_DIR, path.basename(removed.file)));
    } catch { /* ignore */ }
    return removed;
  });
}

/* ------------------------------------------------------------------ */
/* 模板                                                                */
/* ------------------------------------------------------------------ */

export function listTemplates() {
  const items = readJson(FILE.templates, []);
  return Array.isArray(items) ? items : [];
}

export async function addTemplate(tpl) {
  const items = listTemplates();
  const item = { ...tpl, id: newId('tpl'), createdAt: new Date().toISOString() };
  items.unshift(item);
  writeJson(FILE.templates, items);
  return item;
}

export async function removeTemplate(id) {
  const items = listTemplates();
  const idx = items.findIndex((x) => x.id === id);
  if (idx < 0) return false;
  items.splice(idx, 1);
  writeJson(FILE.templates, items);
  return true;
}

/* ------------------------------------------------------------------ */
/* 用量统计（本应用内）                                                 */
/* ------------------------------------------------------------------ */

export function recordUsage(provider, model, { images = 0, ok = true } = {}) {
  const data = readJson(FILE.usage, { models: {}, daily: {} });
  if (!data.models) data.models = {};
  if (!data.daily) data.daily = {};
  const key = `${provider}::${model}`;
  const m = data.models[key] || (data.models[key] = { provider, model, calls: 0, images: 0, errors: 0, lastUsedAt: null });
  m.calls += 1;
  if (ok) m.images += images;
  else m.errors += 1;
  m.lastUsedAt = new Date().toISOString();
  const day = m.lastUsedAt.slice(0, 10);
  const d = data.daily[day] || (data.daily[day] = { calls: 0, images: 0, errors: 0 });
  d.calls += 1;
  if (ok) d.images += images;
  else d.errors += 1;
  writeJson(FILE.usage, data);
}

export function getUsageSummary() {
  const data = readJson(FILE.usage, { models: {}, daily: {} });
  const models = Object.values(data.models || {}).map((m) => ({ ...m }));
  const days = Object.entries(data.daily || {})
    .map(([date, v]) => ({ date, ...v }))
    .sort((a, b) => (a.date < b.date ? 1 : -1));
  const totals = models.reduce(
    (acc, m) => ({ calls: acc.calls + m.calls, images: acc.images + m.images, errors: acc.errors + m.errors }),
    { calls: 0, images: 0, errors: 0 },
  );
  const today = new Date().toISOString().slice(0, 10);
  const todayUsage = data.daily?.[today] || { calls: 0, images: 0, errors: 0 };
  // 把模型目录里存在、但还没用过的模型也列出来（标记为 0）
  const catalogModels = [];
  for (const [provider, list] of Object.entries(MODELS)) {
    for (const m of list) {
      if (m.id === '__custom__') continue;
      catalogModels.push({ provider, model: m.id, name: m.name });
    }
  }
  const usageByKey = Object.fromEntries(models.map((m) => [`${m.provider}::${m.model}`, m]));
  const merged = catalogModels.map((cm) => {
    const u = usageByKey[`${cm.provider}::${cm.model}`];
    return {
      provider: cm.provider,
      model: cm.model,
      name: cm.name,
      calls: u?.calls || 0,
      images: u?.images || 0,
      errors: u?.errors || 0,
      lastUsedAt: u?.lastUsedAt || null,
      known: true,
    };
  });
  const knownKeys = new Set(catalogModels.map((cm) => `${cm.provider}::${cm.model}`));
  for (const u of models) {
    const key = `${u.provider}::${u.model}`;
    if (knownKeys.has(key)) continue;
    merged.push({ provider: u.provider, model: u.model, name: u.model, calls: u.calls, images: u.images, errors: u.errors, lastUsedAt: u.lastUsedAt, known: false });
  }
  return { models: merged, totals, today: { date: today, ...todayUsage }, days: days.slice(0, 14) };
}

/* ------------------------------------------------------------------ */
/* 余额缓存                                                            */
/* ------------------------------------------------------------------ */

export function getBalanceCache() {
  const data = readJson(FILE.balance, { updatedAt: null, results: {} });
  return { updatedAt: data.updatedAt || null, results: data.results || {} };
}

export function setBalanceResult(provider, result) {
  const data = readJson(FILE.balance, { updatedAt: null, results: {} });
  if (!data.results) data.results = {};
  data.results[provider] = { checkedAt: new Date().toISOString(), ...result };
  data.updatedAt = new Date().toISOString();
  writeJson(FILE.balance, data);
  return data.results[provider];
}
