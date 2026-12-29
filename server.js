// 画境 · 本地 AI 绘画工坊 —— 零依赖 Node 服务器
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';

import {
  PROVIDER_MAP,
  STYLE_MAP,
  modelCapabilities,
} from './public/js/catalog.js';
import {
  PUBLIC_DIR,
  DATA_DIR,
  IMAGES_DIR,
  getPublicConfig,
  updateConfig,
  getProviderCreds,
  listGallery,
  addGalleryItems,
  updateGalleryItem,
  removeGalleryItem,
  saveImageBuffer,
  listTemplates,
  addTemplate,
  removeTemplate,
  recordUsage,
  getUsageSummary,
  getBalanceCache,
} from './lib/store.js';
import { runGeneration, describeImage, buildFinalPrompt, applyNegativeCompat, ProviderError } from './lib/providers.js';
import { refreshBalances } from './lib/balance.js';
import { sniffMime, probeSize, extForMime } from './lib/image.js';

const PORT_START = Number(process.env.PORT || 8787);
const HOST = '127.0.0.1';
const MAX_BODY = 160 * 1024 * 1024;
const SERVER_INFO_FILE = path.join(DATA_DIR, 'server.json');

function writeServerInfo(port) {
  try {
    fs.writeFileSync(SERVER_INFO_FILE, JSON.stringify({ pid: process.pid, port, url: `http://${HOST}:${port}`, startedAt: new Date().toISOString() }));
  } catch { /* ignore */ }
}

function cleanupServerInfo() {
  try {
    const info = JSON.parse(fs.readFileSync(SERVER_INFO_FILE, 'utf8'));
    if (info.pid === process.pid) fs.unlinkSync(SERVER_INFO_FILE);
  } catch { /* ignore */ }
}
process.on('exit', cleanupServerInfo);
process.on('SIGINT', () => { cleanupServerInfo(); process.exit(0); });
process.on('SIGTERM', () => { cleanupServerInfo(); process.exit(0); });

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8',
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req, limit = MAX_BODY) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new HttpError(413, '请求体过大（图片太多或太大），请减少数量或压缩图片'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJsonBody(req) {
  const buf = await readBody(req);
  if (!buf.length) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw new HttpError(400, '请求体不是合法的 JSON');
  }
}

function parseSizeLabel(label) {
  if (!label) return null;
  const m = /^(\d+)\s*[x*×]\s*(\d+)$/i.exec(String(label).trim());
  if (!m) return null;
  return { width: Number(m[1]), height: Number(m[2]) };
}

function normalizeItem(item) {
  return { ...item, url: `/media/${item.file}` };
}

/* ------------------------------------------------------------------ */
/* API 处理                                                            */
/* ------------------------------------------------------------------ */

