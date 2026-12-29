// 通用 UI 工具：图标、toast、确认框、弹层、图片处理

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const ICONS = {
  sparkles: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z"/>',
  download: '<path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M4 19h16"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9L12 3z"/>',
  trash: '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  settings: '<circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 01-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 01-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 01-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 010-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 012.8-2.8l.1.1a1.7 1.7 0 001.8.3h.1a1.7 1.7 0 001-1.5V3a2 2 0 014 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 012.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8v.1a1.7 1.7 0 001.5 1H21a2 2 0 010 4h-.1a1.7 1.7 0 00-1.5 1z"/>',
  upload: '<path d="M12 16V4"/><path d="M7 9l5-5 5 5"/><path d="M4 20h16"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 012-2h9"/>',
  refresh: '<path d="M20 11a8 8 0 10-2.3 6.3"/><path d="M20 4v7h-7"/>',
  check: '<path d="M5 12l5 5L20 7"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  edit: '<path d="M4 20h4l11-11-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>',
  eraser: '<path d="M8 20h12"/><path d="M4.5 15.5l9-9a2 2 0 012.8 0l2.2 2.2a2 2 0 010 2.8l-6.5 6.5H7l-2.5-2.5z"/>',
  brush: '<path d="M14 4l6 6-8 8-6-6 8-8z"/><path d="M6 15l-2 5 5-2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 15l-5-5L5 20"/>',
  palette: '<path d="M12 3a9 9 0 100 18h1.5a2 2 0 001.5-3.3 1.6 1.6 0 011.2-2.7H18a3 3 0 003-3c0-5-4-9-9-9z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7.5" r="1"/><circle cx="14.5" cy="7.5" r="1"/>',
  wallet: '<path d="M4 7a2 2 0 012-2h13v4"/><rect x="4" y="7" width="17" height="13" rx="2"/><path d="M16 13.5h2"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 5.2A9.7 9.7 0 0112 5c6.4 0 10 7 10 7a17 17 0 01-3.2 4.1M6.5 6.7A17.4 17.4 0 002 12s3.6 7 10 7a9.6 9.6 0 004.3-1"/><path d="M9.9 9.9a3 3 0 004.2 4.2"/>',
  arrowLeft: '<path d="M19 12H5"/><path d="M11 6l-6 6 6 6"/>',
  arrowRight: '<path d="M5 12h14"/><path d="M13 6l6 6-6 6"/>',
  external: '<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M10 6H5a1 1 0 00-1 1v12a1 1 0 001 1h12a1 1 0 001-1v-5"/>',
  zoom: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/><path d="M8 11h6M11 8v6"/>',
  play: '<path d="M7 4l13 8-13 8V4z"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',
  alert: '<path d="M12 3l10 18H2L12 3z"/><path d="M12 10v4M12 17.5v.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  wand: '<path d="M5 19L16 8"/><path d="M14 4l1 2 2 1-2 1-1 2-1-2-2-1 2-1 1-2z"/><path d="M19 12l.7 1.3 1.3.7-1.3.7L19 16l-.7-1.3-1.3-.7 1.3-.7L19 12z"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/>',
  square: '<rect x="4" y="4" width="16" height="16" rx="3"/>',
  flip: '<path d="M12 3v18"/><path d="M7 8L3 12l4 4"/><path d="M17 8l4 4-4 4"/>',
};