async function handleGenerate(body) {
  const providerId = String(body.provider || '').trim();
  if (!PROVIDER_MAP[providerId]) throw new HttpError(400, '未知的绘画平台');
  const model = String(body.model || '').trim();
  if (!model) throw new HttpError(400, '请先选择模型');
  const mode = ['t2i', 'img2img', 'inpaint'].includes(body.mode) ? body.mode : 't2i';
  const userPrompt = String(body.userPrompt ?? body.prompt ?? '').trim();
  const styleIds = Array.isArray(body.styles) ? body.styles.slice(0, 3) : [];
  const styles = styleIds.map((id) => STYLE_MAP[id]).filter(Boolean);
  if (mode !== 'inpaint' && !userPrompt) throw new HttpError(400, '请先输入提示词');
  if (mode === 'inpaint' && !userPrompt) throw new HttpError(400, '请填写局部重绘的修改要求');
  if (mode === 'inpaint' && !(Array.isArray(body.images) && body.images.length)) throw new HttpError(400, '局部重绘缺少原图');

  const basePrompt = mode === 'inpaint' ? userPrompt : buildFinalPrompt(userPrompt, styles.map((s) => s.fragment));
  const negativePrompt = String(body.negativePrompt || '').trim();
  // 有原生 negative_prompt 的模型直接走参数；其余平台按勾选的「兼容模式」附到提示词末尾
  const negApplied = applyNegativeCompat({
    provider: providerId,
    model,
    prompt: basePrompt,
    negativePrompt,
    negativeCompat: body.negativeCompat !== false,
  });
  const finalPrompt = negApplied.prompt;
  const creds = getProviderCreds(providerId);
  const params = {
    model,
    prompt: finalPrompt,
    userPrompt,
    negativePrompt,
    ratio: body.ratio || '1:1',
    tier: body.tier || '2K',
    mode,
    images: Array.isArray(body.images) ? body.images : [],
    mask: body.mask || null,
    seed: body.seed === '' || body.seed === undefined ? undefined : body.seed,
    promptExtend: body.promptExtend !== false,
  };

  const started = Date.now();
  let result;
  try {
    result = await runGeneration({ provider: providerId, creds, params });
  } catch (err) {
    recordUsage(providerId, model, { images: 0, ok: false });
    throw err;
  }

  const saved = [];
  for (const img of result.images || []) {
    const buffer = img.buffer;
    const mime = img.mime && img.mime !== 'application/octet-stream' ? img.mime : sniffMime(buffer);
    const stored = saveImageBuffer(buffer, mime);
    const probed = probeSize(buffer, mime) || parseSizeLabel(result.meta?.size);
    saved.push({
      id: stored.id,
      file: stored.file,
      mime: stored.mime,
      prompt: userPrompt,
      fullPrompt: finalPrompt,
      revisedPrompt: result.meta?.revisedPrompt || null,
      negativePrompt: params.negativePrompt,
      negativeMode: negApplied.mode,
      styles: styles.map((s) => ({ id: s.id, name: s.name })),
      provider: providerId,
      model,
      mode,
      ratio: params.ratio,
      tier: params.tier,
      seed: params.seed ?? null,
      width: probed?.width || null,
      height: probed?.height || null,
      favorite: false,
      createdAt: new Date().toISOString(),
      durationMs: Date.now() - started,
      demo: providerId === 'mock' || Boolean(result.meta?.demo),
    });
  }
  if (!saved.length) throw new HttpError(502, '模型没有返回任何图片');
  await addGalleryItems(saved);
  recordUsage(providerId, model, { images: saved.length, ok: true });

  return {
    ok: true,
    images: saved.map(normalizeItem),
    meta: {
      provider: providerId,
      model,
      mode,
      durationMs: Date.now() - started,
      size: result.meta?.size || null,
      revisedPrompt: result.meta?.revisedPrompt || null,
      text: result.meta?.text || null,
      notice: result.meta?.notice || null,
    },
  };
}

async function handleDescribe(body) {
  const providerId = String(body.provider || '').trim();
  if (!PROVIDER_MAP[providerId]) throw new HttpError(400, '未知平台');
  const image = body.image;
  if (typeof image !== 'string' || image.length < 32) throw new HttpError(400, '缺少要反推的图片');
  const creds = getProviderCreds(providerId);
  const result = await describeImage({ provider: providerId, creds, image, lang: body.lang === 'en' ? 'en' : 'zh' });
  return { ok: true, text: result.text };
}

async function handleConfigPut(body) {
  const updated = updateConfig(body);
  return { ok: true, config: updated };
}

async function handleBalanceRefresh(body) {
  const ids = Array.isArray(body?.ids) ? body.ids.filter((id) => PROVIDER_MAP[id]) : undefined;
  const cache = await refreshBalances(ids);
  return { ok: true, ...cache };
}

/* ------------------------------------------------------------------ */
/* 路由                                                                */
/* ------------------------------------------------------------------ */