export function icon(name, size = 18, extra = '') {
  const path = ICONS[name] || ICONS.info;
  return `<svg class="ic ${extra}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}

/* ----------------------------- toast ----------------------------- */

export function toast(message, type = 'info', ms = 3400) {
  const root = document.getElementById('toastRoot');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  const ic = type === 'success' ? 'check' : type === 'error' ? 'alert' : 'info';
  el.innerHTML = `<span class="toast-ic">${icon(ic, 16)}</span><span class="toast-msg">${escapeHtml(message)}</span>`;
  root.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  const remove = () => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 240);
  };
  el.addEventListener('click', remove);
  setTimeout(remove, ms);
}

/* ----------------------------- overlay ----------------------------- */

export function openOverlay({ className = '', onClose = null, closeOnBackdrop = true, backdropClass = '' } = {}) {
  const root = document.getElementById('modalRoot');
  const overlay = document.createElement('div');
  overlay.className = `overlay ${className}`;
  overlay.innerHTML = `<div class="overlay-backdrop ${backdropClass}"></div><div class="overlay-panel" role="dialog" aria-modal="true"></div>`;
  root.appendChild(overlay);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    overlay.classList.remove('show');
    setTimeout(() => overlay.remove(), 200);
    onClose?.();
  };
  const onKey = (e) => {
    if (e.key === 'Escape' && root.lastElementChild === overlay) close();
  };
  document.addEventListener('keydown', onKey);
  if (closeOnBackdrop) {
    overlay.querySelector('.overlay-backdrop').addEventListener('click', () => {
      if (root.lastElementChild === overlay) close();
    });
  }
  requestAnimationFrame(() => overlay.classList.add('show'));
  return { overlay, panel: overlay.querySelector('.overlay-panel'), close };
}

export function confirmDialog({ title = '确认操作', message = '', okText = '确定', cancelText = '取消', danger = false } = {}) {
  return new Promise((resolve) => {
    const { panel, close } = openOverlay({ className: 'overlay-sm' });
    panel.innerHTML = `
      <div class="dialog">
        <div class="dialog-title">${escapeHtml(title)}</div>
        <div class="dialog-msg">${escapeHtml(message)}</div>
        <div class="dialog-actions">
          <button class="btn-ghost" data-act="cancel">${escapeHtml(cancelText)}</button>
          <button class="btn-danger ${danger ? '' : 'btn-confirm'}" data-act="ok">${escapeHtml(okText)}</button>
        </div>
      </div>`;
    let done = false;
    const finish = (val) => {
      if (done) return;
      done = true;
      resolve(val);
      close();
    };
    panel.querySelector('[data-act="cancel"]').addEventListener('click', () => finish(false));
    panel.querySelector('[data-act="ok"]').addEventListener('click', () => finish(true));
    panel.querySelector('[data-act="ok"]').focus();
    panel.parentElement.addEventListener('click', (e) => {
      if (e.target.classList.contains('overlay-backdrop')) finish(false);
    });
  });
}

export function promptDialog({ title = '输入', label = '', value = '', placeholder = '', okText = '保存', hint = '' } = {}) {
  return new Promise((resolve) => {
    const { panel, close } = openOverlay({ className: 'overlay-sm' });
    panel.innerHTML = `
      <div class="dialog">
        <div class="dialog-title">${escapeHtml(title)}</div>
        <div class="form-row" style="margin-top:12px">
          <label>${escapeHtml(label)}</label>
          <input type="text" class="input" id="pdInput" value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}" maxlength="60" autocomplete="off" />
          ${hint ? `<p class="tip">${escapeHtml(hint)}</p>` : ''}
        </div>
        <div class="dialog-actions">
          <button type="button" class="btn-ghost" data-act="cancel">取消</button>
          <button type="button" class="btn-save" data-act="ok">${escapeHtml(okText)}</button>
        </div>
      </div>`;
    const input = panel.querySelector('#pdInput');
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      resolve(v);
      close();
    };
    panel.querySelector('[data-act="cancel"]').addEventListener('click', () => finish(null));
    panel.querySelector('[data-act="ok"]').addEventListener('click', () => finish(input.value.trim()));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        finish(input.value.trim());
      }
    });
    panel.parentElement.querySelector('.overlay-backdrop').addEventListener('click', () => finish(null));
    setTimeout(() => {
      input.focus();
      input.select();
    }, 60);
  });
}

/* ----------------------------- 格式化 ----------------------------- */

export function formatTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function timeAgo(iso) {
  if (!iso) return '—';
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '—';
  const diff = Math.max(0, Date.now() - t);
  const min = Math.floor(diff / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} 小时前`;
  return formatTime(iso);
}

export function formatDuration(ms) {
  if (ms == null || Number.isNaN(Number(ms))) return '';
  const s = Number(ms) / 1000;
  if (s < 60) return `${s.toFixed(1)}s`;
  return `${Math.floor(s / 60)}m${Math.round(s % 60)}s`;
}

export function formatBytes(n) {
  if (!Number.isFinite(n)) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

/* ----------------------------- 图片工具 ----------------------------- */

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片加载失败'));
    img.src = src;
  });
}

export function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(new Error('读取文件失败'));
    fr.readAsDataURL(file);
  });
}

function drawToJpeg(img, maxEdge, quality) {
  const w0 = img.naturalWidth || img.width;
  const h0 = img.naturalHeight || img.height;
  const scale = Math.min(1, maxEdge / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * scale));
  const h = Math.max(1, Math.round(h0 * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return { dataUrl: canvas.toDataURL('image/jpeg', quality), width: w, height: h };
}

/** 文件 → 压缩后的 dataURL（最长边 maxEdge，JPEG） */
export async function fileToDataURL(file, maxEdge = 1536, quality = 0.9) {
  if (!file || !/^image\//.test(file.type)) throw new Error('请选择图片文件');
  if (file.type === 'image/svg+xml') {
    const dataUrl = await readFileAsDataURL(file);
    return { dataUrl, width: 0, height: 0 };
  }
  const raw = await readFileAsDataURL(file);
  const img = await loadImage(raw);
  const w0 = img.naturalWidth;
  const h0 = img.naturalHeight;
  // 小图保留原格式（保留 PNG 透明/无损）
  if (Math.max(w0, h0) <= maxEdge && file.size <= 1.2 * 1024 * 1024 && ['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    return { dataUrl: raw, width: w0, height: h0 };
  }
  const out = drawToJpeg(img, maxEdge, quality);
  return { dataUrl: out.dataUrl, width: out.width, height: out.height, raw };
}

/** 同源图片 URL → dataURL（用于把画廊图片送去图生图 / 局部重绘） */
export async function urlToDataURL(url, maxEdge = 1536, quality = 0.92) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('读取图片失败');
  const blob = await res.blob();
  const raw = await readFileAsDataURL(blob);
  if (blob.type === 'image/svg+xml') return raw;
  const img = await loadImage(raw);
  const out = drawToJpeg(img, maxEdge, quality);
  return out.dataUrl;
}

export function downloadUrl(url, filename) {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || 'image.png';
  document.body.appendChild(a);
  a.click();
  a.remove();
}