async function handleApi(req, res, url) {
  const { pathname } = url;
  const method = req.method || 'GET';

  // 只允许本机访问（Host 校验，防止 DNS 重绑定）
  const hostHeader = String(req.headers.host || '');
  if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(hostHeader)) {
    return sendJson(res, 403, { ok: false, error: { message: '仅允许本机访问' } });
  }

  if (pathname === '/api/health' && method === 'GET') {
    return sendJson(res, 200, { ok: true, app: 'huajing', version: '1.2.1', time: new Date().toISOString() });
  }

  if (pathname === '/api/shutdown' && method === 'POST') {
    sendJson(res, 200, { ok: true });
    // 等响应发送完再退出后台服务（由「退出画境」按钮触发）
    setTimeout(() => {
      cleanupServerInfo();
      process.exit(0);
    }, 250);
    return;
  }

  if (pathname === '/api/config') {
    if (method === 'GET') return sendJson(res, 200, { ok: true, config: getPublicConfig() });
    if (method === 'PUT' || method === 'POST') {
      const body = await readJsonBody(req);
      return sendJson(res, 200, await handleConfigPut(body));
    }
  }

  if (pathname === '/api/generate' && method === 'POST') {
    const body = await readJsonBody(req);
    return sendJson(res, 200, await handleGenerate(body));
  }

  if (pathname === '/api/describe' && method === 'POST') {
    const body = await readJsonBody(req);
    return sendJson(res, 200, await handleDescribe(body));
  }

  if (pathname === '/api/gallery') {
    if (method === 'GET') {
      const items = listGallery().map(normalizeItem);
      return sendJson(res, 200, { ok: true, items, total: items.length });
    }
  }
  const galleryMatch = /^\/api\/gallery\/([A-Za-z0-9_-]+)$/.exec(pathname);
  if (galleryMatch) {
    const id = galleryMatch[1];
    if (method === 'PATCH' || method === 'PUT') {
      const body = await readJsonBody(req);
      const item = await updateGalleryItem(id, body);
      if (!item) return sendJson(res, 404, { ok: false, error: { message: '图片不存在' } });
      return sendJson(res, 200, { ok: true, item: normalizeItem(item) });
    }
    if (method === 'DELETE') {
      const removed = await removeGalleryItem(id);
      if (!removed) return sendJson(res, 404, { ok: false, error: { message: '图片不存在' } });
      return sendJson(res, 200, { ok: true });
    }
  }

  if (pathname === '/api/templates') {
    if (method === 'GET') return sendJson(res, 200, { ok: true, items: listTemplates() });
    if (method === 'POST') {
      const body = await readJsonBody(req);
      const name = String(body.name || '').trim() || String(body.prompt || '').trim().slice(0, 14) || '未命名模板';
      const prompt = String(body.prompt || '').trim();
      if (!prompt) throw new HttpError(400, '模板提示词不能为空');
      const item = await addTemplate({
        name: name.slice(0, 40),
        prompt: prompt.slice(0, 4000),
        negativePrompt: String(body.negativePrompt || '').slice(0, 2000),
        provider: PROVIDER_MAP[body.provider] ? body.provider : 'ark',
        model: String(body.model || '').slice(0, 120),
        ratio: String(body.ratio || '1:1'),
        tier: String(body.tier || '2K'),
        count: Math.min(6, Math.max(1, Number(body.count) || 1)),
        styles: Array.isArray(body.styles) ? body.styles.filter((s) => STYLE_MAP[s]).slice(0, 3) : [],
      });
      return sendJson(res, 200, { ok: true, item });
    }
  }
  const tplMatch = /^\/api\/templates\/([A-Za-z0-9_-]+)$/.exec(pathname);
  if (tplMatch && method === 'DELETE') {
    const ok = await removeTemplate(tplMatch[1]);
    if (!ok) return sendJson(res, 404, { ok: false, error: { message: '模板不存在' } });
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === '/api/balances' && method === 'GET') {
    return sendJson(res, 200, { ok: true, ...getBalanceCache() });
  }
  if (pathname === '/api/balances/refresh' && method === 'POST') {
    const body = await readJsonBody(req);
    return sendJson(res, 200, await handleBalanceRefresh(body));
  }
  if (pathname === '/api/usage' && method === 'GET') {
    return sendJson(res, 200, { ok: true, ...getUsageSummary() });
  }

  return sendJson(res, 404, { ok: false, error: { message: '接口不存在' } });
}

/* ------------------------------------------------------------------ */
/* 静态文件                                                            */
/* ------------------------------------------------------------------ */

async function serveFile(res, filePath, { cache = 'no-cache' } = {}) {
  let stat;
  try {
    stat = await fsp.stat(filePath);
  } catch {
    return false;
  }
  if (!stat.isFile()) return false;
  const ext = path.extname(filePath).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const headers = {
    'Content-Type': type,
    'Content-Length': stat.size,
    'Cache-Control': cache,
    'X-Content-Type-Options': 'nosniff',
  };
  res.writeHead(200, headers);
  fs.createReadStream(filePath).pipe(res);
  return true;
}

async function handleStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Method Not Allowed');
  }
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400);
    return res.end('Bad Request');
  }

  if (pathname.startsWith('/media/')) {
    const name = path.basename(pathname.slice('/media/'.length));
    if (!name || name.startsWith('.')) {
      res.writeHead(404);
      return res.end('Not Found');
    }
    const ok = await serveFile(res, path.join(IMAGES_DIR, name), { cache: 'public, max-age=31536000, immutable' });
    if (!ok) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
    }
    return;
  }

  if (pathname === '/') pathname = '/index.html';
  const safePath = path.normalize(pathname).replace(/^([/\\])+/, '');
  const filePath = path.join(PUBLIC_DIR, safePath);
  if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== PUBLIC_DIR) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  const ok = await serveFile(res, filePath);
  if (!ok) {
    // SPA 回退：无扩展名的路径回 index.html
    if (!path.extname(pathname)) {
      const fallback = await serveFile(res, path.join(PUBLIC_DIR, 'index.html'));
      if (fallback) return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  }
}

/* ------------------------------------------------------------------ */
/* 服务器                                                              */
/* ------------------------------------------------------------------ */

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
    } else {
      await handleStatic(req, res, url);
    }
  } catch (err) {
    if (res.headersSent) {
      try { res.end(); } catch { /* ignore */ }
      return;
    }
    let status = 500;
    if (err instanceof HttpError) status = err.status;
    else if (err instanceof ProviderError) {
      if (err.status >= 400 && err.status < 600) status = err.status;
      else if (err.code === 'NETWORK') status = 502;
      else status = 400;
    }
    const payload = {
      ok: false,
      error: {
        message: err?.message || '服务器内部错误',
        status: err?.status || status,
        code: err?.code || '',
        hint: err?.hint || '',
        ...(err instanceof ProviderError && err.raw ? { raw: typeof err.raw === 'string' ? err.raw.slice(0, 600) : err.raw } : {}),
      },
    };
    if (!(err instanceof HttpError) && !(err instanceof ProviderError)) {
      console.error('[server] 未处理错误：', err);
    } else {
      console.warn(`[server] ${req.method} ${url.pathname} -> ${err.message}`);
    }
    sendJson(res, status >= 400 && status < 600 ? status : 500, payload);
  }
});

function openBrowser(url) {
  if (process.argv.includes('--no-open') || process.env.NO_OPEN) return;
  try {
    if (process.platform === 'win32') {
      // windowsHide：后台隐藏运行时打开浏览器也不闪黑窗
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch { /* 忽略：用户可手动打开 URL */ }
}

function listenWithFallback(port, attemptsLeft = 20) {
  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE' && attemptsLeft > 0) {
      listenWithFallback(port + 1, attemptsLeft - 1);
    } else {
      console.error('启动失败：', err.message);
      process.exit(1);
    }
  });
  server.listen(port, HOST, () => {
    const url = `http://${HOST}:${port}`;
    writeServerInfo(port);
    console.log('');
    console.log('  ✦ 画境 · AI 绘画工坊');
    console.log(`  ➜ 本地地址：${url}`);
    console.log(`  ➜ 数据目录：${DATA_DIR}`);
    console.log('  ➜ 退出方式：应用内「设置 → 退出画境」，或双击 停止.bat');
    console.log('');
    openBrowser(url);
  });
}

listenWithFallback(PORT_START);
