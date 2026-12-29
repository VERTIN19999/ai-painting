// 画境 · 创作台主逻辑（状态、生成队列、设置、与画廊/模板/额度联动）
import {
  PROVIDERS,
  PROVIDER_MAP,
  MODELS,
  RATIOS,
  RATIO_MAP,
  STYLE_PRESETS,
  STYLE_MAP,
  SAMPLE_PROMPTS,
  DEFAULT_NEGATIVE,
  NEGATIVE_PRESETS,
  supportsNativeNegative,
  MAX_STYLES,
  MAX_COUNT,
  modelCapabilities,
  modelName,
  providerName,
  findModel,
} from './catalog.js';
import { api } from './api.js';
import {
  $,
  $$,
  icon,
  toast,
  confirmDialog,
  openOverlay,
  promptDialog,
  escapeHtml,
  formatDuration,
  uid,
  copyText,
  fileToDataURL,
  urlToDataURL,
  downloadUrl,
} from './ui.js';
import { renderGalleryView, openLightbox } from './gallery.js';
import { renderTemplatesView } from './templates.js';
import { renderQuotaView } from './quota.js';
import { openMaskEditor } from './mask.js';

const LS_STUDIO = 'huajing.studio.v1';
const CONCURRENCY = 2;

const state = {
  config: null,
  provider: 'ark',
  model: '',
  customModel: '',
  ratio: '1:1',
  tier: '2K',
  count: 1,
  styles: [],
  refs: [],
  prompt: '',
  negativePrompt: '',
  negativeCompat: true,
  seed: '',
  promptExtend: true,
  view: 'studio',
  gallery: [],
  templates: [],
  session: { tasks: [], running: 0, selectedId: null, manual: false },
};

/* ================================================================== */
/* 基础工具                                                            */
/* ================================================================== */

function modelList(provider) {
  return MODELS[provider] || [];
}

function selectedModel() {
  if (state.model === '__custom__') return state.customModel.trim();
  return state.model;
}

function effectiveModel() {
  return selectedModel() || '__custom__';
}

function resolveItem(item) {
  if (!item) return null;
  return state.gallery.find((g) => g.id === item.id) || item;
}

function fileNameOf(item) {
  const ext = (item.file || 'image.png').split('.').pop() || 'png';
  return `画境_${item.id}.${ext}`;
}

/* ================================================================== */
/* 表单 <-> 状态                                                       */
/* ================================================================== */

function persistStudio() {
  try {
    const prev = JSON.parse(localStorage.getItem(LS_STUDIO) || '{}') || {};
    const models = { ...(prev.models || {}) };
    const custom = { ...(prev.custom || {}) };
    models[state.provider] = state.model;
    custom[state.provider] = state.customModel;
    localStorage.setItem(
      LS_STUDIO,
      JSON.stringify({
        provider: state.provider,
        models,
        custom,
        ratio: state.ratio,
        tier: state.tier,
        count: state.count,
        styles: state.styles,
        prompt: state.prompt,
        negativePrompt: state.negativePrompt,
        negativeCompat: state.negativeCompat,
        seed: state.seed,
        promptExtend: state.promptExtend,
      }),
    );
  } catch {
    /* ignore */
  }
}

function readSavedStudio() {
  try {
    return JSON.parse(localStorage.getItem(LS_STUDIO) || '{}') || {};
  } catch {
    return {};
  }
}

function renderProviderSelect() {
  const sel = $('#selProvider');
  sel.innerHTML = PROVIDERS.map(
    (p) => `<option value="${p.id}">${escapeHtml(p.name)}${p.sub ? ` · ${escapeHtml(p.sub)}` : ''}</option>`,
  ).join('');
  sel.value = state.provider;
}

function fillModelSelect(provider, preferred) {
  const list = modelList(provider);
  const sel = $('#selModel');
  sel.innerHTML = list
    .map((m) => `<option value="${m.id}">${escapeHtml(m.name)}${m.badge ? ` · ${escapeHtml(m.badge)}` : ''}</option>`)
    .join('');
  let target = preferred;
  if (!list.some((m) => m.id === target)) target = list.find((m) => m.id !== '__custom__')?.id || list[0]?.id || '';
  sel.value = target;
  state.model = target;
}

function restoreStudio() {
  const saved = readSavedStudio();
  const defaults = state.config?.defaults || {};
  const provider = PROVIDER_MAP[saved.provider] ? saved.provider : PROVIDER_MAP[defaults.provider] ? defaults.provider : 'ark';
  state.provider = provider;
  const list = modelList(provider);
  const savedCustom = saved.custom?.[provider] || '';
  let model = saved.models?.[provider];
  if (!list.some((m) => m.id === model)) {
    const dm = defaults.models?.[provider];
    model = list.some((m) => m.id === dm) ? dm : list.find((m) => m.id !== '__custom__')?.id || list[0]?.id || '';
  }
  if (model === '__custom__' && !savedCustom.trim()) model = list.find((m) => m.id !== '__custom__')?.id || '';
  state.model = model;
  state.customModel = savedCustom;
  state.ratio = RATIO_MAP[saved.ratio] ? saved.ratio : RATIO_MAP[defaults.ratio] ? defaults.ratio : '1:1';
  state.tier = typeof saved.tier === 'string' ? saved.tier : defaults.tier || '2K';
  state.count = Math.min(MAX_COUNT, Math.max(1, Number(saved.count ?? defaults.count ?? 1) || 1));
  state.styles = Array.isArray(saved.styles) ? saved.styles.filter((id) => STYLE_MAP[id]).slice(0, MAX_STYLES) : [];
  state.prompt = typeof saved.prompt === 'string' ? saved.prompt : '';
  state.negativePrompt = typeof saved.negativePrompt === 'string' ? saved.negativePrompt : '';
  state.negativeCompat = saved.negativeCompat !== false;
  state.seed = saved.seed ?? '';
  state.promptExtend = saved.promptExtend !== false;
}

function syncAllUIFromState() {
  $('#selProvider').value = state.provider;
  fillModelSelect(state.provider, state.model);
  $('#inpCustomModel').value = state.customModel;
  $('#inpCustomModel').classList.toggle('hidden', state.model !== '__custom__');
  $('#promptInput').value = state.prompt;
  $('#negPrompt').value = state.negativePrompt;
  $('#chkNegCompat').checked = state.negativeCompat;
  $('#seedInput').value = state.seed;
  $('#chkPromptExtend').checked = state.promptExtend;
  renderNegChips();
  renderStyleChips();
  renderRatioGrid();
  renderCountSeg();
  syncModelUI();
  updatePromptCount();
  updateProviderStatus();
  persistStudio();
}

function renderNegChips() {
  const wrap = $('#negChips');
  if (!wrap) return;
  const cur = state.negativePrompt || '';
  wrap.innerHTML = NEGATIVE_PRESETS.map(
    (p) => `<button type="button" class="neg-chip ${cur.includes(p.text) ? 'active' : ''}" data-neg="${p.id}" title="点击追加到负面提示词，再点一次移除">${escapeHtml(p.label)}</button>`,
  ).join('');
}

function renderStyleChips() {
  const wrap = $('#styleChips');
  wrap.innerHTML = STYLE_PRESETS.map(
    (s) => `<button type="button" class="style-chip ${state.styles.includes(s.id) ? 'active' : ''}" data-style="${s.id}" style="--c:${s.color}" title="${escapeHtml(s.desc)}"><span class="dot"></span>${escapeHtml(s.name)}</button>`,
  ).join('');
  $('#styleHint').textContent = state.styles.length ? `已选 ${state.styles.length} / ${MAX_STYLES}` : `最多选 ${MAX_STYLES} 个`;
}

function renderRatioGrid() {
  const wrap = $('#ratioGrid');
  wrap.innerHTML = RATIOS.map((r) => {
    const scale = 20 / Math.max(r.w, r.h);
    const w = Math.max(7, Math.round(r.w * scale));
    const h = Math.max(7, Math.round(r.h * scale));
    return `<button type="button" class="ratio-btn ${state.ratio === r.id ? 'active' : ''}" data-ratio="${r.id}" title="${r.id}">
      <span class="rshape" style="width:${w}px;height:${h}px"></span><span>${r.label}</span></button>`;
  }).join('');
}

function renderTierSeg() {
  const caps = modelCapabilities(state.provider, effectiveModel());
  const seg = $('#tierSeg');
  seg.innerHTML = caps.tiers
    .map((t) => `<button type="button" data-tier="${t}" class="${t === state.tier ? 'active' : ''}">${t}</button>`)
    .join('');
}

function renderCountSeg() {
  const opts = [1, 2, 4, 6];
  if (!opts.includes(state.count)) opts.push(state.count);
  opts.sort((a, b) => a - b);
  $('#countSeg').innerHTML = opts
    .map((n) => `<button type="button" data-count="${n}" class="${n === state.count ? 'active' : ''}">${n}</button>`)
    .join('');
}

function renderRefs() {
  const list = $('#refList');
  list.innerHTML = state.refs
    .map(
      (r, i) => `<div class="ref-item">
        <img src="${r.dataUrl}" alt="${escapeHtml(r.name || '参考图')}" />
        <span class="ref-idx">图 ${i + 1}</span>
        <button type="button" class="ref-del" data-id="${r.id}" title="移除">${icon('close', 12)}</button>
      </div>`,
    )
    .join('');
  $('#btnClearRefs').classList.toggle('hidden', state.refs.length === 0);
}

function syncModelUI() {
  const provider = state.provider;
  const rawModel = state.model;
  const isCustom = rawModel === '__custom__';
  $('#inpCustomModel').classList.toggle('hidden', !isCustom);

  const entry = findModel(provider, rawModel);
  const caps = modelCapabilities(provider, effectiveModel());

  // 模型说明
  const desc = $('#modelDesc');
  if (isCustom) {
    desc.innerHTML = `填写模型 ID 或接入点 ID（如 <code>ep-2026…</code>），按通用模型能力处理。`;
  } else if (entry) {
    desc.innerHTML = `${entry.badge ? `<span class="badge">${escapeHtml(entry.badge)}</span>` : ''}${escapeHtml(entry.desc || '')}`;
  } else {
    desc.textContent = '';
  }
  $('#modelHint').textContent = provider === 'mock' ? '占位图演示' : `支持 ${caps.tiers.join(' / ')}`;

  // 分辨率档位
  const tiers = caps.tiers;
  if (!tiers.includes(state.tier)) {
    state.tier = tiers.includes('2K') ? '2K' : tiers[tiers.length - 1];
  }
  renderTierSeg();

  // 参考图限制
  const maxRefs = caps.maxRefs || 0;
  if (maxRefs > 0 && state.refs.length > maxRefs) {
    state.refs = state.refs.slice(0, maxRefs);
    toast(`当前模型最多支持 ${maxRefs} 张参考图，多余的已移除`, 'info', 2600);
  }
  const drop = $('#refDrop');
  drop.disabled = maxRefs === 0;
  drop.style.opacity = maxRefs === 0 ? '0.42' : '';
  renderRefs();

  const canI2i = caps.modes.includes('i2i');
  const refTip = $('#refTip');
  let tip;
  if (provider === 'mock') tip = '演示模式：生成一张写着提示词的占位图，用来体验完整流程';
  else if (!canI2i) tip = '当前模型仅支持文生图，不支持参考图';
  else tip = `图生图：可上传 1–${maxRefs} 张参考图，配合提示词生成或编辑`;
  if (!canI2i && state.refs.length) tip = '⚠ 当前模型仅支持文生图，请移除参考图或切换支持图生图的模型';
  refTip.textContent = tip;
  refTip.classList.toggle('warn', !canI2i && state.refs.length > 0);

  // 负面提示词说明
  updateNegTip();

  updatePromptCount();
  updateSummary();
}

function updateNegTip() {
  const negTip = $('#negTip');
  if (!negTip) return;
  const provider = state.provider;
  const effModel = effectiveModel();
  const negFilled = Boolean(state.negativePrompt.trim());
  if (provider === 'mock') {
    negTip.textContent = '演示模式不使用负面提示词';
    negTip.classList.remove('warn');
  } else if (supportsNativeNegative(provider, effModel)) {
    negTip.textContent = `当前模型原生支持负面提示词：会作为 negative_prompt 参数随请求发送${negFilled ? '' : '（还没填写）'}`;
    negTip.classList.remove('warn');
  } else if (state.negativeCompat) {
    negTip.textContent = `当前模型没有原生负面提示词参数：已开启兼容模式，填写后会自动以「避免出现：…」附到提示词末尾生效${negFilled ? '' : '（还没填写）'}`;
    negTip.classList.remove('warn');
  } else {
    negTip.textContent = '当前模型没有原生负面提示词参数，兼容模式已关闭：负面词只会随作品记录，不影响出图';
    negTip.classList.toggle('warn', negFilled);
  }
}

function updateSummary() {
  const modelTxt = selectedModel() ? modelName(state.provider, selectedModel()) : '自定义模型（未填写）';
  const parts = [providerName(state.provider), modelTxt, state.ratio, state.tier, `${state.count} 张`];
  if (state.styles.length) parts.push(`${state.styles.length} 个风格`);
  if (state.refs.length) parts.push(`${state.refs.length} 张参考图`);
  $('#genSummary').textContent = parts.join(' · ');
}

function updatePromptCount() {
  const len = ($('#promptInput')?.value || '').length;
  const el = $('#promptCount');
  if (!el) return;
  let text = `${len} / 2000`;
  let warn = false;
  if (state.provider === 'ark' && len > 300) {
    text = `${len} / 2000 · 偏长（Seedream 建议 ≤300 字，过长容易忽略细节）`;
    warn = true;
  } else if (len > 1000) {
    text = `${len} / 2000 · 偏长，过长模型容易漏看细节`;
    warn = true;
  }
  el.textContent = text;
  el.classList.toggle('warn', warn);
}

function setPrompt(text) {
  state.prompt = text;
  $('#promptInput').value = text;
  updatePromptCount();
  persistStudio();
}

function updateProviderStatus() {
  const pill = $('#providerStatus');
  const p = PROVIDER_MAP[state.provider];
  let cls = 'status-pill';
  let text = p?.name || state.provider;
  if (state.provider === 'mock') {
    cls += ' demo';
    text = '演示模式';
  } else if (state.config?.providers?.[state.provider]?.hasKey) {
    cls += ' ok';
  } else {
    cls += ' warn';
    text = `${p?.name || state.provider} · 未配置 Key`;
  }
  pill.className = cls;
  pill.innerHTML = `<i></i><span>${escapeHtml(text)}</span>`;
  pill.title = '当前绘画平台 · 点击配置';
  pill.onclick = () => openSettings(state.provider === 'mock' ? 'ark' : state.provider);
}

function onProviderChange(provider) {
  state.provider = provider;
  const saved = readSavedStudio();
  const list = modelList(provider);
  let target = saved.models?.[provider];
  if (!list.some((m) => m.id === target)) {
    const dm = state.config?.defaults?.models?.[provider];
    target = list.some((m) => m.id === dm) ? dm : list.find((m) => m.id !== '__custom__')?.id || list[0]?.id || '';
  }
  if (target === '__custom__' && !(saved.custom?.[provider] || '').trim()) {
    target = list.find((m) => m.id !== '__custom__')?.id || '';
  }
  fillModelSelect(provider, target);
  state.customModel = saved.custom?.[provider] || '';
  $('#inpCustomModel').value = state.customModel;
  syncModelUI();
  updateProviderStatus();
  persistStudio();
}

/* ================================================================== */
/* 参考图                                                              */
/* ================================================================== */

async function addRefFiles(files) {
  const arr = Array.from(files || []).filter((f) => /^image\//.test(f.type));
  if (!arr.length) return;
  const caps = modelCapabilities(state.provider, effectiveModel());
  const maxRefs = caps.maxRefs || 0;
  if (maxRefs === 0) {
    toast('当前模型仅支持文生图，不支持参考图；请切换到支持图生图的模型', 'error');
    return;
  }
  const room = maxRefs - state.refs.length;
  if (room <= 0) {
    toast(`当前模型最多支持 ${maxRefs} 张参考图`, 'error');
    return;
  }
  const take = arr.slice(0, room);
  if (arr.length > room) toast(`最多 ${maxRefs} 张参考图，多余的已忽略`, 'info');
  let added = 0;
  for (const f of take) {
    try {
      const r = await fileToDataURL(f, 1536, 0.9);
      state.refs.push({ id: uid('ref'), dataUrl: r.dataUrl, name: f.name || '图片' });
      added += 1;
    } catch (err) {
      toast(`处理图片失败：${err.message || err}`, 'error');
    }
  }
  if (added) {
    renderRefs();
    updateSummary();
    toast(`已添加 ${added} 张参考图`, 'success', 1800);
  }
}

async function describeFromRef() {
  if (!state.refs.length) {
    toast('请先上传一张参考图，再使用「反推提示词」', 'info');
    return;
  }
  const provider = state.provider;
  if (provider !== 'mock' && !state.config.providers?.[provider]?.hasKey) {
    toast(`请先在设置中填写「${providerName(provider)}」的 API Key`, 'error');
    openSettings(provider);
    return;
  }
  const btn = $('#btnDescribeRef');
  if (btn.classList.contains('busy')) return;
  btn.classList.add('busy');
  btn.textContent = '反推中…';
  try {
    const res = await api.describe({ provider, image: state.refs[0].dataUrl, lang: 'zh' });
    const text = (res.text || '').trim();
    if (!text) throw new Error('视觉模型没有返回内容');
    if (state.prompt.trim()) {
      const ok = await confirmDialog({
        title: '替换当前提示词？',
        message: '视觉模型已根据参考图生成一段新提示词，是否替换输入框里现有的内容？',
        okText: '替换',
        cancelText: '保留原内容',
      });
      if (!ok) {
        await copyText(text);
        toast('新提示词已复制到剪贴板', 'success');
        return;
      }
    }
    setPrompt(text);
    toast('已填入反推的提示词', 'success');
  } catch (err) {
    const hint = err?.info?.hint;
    toast(hint ? `反推失败：${hint}` : `反推失败：${err.message || err}`, 'error', hint ? 9000 : 5200);
  } finally {
    btn.classList.remove('busy');
    btn.textContent = '反推提示词';
  }
}

function switchToDemo() {
  if (state.provider !== 'mock') {
    $('#selProvider').value = 'mock';
    onProviderChange('mock');
  }
  if (!state.prompt.trim()) setPrompt(SAMPLE_PROMPTS[0]);
  toast('已切换到演示模式：生成的是占位图，不调用真实模型、不产生费用', 'info', 4200);
  updateSummary();
}

/* ================================================================== */
/* 生成队列                                                            */
/* ================================================================== */

function makeTask(payload) {
  return { id: uid('task'), status: 'queued', payload, startedAt: null, durationMs: null, results: null, meta: null, error: null, hint: '', controller: null, cancelled: false };
}

function validateBeforeGenerate() {
  const provider = state.provider;
  const model = selectedModel();
  if (!model) {
    toast('请填写自定义模型名称 / Endpoint ID', 'error');
    if (state.model === '__custom__') $('#inpCustomModel').focus();
    return null;
  }
  if (!state.prompt.trim()) {
    toast('请先输入提示词，描述你想要的画面', 'error');
    $('#promptInput').focus();
    return null;
  }
  const caps = modelCapabilities(provider, model);
  if (state.refs.length) {
    if (!caps.modes.includes('i2i')) {
      toast('当前模型仅支持文生图，请切换支持图生图的模型或移除参考图', 'error');
      return null;
    }
    if (state.refs.length > caps.maxRefs) {
      toast(`当前模型最多支持 ${caps.maxRefs} 张参考图`, 'error');
      return null;
    }
  }
  if (provider !== 'mock' && !state.config.providers?.[provider]?.hasKey) {
    toast(`请先配置「${providerName(provider)}」的 API Key`, 'error');
    openSettings(provider);
    return null;
  }
  return {
    provider,
    model,
    mode: state.refs.length ? 'img2img' : 't2i',
    userPrompt: state.prompt.trim(),
    negativePrompt: state.negativePrompt.trim(),
    negativeCompat: state.negativeCompat,
    styles: [...state.styles],
    ratio: state.ratio,
    tier: state.tier,
    seed: state.seed === '' ? undefined : Number(state.seed),
    promptExtend: state.promptExtend,
    images: state.refs.map((r) => r.dataUrl),
  };
}

async function startGeneration() {
  // 防呆：提示词提到「底图 / 原图 / 局部重绘」却没有上传参考图 → 模型看不到原图，只会按文字重新画
  if (!state.refs.length && /(以这[张幅]?(?:插画|图|照片)为底|原图为底|这张插画为底|基于这[张幅]?(?:插画|图|照片)|局部重绘|在原图上|在底图上|以原图)/.test(state.prompt)) {
    const ok = await confirmDialog({
      title: '没有上传参考图',
      message: '你的提示词提到「底图 / 原图 / 局部重绘」，但当前没有上传参考图——模型看不到原图，只会照文字重新画一张，角色会和原图不一样。\n\n建议：返回后把原插画上传到「参考图」（图生图），或在画廊里对原图点「局部重绘」。\n\n要按文生图继续吗？',
      okText: '按文生图继续',
      cancelText: '返回上传参考图',
    });
    if (!ok) return;
  }
  const payload = validateBeforeGenerate();
  if (!payload) return;
  const count = Math.max(1, Math.min(MAX_COUNT, Number(state.count) || 1));
  const tasks = Array.from({ length: count }, () => makeTask({ ...payload }));
  state.session.tasks.push(...tasks);
  state.session.selectedId = tasks[0].id;
  state.session.manual = false;
  persistStudio();
  pumpQueue();
  renderStage();
  renderFilmstrip();
  updateGenButtons();
}

function pumpQueue() {
  const s = state.session;
  while (s.running < CONCURRENCY) {
    const next = s.tasks.find((t) => t.status === 'queued');
    if (!next) break;
    runTask(next);
  }
  updateGenButtons();
}

function runTask(task) {
  const s = state.session;
  task.status = 'running';
  task.startedAt = Date.now();
  task.controller = new AbortController();
  s.running += 1;
  updateGenButtons();
  renderFilmstrip();
  if (s.selectedId === task.id) renderStage();

  api
    .generate(task.payload, task.controller.signal)
    .then((res) => {
      task.status = 'done';
      task.results = res.images || [];
      task.meta = res.meta || {};
      task.hint = '';
      task.durationMs = res.meta?.durationMs ?? Date.now() - task.startedAt;
      if (res.meta?.notice) toast(res.meta.notice, 'info', 5200);
      for (const it of task.results) {
        if (!state.gallery.some((g) => g.id === it.id)) state.gallery.unshift(it);
      }
      updateGalleryBadge();
      if (!s.manual) s.selectedId = task.id;
      if (state.view === 'gallery') renderGalleryView($('#galleryRoot'), state, galleryActions);
    })
    .catch((err) => {
      if (task.cancelled || err?.info?.aborted) {
        task.status = 'cancelled';
      } else {
        task.status = 'error';
        task.error = err?.message || '生成失败';
        task.hint = err?.info?.hint || '';
      }
    })
    .finally(() => {
      s.running = Math.max(0, s.running - 1);
      task.controller = null;
      pumpQueue();
      renderStage();
      renderFilmstrip();
      updateGenButtons();
    });
}

function cancelQueue() {
  const s = state.session;
  let any = false;
  for (const t of s.tasks) {
    if (t.status === 'queued') {
      t.status = 'cancelled';
      any = true;
    } else if (t.status === 'running') {
      t.cancelled = true;
      try { t.controller?.abort(); } catch { /* ignore */ }
      any = true;
    }
  }
  if (any) toast('已取消剩余任务', 'info', 2200);
  renderStage();
  renderFilmstrip();
  updateGenButtons();
}

function retryTask(task) {
  task.status = 'queued';
  task.error = null;
  task.hint = '';
  task.cancelled = false;
  task.results = null;
  task.startedAt = null;
  task.durationMs = null;
  state.session.manual = false;
  state.session.selectedId = task.id;
  pumpQueue();
  renderStage();
  renderFilmstrip();
  updateGenButtons();
}

async function clearSession() {
  const s = state.session;
  if (s.running > 0 || s.tasks.some((t) => t.status === 'queued')) {
    const ok = await confirmDialog({
      title: '清空本次创作？',
      message: '还有任务正在进行，清空会取消这些任务（已经完成并保存到画廊的作品不受影响）。',
      okText: '清空并取消',
      danger: true,
    });
    if (!ok) return;
    cancelQueue();
  }
  s.tasks = [];
  s.selectedId = null;
  s.manual = false;
  renderStage();
  renderFilmstrip();
  updateGenButtons();
}

function updateGenButtons() {
  const s = state.session;
  const busy = s.running > 0 || s.tasks.some((t) => t.status === 'queued');
  const btn = $('#btnGenerate');
  btn.classList.toggle('busy', busy);
  btn.innerHTML = busy
    ? `<span class="spinner"></span><span>正在绘制…</span>`
    : `${icon('sparkles', 15)}<span>开始创作</span><span class="btn-kbd">Ctrl ↵</span>`;
  $('#btnCancelQueue').classList.toggle('hidden', !busy);
}

function tickElapsed() {
  if (!state.session.tasks.some((t) => t.status === 'running')) return;
  document.querySelectorAll('[data-elapsed]').forEach((el) => {
    const t = state.session.tasks.find((x) => x.id === el.dataset.elapsed);
    if (t?.startedAt) el.textContent = formatDuration(Date.now() - t.startedAt);
  });
}

/* ================================================================== */
/* 舞台渲染                                                            */
/* ================================================================== */

function emptyStateHtml() {
  return `<div class="stage-empty">
    <div class="hero-kicker">AI IMAGE STUDIO <span>/</span> 001</div>
    <h1 class="hero-title">让想象，落笔成画。</h1>
    <p class="hero-sub">写下画面，挑选比例与风格，剩下的交给模型。<br/>Seedream · Qwen-Image · 万相 · MiniMax H3 · Gemini · 任意 OpenAI 兼容接口</p>
    <div class="hero-samples">
      <div class="hero-samples-title"><span>试试这些灵感</span><span>PROMPTS</span></div>
      <div class="sample-list">
        ${SAMPLE_PROMPTS.map((p, i) => `<button type="button" class="sample-row" data-sample="${i}"><span class="sample-idx">${String(i + 1).padStart(2, '0')}</span><span class="sample-text">${escapeHtml(p)}</span><span class="sample-arrow">↗</span></button>`).join('')}
      </div>
    </div>
    <div class="hero-foot">还没有配置 API Key？<button type="button" class="link-btn demo-link" data-action="demo-mode">先用演示模式体验</button></div>
  </div>`;
}

function generatingHtml(task) {
  const s = state.session;
  const isRunning = task.status === 'running';
  const pending = s.tasks.filter((t) => t.status === 'queued').length;
  const dots = s.tasks
    .map((t) => `<span class="queue-dot ${t.status}"></span>`)
    .join('');
  const elapsed = isRunning ? formatDuration(Date.now() - (task.startedAt || Date.now())) : '';
  const sub = isRunning
    ? `正在生成第 ${s.tasks.indexOf(task) + 1} / ${s.tasks.length} 个任务，通常需要 10–60 秒`
    : `排队中… 前面还有 ${Math.max(0, pending)} 个任务`;
  return `<div class="stage-center">
    <div class="orb"></div>
    <h3>${isRunning ? '正在绘制…' : '排队等待中…'}</h3>
    <p class="muted">${escapeHtml((task.payload.userPrompt || '').slice(0, 120))}</p>
    <div class="queue-dots">${dots}</div>
    ${isRunning ? `<div class="elapsed">已用时 <span data-elapsed="${task.id}">${elapsed}</span></div>` : `<div class="elapsed">${sub}</div>`}
    <button type="button" class="btn-ghost sm" data-action="cancel">${icon('close', 13)} 取消剩余任务</button>
  </div>`;
}

function errorHtml(task) {
  const modelTxt = `${providerName(task.payload.provider)} · ${modelName(task.payload.provider, task.payload.model)}`;
  return `<div class="stage-center">
    <span class="state-icon">${icon('alert', 26)}</span>
    <h3>这次没有画出来</h3>
    <p class="muted">${escapeHtml(modelTxt)} · 任务失败，下面是接口返回的错误信息：</p>
    <div class="error-box">${escapeHtml(task.error || '未知错误')}</div>
    ${task.hint ? `<div class="error-hint">${icon('info', 15)}<span>${escapeHtml(task.hint)}</span></div>` : ''}
    <div style="display:flex;gap:8px;margin-top:4px">
      <button type="button" class="btn-ghost" data-action="retry" data-task="${task.id}">${icon('refresh', 15)} 重试</button>
      <button type="button" class="btn-ghost" data-action="open-settings">${icon('settings', 15)} 检查设置</button>
    </div>
  </div>`;
}

function cancelledHtml(task) {
  return `<div class="stage-center">
    <span class="state-icon neutral">${icon('close', 24)}</span>
    <h3>任务已取消</h3>
    <p class="muted">${escapeHtml((task.payload.userPrompt || '').slice(0, 100))}</p>
    <button type="button" class="btn-ghost" data-action="retry" data-task="${task.id}">${icon('refresh', 15)} 重新生成</button>
  </div>`;
}

function resultHtml(task, item) {
  const fav = Boolean(item.favorite);
  const metaParts = [
    providerName(item.provider),
    modelName(item.provider, item.model),
    item.ratio,
    item.tier,
    item.width ? `${item.width}×${item.height}` : null,
    formatDuration(item.durationMs),
    item.styles?.length ? item.styles.map((s) => `#${s.name}`).join(' ') : null,
  ].filter(Boolean);
  return `<div class="result-view">
    <div class="result-canvas" data-action="zoom" data-task="${task.id}" title="点击放大查看">
      <img src="${item.url}" alt="生成结果" draggable="false" />
      ${item.demo ? '<span class="result-badge">演示占位图</span>' : ''}
      <span class="result-zoom-hint">${icon('zoom', 13)} 点击放大</span>
    </div>
    <div class="result-info">
      <p class="result-prompt" data-action="zoom" data-task="${task.id}" title="${escapeHtml(item.fullPrompt || item.prompt || '')}">${escapeHtml(item.prompt || '（无提示词）')}</p>
      <div class="result-meta">${escapeHtml(metaParts.join(' · '))}</div>
      ${item.revisedPrompt && item.revisedPrompt.trim() && item.revisedPrompt.trim() !== String(item.fullPrompt || item.prompt || '').trim() ? `<details class="revised-box"><summary>查看模型改写后的提示词</summary><p>${escapeHtml(item.revisedPrompt)}</p></details>` : ''}
    </div>
    <div class="result-actions">
      <button type="button" class="act-btn primary" data-action="download" data-task="${task.id}">${icon('download', 15)}<span>下载</span></button>
      <button type="button" class="act-btn ${fav ? 'starred' : ''}" data-action="fav" data-task="${task.id}">${icon('star', 15)}<span>${fav ? '已收藏' : '收藏'}</span></button>
      <button type="button" class="act-btn" data-action="use-ref" data-task="${task.id}" title="以这张图作为参考图继续生成">${icon('image', 15)}<span>图生图</span></button>
      <button type="button" class="act-btn" data-action="inpaint" data-task="${task.id}" title="涂抹局部区域进行重绘">${icon('brush', 15)}<span>局部重绘</span></button>
      <button type="button" class="act-btn" data-action="describe" data-task="${task.id}" title="用视觉模型反推提示词">${icon('sparkles', 15)}<span>反推</span></button>
      <button type="button" class="act-btn" data-action="reuse" data-task="${task.id}" title="把这条作品的参数填回创作台">${icon('refresh', 15)}<span>复用参数</span></button>
      <span class="act-spacer"></span>
      <button type="button" class="act-btn danger" data-action="delete" data-task="${task.id}">${icon('trash', 15)}<span>删除</span></button>
    </div>
  </div>`;
}

function renderStage() {
  const s = state.session;
  const main = $('#stageMain');
  if (!s.tasks.length) {
    main.innerHTML = emptyStateHtml();
    return;
  }
  const task = s.tasks.find((t) => t.id === s.selectedId) || s.tasks[s.tasks.length - 1];
  if (!task) {
    main.innerHTML = emptyStateHtml();
    return;
  }
  if (task.status === 'queued' || task.status === 'running') {
    main.innerHTML = generatingHtml(task);
  } else if (task.status === 'error') {
    main.innerHTML = errorHtml(task);
  } else if (task.status === 'cancelled' || !task.results?.length) {
    main.innerHTML = cancelledHtml(task);
  } else {
    const item = resolveItem(task.results[0]);
    main.innerHTML = resultHtml(task, item);
  }
}

function renderFilmstrip() {
  const s = state.session;
  $('#filmstripWrap').classList.toggle('hidden', s.tasks.length === 0);
  const strip = $('#filmstrip');
  strip.innerHTML = s.tasks
    .map((t, i) => {
      const active = t.id === s.selectedId ? 'active' : '';
      let inner = '';
      if (t.status === 'done' && t.results?.[0]) {
        const item = resolveItem(t.results[0]);
        inner = `<img src="${item.url}" alt="" loading="lazy" />${item.favorite ? `<span class="film-fav">${icon('star', 12)}</span>` : ''}`;
      } else if (t.status === 'running') {
        inner = `<span class="film-state"><span class="spinner mini-spinner"></span></span>`;
      } else if (t.status === 'queued') {
        inner = `<span class="film-state">${icon('clock', 16)}</span>`;
      } else if (t.status === 'error') {
        inner = `<span class="film-state">${icon('alert', 16)}</span>`;
      } else {
        inner = `<span class="film-state">${icon('close', 14)}</span>`;
      }
      return `<button type="button" class="film-card ${t.status} ${active}" data-task-id="${t.id}" title="任务 ${i + 1} · ${statusText(t.status)}">${inner}<span class="film-idx">${i + 1}</span></button>`;
    })
    .join('');
}

function statusText(s) {
  return { queued: '排队中', running: '绘制中', done: '已完成', error: '失败', cancelled: '已取消' }[s] || s;
}

function updateGalleryBadge() {
  const el = $('#tabGalleryCount');
  if (el) el.textContent = String(state.gallery.length);
}

/* ================================================================== */
/* 画廊 / 结果项的操作                                                  */
/* ================================================================== */

async function toggleFavorite(item) {
  try {
    const res = await api.setFavorite(item.id, !item.favorite);
    const updated = res.item;
    const g = state.gallery.find((x) => x.id === item.id);
    if (g) Object.assign(g, updated);
    for (const t of state.session.tasks) {
      if (t.results) {
        const r = t.results.find((x) => x.id === item.id);
        if (r) Object.assign(r, updated);
      }
    }
    renderStage();
    renderFilmstrip();
    return g || updated;
  } catch (err) {
    toast(err.message || '操作失败', 'error');
    return null;
  }
}

async function useAsReference(item) {
  try {
    toast('正在准备参考图…', 'info', 1200);
    const dataUrl = await urlToDataURL(item.url, 1536);
    const caps = modelCapabilities(state.provider, effectiveModel());
    const maxRefs = caps.maxRefs || 0;
    if (maxRefs === 0) {
      toast('当前模型不支持参考图：已把图片放入参考区，请切换到支持图生图的模型', 'info', 4200);
      state.refs = [{ id: uid('ref'), dataUrl, name: '参考图' }];
    } else {
      state.refs = [{ id: uid('ref'), dataUrl, name: '参考图' }, ...state.refs].slice(0, maxRefs);
    }
    switchView('studio');
    syncModelUI();
    persistStudio();
    toast('已设为参考图，可补充提示词后开始生成', 'success');
  } catch (err) {
    toast(err.message || '读取图片失败', 'error');
  }
}

async function openInpaint(item) {
  await openMaskEditor(item, {
    state,
    providerHasKey: (id) => id === 'mock' || Boolean(state.config?.providers?.[id]?.hasKey),
    saveLastModel: () => {},
    onStart: (payload) => {
      const task = makeTask(payload);
      state.session.manual = false;
      state.session.tasks.push(task);
      state.session.selectedId = task.id;
      switchView('studio');
      pumpQueue();
      renderStage();
      renderFilmstrip();
      updateGenButtons();
      toast('已提交局部重绘任务', 'success', 1800);
    },
  });
}

async function describeItem(item) {
  const provider = state.provider;
  if (provider !== 'mock' && !state.config.providers?.[provider]?.hasKey) {
    toast(`反推提示词需要「${providerName(provider)}」的 API Key，请先在设置中配置`, 'error');
    openSettings(provider);
    return null;
  }
  toast('正在用视觉模型反推提示词…', 'info', 2000);
  try {
    const dataUrl = await urlToDataURL(item.url, 1536);
    const res = await api.describe({ provider, image: dataUrl, lang: 'zh' });
    const text = (res.text || '').trim();
    if (!text) throw new Error('视觉模型没有返回内容');
    if (state.prompt.trim() && state.prompt.trim() !== text) {
      const ok = await confirmDialog({
        title: '替换当前提示词？',
        message: '视觉模型已反推出一段新提示词，是否替换创作台输入框里现有的内容？',
        okText: '替换',
        cancelText: '保留原内容',
      });
      if (!ok) {
        await copyText(text);
        toast('反推的提示词已复制到剪贴板', 'success');
        return null;
      }
    }
    setPrompt(text);
    switchView('studio');
    toast('已把反推的提示词填入创作台', 'success');
    return text;
  } catch (err) {
    const hint = err?.info?.hint;
    toast(hint ? `反推失败：${hint}` : `反推失败：${err.message || err}`, 'error', hint ? 9000 : 5500);
    return null;
  }
}

function applyParams(item) {
  if (item.provider && PROVIDER_MAP[item.provider]) {
    state.provider = item.provider;
    const list = modelList(item.provider);
    if (item.model && list.some((m) => m.id === item.model)) {
      state.model = item.model;
      state.customModel = '';
    } else if (item.model) {
      state.model = '__custom__';
      state.customModel = item.model;
    } else {
      state.model = list.find((m) => m.id !== '__custom__')?.id || '';
      state.customModel = '';
    }
  }
  state.ratio = RATIO_MAP[item.ratio] ? item.ratio : state.ratio;
  state.tier = item.tier || state.tier;
  state.prompt = item.prompt || item.fullPrompt || '';
  state.negativePrompt = item.negativePrompt || '';
  state.styles = (item.styles || [])
    .map((s) => (typeof s === 'string' ? s : s?.id))
    .filter((id) => STYLE_MAP[id])
    .slice(0, MAX_STYLES);
  state.count = 1;
  syncAllUIFromState();
  switchView('studio');
  toast('已复用该作品的参数', 'success', 2000);
}

function applyTemplateToStudio(tpl) {
  if (tpl.provider && PROVIDER_MAP[tpl.provider]) {
    state.provider = tpl.provider;
    const list = modelList(tpl.provider);
    if (tpl.model && list.some((m) => m.id === tpl.model)) {
      state.model = tpl.model;
      state.customModel = '';
    } else if (tpl.model) {
      state.model = '__custom__';
      state.customModel = tpl.model;
    } else {
      state.model = list.find((m) => m.id !== '__custom__')?.id || '';
      state.customModel = '';
    }
  }
  state.prompt = tpl.prompt || '';
  state.negativePrompt = tpl.negativePrompt || '';
  state.ratio = RATIO_MAP[tpl.ratio] ? tpl.ratio : state.ratio;
  state.tier = tpl.tier || state.tier;
  state.count = Math.min(MAX_COUNT, Math.max(1, Number(tpl.count) || 1));
  state.styles = (tpl.styles || []).filter((id) => STYLE_MAP[id]).slice(0, MAX_STYLES);
  syncAllUIFromState();
  switchView('studio');
  toast(`已套用模板「${tpl.name || '未命名'}」`, 'success', 2200);
}

async function deleteItem(item) {
  const ok = await confirmDialog({
    title: '删除这张作品？',
    message: '删除后图片文件会从本机 data/images 中移除，无法恢复。',
    okText: '删除',
    danger: true,
  });
  if (!ok) return false;
  try {
    await api.deleteImage(item.id);
    state.gallery = state.gallery.filter((g) => g.id !== item.id);
    for (const t of state.session.tasks) {
      if (t.results) {
        t.results = t.results.filter((r) => r.id !== item.id);
        if (t.status === 'done' && t.results.length === 0) t._remove = true;
      }
    }
    state.session.tasks = state.session.tasks.filter((t) => !t._remove);
    if (!state.session.tasks.some((t) => t.id === state.session.selectedId)) {
      state.session.selectedId = state.session.tasks[state.session.tasks.length - 1]?.id || null;
    }
    updateGalleryBadge();
    renderStage();
    renderFilmstrip();
    if (state.view === 'gallery') renderGalleryView($('#galleryRoot'), state, galleryActions);
    toast('已删除', 'success', 1800);
    return true;
  } catch (err) {
    toast(err.message || '删除失败', 'error');
    return false;
  }
}

/* ================================================================== */
/* 切换视图                                                            */
/* ================================================================== */

async function loadGallery() {
  try {
    const res = await api.gallery();
    state.gallery = res.items || [];
    updateGalleryBadge();
  } catch {
    /* 首次启动数据目录为空时也可能失败，忽略 */
  }
}

async function loadTemplates() {
  try {
    const res = await api.templates();
    state.templates = res.items || [];
  } catch {
    /* ignore */
  }
}

function switchView(view) {
  state.view = view;
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${view}`));
  $$('#mainTabs .tab').forEach((t) => t.classList.toggle('active', t.dataset.view === view));
  if (view === 'gallery') {
    renderGalleryView($('#galleryRoot'), state, galleryActions);
    loadGallery().then(() => {
      if (state.view === 'gallery') renderGalleryView($('#galleryRoot'), state, galleryActions);
    });
  } else if (view === 'templates') {
    loadTemplates().then(() => {
      if (state.view === 'templates') renderTemplatesView($('#templatesRoot'), state, templateActions);
    });
    renderTemplatesView($('#templatesRoot'), state, templateActions);
  } else if (view === 'quota') {
    renderQuotaView($('#quotaRoot'), quotaActions);
  }
}

const galleryActions = {
  items: () => state.gallery,
  goStudio: () => switchView('studio'),
  toggleFavorite,
  useAsRef: useAsReference,
  inpaint: openInpaint,
  describe: describeItem,
  reuse: applyParams,
  delete: deleteItem,
};

const templateActions = {
  goStudio: () => switchView('studio'),
  applyStyle(styleId) {
    const s = STYLE_MAP[styleId];
    if (!s) return;
    state.styles = [styleId];
    renderStyleChips();
    persistStudio();
    switchView('studio');
    updateSummary();
    toast(`已套用风格「${s.name}」，可直接开始创作`, 'success', 2200);
  },
  applyTemplate: applyTemplateToStudio,
  async saveCurrent() {
    if (!state.prompt.trim()) {
      toast('创作台的提示词为空，先写点内容再保存为模板吧', 'error');
      return;
    }
    const name = await promptDialog({
      title: '保存当前配方为模板',
      label: '模板名称',
      value: state.prompt.trim().slice(0, 14),
      placeholder: '例如：夕阳海边少女',
      okText: '保存模板',
      hint: '会保存提示词、负面词、平台与模型、比例、分辨率、数量和所选风格。',
    });
    if (name === null) return;
    try {
      const res = await api.saveTemplate({
        name: name.trim() || state.prompt.trim().slice(0, 14),
        prompt: state.prompt.trim(),
        negativePrompt: state.negativePrompt.trim(),
        provider: state.provider,
        model: selectedModel() || '__custom__',
        ratio: state.ratio,
        tier: state.tier,
        count: state.count,
        styles: [...state.styles],
      });
      state.templates.unshift(res.item);
      if (state.view === 'templates') renderTemplatesView($('#templatesRoot'), state, templateActions);
      toast('模板已保存', 'success');
    } catch (err) {
      toast(err.message || '保存失败', 'error');
    }
  },
  async remove(id) {
    const ok = await confirmDialog({ title: '删除模板？', message: '删除后无法恢复。', okText: '删除', danger: true });
    if (!ok) return;
    try {
      await api.deleteTemplate(id);
      state.templates = state.templates.filter((t) => t.id !== id);
      if (state.view === 'templates') renderTemplatesView($('#templatesRoot'), state, templateActions);
      toast('已删除', 'success', 1800);
    } catch (err) {
      toast(err.message || '删除失败', 'error');
    }
  },
};

const quotaActions = {
  getConfig: () => state.config,
  openSettings: (providerId, focus) => openSettings(providerId, focus),
  goStudio: () => switchView('studio'),
};

/* ================================================================== */
/* 设置弹窗                                                            */
/* ================================================================== */

function openSettings(initialProvider = null, focus = null) {
  const ids = PROVIDERS.filter((p) => p.id !== 'mock').map((p) => p.id);
  let active = initialProvider && ids.includes(initialProvider) ? initialProvider : ids.includes(state.provider) ? state.provider : 'ark';

  const { panel, close } = openOverlay({ className: 'settings-overlay' });
  panel.classList.add('settings-panel');
  panel.innerHTML = `<button type="button" class="modal-close" id="settingsClose" style="position:absolute;top:10px;right:10px;z-index:5;background:rgba(17,17,16,.94);border:1px solid var(--line-2)" title="关闭">${icon('close')}</button><div class="settings-nav" id="settingsNav"></div><div class="settings-body" id="settingsBody"></div>`;
  panel.querySelector('#settingsClose').onclick = close;
  const nav = panel.querySelector('#settingsNav');
  const body = panel.querySelector('#settingsBody');

  function renderNav() {
    const cfg = state.config;
    nav.innerHTML =
      `<div class="settings-nav-title">API 平台</div>` +
      ids
        .map((id) => {
          const p = PROVIDER_MAP[id];
          const c = cfg.providers[id] || {};
          return `<button type="button" class="s-nav ${id === active ? 'active' : ''}" data-id="${id}">
            <span class="dot" style="background:${p.color}"></span>
            <span class="nav-name">${escapeHtml(p.name)}</span>
            <span class="nav-flag ${c.hasKey ? 'ok' : ''}">${c.hasKey ? '已配置' : '未配置'}</span>
          </button>`;
        })
        .join('') +
      `<div style="margin-top:auto;padding:12px 8px 2px">
        <button type="button" class="btn-ghost sm" id="btnShutdownApp" style="width:100%;justify-content:center" title="关闭后台服务">${icon('close', 12)} 退出画境（关闭后台服务）</button>
        <p class="tip" style="font-size:11.5px;color:var(--text-faint);line-height:1.7;margin:10px 2px 0">API Key 与余额查询凭据只保存在本机 <code>data/config.json</code>，不会上传到除对应平台以外的任何地方。</p>
      </div>`;
  }

  function formHtml(p, c) {
    const isOpenAI = p.id === 'openai';
    const billingType = p.billing?.type;
    const hasBilling = billingType === 'aksk' || billingType === 'adminKey';
    const keyBadge =
      c.keySource === 'env'
        ? '<span class="badge-soft env">来自环境变量</span>'
        : c.hasKey
          ? `<span class="badge-soft">已保存 ${escapeHtml(c.keyHint)}</span>`
          : '<span class="field-hint">未配置</span>';
    const billingNote =
      p.id === 'ark'
        ? '方舟 API Key 无法查询账户余额。填写火山引擎 <b>AccessKey ID / Secret Access Key</b> 后，「额度中心」会自动查询云账户可用余额；建议使用仅授予 <code>billing:QueryBalanceAcct</code> 只读权限的 IAM 子用户密钥。可在火山引擎控制台 → 访问控制 → 访问密钥 创建。'
        : p.id === 'minimax'
          ? '普通 MiniMax API Key 无法调用官方余额接口。填写 <b>Admin API Key（管理密钥）</b> 后，「额度中心」会通过官方 <code>GET /v1/admin/balance</code> 查询按量付费钱包余额（可用总额、现金、代金券、透支额度、欠费）。不填时：订阅 Key（<code>sk-cp-…</code>）会自动查询 M Plan 5 小时 / 周期额度剩余百分比，普通 Key 会尝试其他余额接口。Admin API Key 可在 MiniMax 控制台的 Admin API 概览 / 接口密钥页创建。'
          : '百炼 API Key 无法查询账户余额。填写阿里云 <b>AccessKey ID / Secret Access Key</b> 后，「额度中心」会通过费用中心接口查询账户可用额度；建议使用仅有 <code>AliyunBSSReadOnlyAccess</code> 只读权限的 RAM 子用户密钥。可在阿里云控制台 → 访问控制 RAM → 用户 创建。';
    return `
      <div class="settings-head">
        <div>
          <h3><span style="width:10px;height:10px;border-radius:50%;background:${p.color};display:inline-block"></span>${escapeHtml(p.name)}
            <small style="font-size:12px;color:var(--text-faint);font-weight:400">${escapeHtml(p.sub)}</small></h3>
          <p>${escapeHtml(p.intro)}</p>
        </div>
        ${p.docsUrl ? `<a class="btn-ghost sm" href="${p.docsUrl}" target="_blank" rel="noopener">${escapeHtml(p.docsLabel || '获取 API Key')} ${icon('external', 13)}</a>` : ''}
      </div>

      <div class="form-row">
        <label><span>API Key</span>${keyBadge}</label>
        <div class="input-group">
          <input type="password" class="input" id="inpApiKey" placeholder="${c.hasKey ? `已保存（${escapeHtml(c.keyHint)}），输入新 Key 可覆盖` : escapeHtml(p.keyPlaceholder || 'API Key')}" autocomplete="off" spellcheck="false" />
          <button type="button" class="inp-eye" id="toggleKey" title="显示 / 隐藏">${icon('eye', 16)}</button>
        </div>
        <p class="tip">在对应平台控制台创建 API Key 后粘贴到这里即可，只保存在本机 data/config.json，不会上传到任何第三方。</p>
      </div>

      <div class="form-row">
        <label><span>接口地址 Base URL</span><span class="hint">一般保持默认即可</span></label>
        <input type="text" class="input" id="inpBaseURL" value="${escapeHtml(c.baseURL || '')}" spellcheck="false" />
      </div>

      <div class="form-row">
        <label><span>视觉反推模型</span><span class="hint">用于「反推提示词」</span></label>
        <input type="text" class="input" id="inpVisionModel" value="${escapeHtml(c.visionModel || '')}" spellcheck="false" />
        <p class="tip">上传图片或查看作品时，让这个视觉模型把图片反写成绘画提示词${
          p.id === 'ark'
            ? '（默认 doubao-seed-2-1-turbo-260628；旧版 doubao-seed-1-6-vision-250815 已下线）'
            : p.id === 'dashscope'
              ? '（默认 qwen3-vl-plus）'
              : p.id === 'minimax'
                ? '（默认 MiniMax-M4，走 /v1/chat/completions 多模态输入）'
                : p.id === 'gemini'
                  ? '（默认 gemini-2.5-flash）'
                  : '（例如 gpt-4o-mini，兼容 OpenAI chat/completions 视觉接口即可）'
        }。</p>
      </div>

      ${
        isOpenAI
          ? `<div class="form-row">
              <label><span>图生图 / 局部重绘的接口方式</span><span class="hint">参考图时使用</span></label>
              <div class="select-wrap">
                <select class="select" id="inpEditMode">
                  <option value="auto" ${c.editMode === 'auto' ? 'selected' : ''}>自动判断（推荐）</option>
                  <option value="edits" ${c.editMode === 'edits' ? 'selected' : ''}>images/edits · multipart 上传（OpenAI 官方 / GPT Image）</option>
                  <option value="json" ${c.editMode === 'json' ? 'selected' : ''}>images/generations + image 字段（Qwen / 硅基流动 / 多数中转）</option>
                </select>
              </div>
              <p class="tip">自动判断：模型名含 qwen / flux / seedream 等，或地址为百炼、硅基流动时走 JSON image 字段；其余走 images/edits。若图生图报错，可手动切换这里。</p>
            </div>`
          : ''
      }

      ${
        hasBilling
          ? `<div class="settings-divider">余额查询凭据（在额度中心查余额时填写）</div>
            <div class="settings-note">${icon('info', 15)}<span>${billingNote}${
              c.billingSource === 'env'
                ? ' <span class="badge-soft env">已从环境变量读取</span>'
                : c.hasBilling
                  ? ` <span class="badge-soft">已保存 ${escapeHtml(c.billingHint)}</span>`
                  : ''
            }</span></div>
            ${
              billingType === 'adminKey'
                ? `<div class="form-row">
                    <label><span>Admin API Key（管理密钥，可选）</span></label>
                    <input type="password" class="input" id="inpBillingAdmin" placeholder="${c.hasBilling ? '已保存，留空表示不修改' : 'MiniMax Admin API Key'}" autocomplete="off" spellcheck="false" />
                  </div>`
                : `<div class="form-row">
                    <label><span>AccessKey ID（AK）</span></label>
                    <input type="password" class="input" id="inpBillingAk" placeholder="${c.hasBilling ? '已保存，留空表示不修改' : 'AccessKey ID'}" autocomplete="off" spellcheck="false" />
                  </div>
                  <div class="form-row">
                    <label><span>Secret Access Key（SK）</span></label>
                    <input type="password" class="input" id="inpBillingSk" placeholder="${c.hasBilling ? '已保存，留空表示不修改' : 'Secret Access Key'}" autocomplete="off" spellcheck="false" />
                  </div>`
            }`
          : ''
      }

      ${
        p.id === 'gemini'
          ? `<div class="settings-note">${icon('info', 15)}<span>Google 未提供余额查询 API：「额度中心」只能校验该 Key 是否有效并显示可见模型数，具体用量与账单请到 Google AI Studio / Google Cloud 查看。</span></div>`
          : ''
      }
      ${
        p.id === 'openai'
          ? `<div class="settings-note">${icon('info', 15)}<span>「额度中心」会自动探测常见余额接口：OpenRouter（/api/v1/credits、/api/v1/key）、硅基流动（/v1/user/info）、通用 /balance、DeepSeek /user/balance、one-api / new-api 计费接口（/dashboard/billing/subscription + usage）。探测不到的接口会提示到服务商控制台查看。</span></div>`
          : ''
      }

      <div class="settings-actions">
        <button type="button" class="btn-save" id="btnSaveProvider">${icon('check', 15)} 保存设置</button>
        <span class="spacer"></span>
        ${c.hasKey && c.keySource === 'config' ? '<button type="button" class="link-btn danger" id="btnClearKey">清除 API Key</button>' : ''}
        ${hasBilling && c.hasBilling && c.billingSource === 'config' ? '<button type="button" class="link-btn danger" id="btnClearBilling">清除余额凭据</button>' : ''}
      </div>`;
  }

  function renderBody() {
    const p = PROVIDER_MAP[active];
    const c = state.config.providers[active] || {};
    body.innerHTML = formHtml(p, c);
    body.scrollTop = 0;

    const keyInput = body.querySelector('#inpApiKey');
    const toggle = body.querySelector('#toggleKey');
    if (toggle) {
      toggle.onclick = () => {
        const show = keyInput.type === 'password';
        keyInput.type = show ? 'text' : 'password';
        toggle.innerHTML = icon(show ? 'eyeOff' : 'eye', 16);
      };
    }

    body.querySelector('#btnSaveProvider').onclick = async (e) => {
      const btn = e.currentTarget;
      const payload = {
        baseURL: body.querySelector('#inpBaseURL').value.trim(),
        visionModel: body.querySelector('#inpVisionModel').value.trim(),
      };
      const keyVal = keyInput.value.trim();
      if (keyVal) payload.apiKey = keyVal;
      if (p.id === 'openai') payload.editMode = body.querySelector('#inpEditMode').value;
      if (p.billing?.type === 'aksk') {
        const ak = body.querySelector('#inpBillingAk').value.trim();
        const sk = body.querySelector('#inpBillingSk').value.trim();
        if (ak || sk) {
          if (!ak || !sk) {
            toast('请同时填写 AccessKey ID 与 Secret Access Key', 'error');
            return;
          }
          payload.billing = { accessKeyId: ak, secretAccessKey: sk };
        }
      } else if (p.billing?.type === 'adminKey') {
        const adminKey = body.querySelector('#inpBillingAdmin').value.trim();
        if (adminKey) payload.billing = { adminKey };
      }
      btn.disabled = true;
      btn.innerHTML = `<span class="spinner mini-spinner"></span> 保存中…`;
      try {
        const res = await api.saveConfig({ providers: { [active]: payload } });
        state.config = res.config;
        renderNav();
        renderBody();
        updateProviderStatus();
        toast('设置已保存', 'success');
      } catch (err) {
        toast(`保存失败：${err.message || err}`, 'error', 4500);
        btn.disabled = false;
        btn.innerHTML = `${icon('check', 15)} 保存设置`;
      }
    };

    const clearBtn = body.querySelector('#btnClearKey');
    if (clearBtn) {
      clearBtn.onclick = async () => {
        const ok = await confirmDialog({ title: '清除 API Key？', message: `将删除「${p.name}」保存在本机的 API Key，之后需要重新填写才能继续使用。`, okText: '清除', danger: true });
        if (!ok) return;
        try {
          const res = await api.saveConfig({ providers: { [active]: { clearKey: true } } });
          state.config = res.config;
          renderNav();
          renderBody();
          updateProviderStatus();
          toast('已清除 API Key', 'success');
        } catch (err) {
          toast(err.message || '操作失败', 'error');
        }
      };
    }
    const clearBillingBtn = body.querySelector('#btnClearBilling');
    if (clearBillingBtn) {
      clearBillingBtn.onclick = async () => {
        const ok = await confirmDialog({ title: '清除余额查询凭据？', message: `将删除「${p.name}」保存在本机的 AK/SK，额度中心将无法查询该平台余额。`, okText: '清除', danger: true });
        if (!ok) return;
        try {
          const res = await api.saveConfig({ providers: { [active]: { clearBilling: true } } });
          state.config = res.config;
          renderNav();
          renderBody();
          toast('已清除余额查询凭据', 'success');
        } catch (err) {
          toast(err.message || '操作失败', 'error');
        }
      };
    }
  }

  nav.onclick = (e) => {
    const btn = e.target.closest('.s-nav');
    if (!btn) return;
    active = btn.dataset.id;
    renderNav();
    renderBody();
  };

  renderNav();
  renderBody();

  // 退出画境：关闭后台服务
  const shutdownBtn = nav.querySelector('#btnShutdownApp');
  if (shutdownBtn) {
    shutdownBtn.onclick = async () => {
      const ok = await confirmDialog({
        title: '退出画境？',
        message: '将关闭后台服务（网页将无法继续生成图片）。之后双击「启动.bat」可重新启动。',
        okText: '退出应用',
        cancelText: '取消',
        danger: true,
      });
      if (!ok) return;
      try { await api.shutdown(); } catch { /* 服务可能已退出 */ }
      close();
      showShutdownScreen();
    };
  }

  // 从「额度中心 → 去填余额凭据」进来时，自动滚到余额凭据区域并高亮提示
  if (focus === 'billing') {
    setTimeout(() => {
      const divider = body.querySelector('.settings-divider');
      const anchor = body.querySelector('#inpBillingAk, #inpBillingAdmin, #inpBillingSk');
      const target = divider || anchor?.closest('.form-row');
      if (!target) return;
      const delta = target.getBoundingClientRect().top - body.getBoundingClientRect().top;
      body.scrollTop = Math.max(0, body.scrollTop + delta - 18);
      const note = divider?.nextElementSibling;
      if (note?.classList.contains('settings-note')) {
        note.classList.add('flash');
        setTimeout(() => note.classList.remove('flash'), 2200);
      }
      anchor?.focus({ preventScroll: true });
    }, 80);
  }
}

function showShutdownScreen() {
  const div = document.createElement('div');
  div.className = 'shutdown-screen';
  div.innerHTML = `<div class="shutdown-card">
    <div class="hero-kicker">HUAJING <span>/</span> STOPPED</div>
    <h2>画境已退出</h2>
    <p id="shutdownMsg">后台服务已关闭，可以直接关掉这个标签页。<br/>下次双击 <code>启动.bat</code> 即可重新启动（不会再弹黑窗口，会自动打开浏览器）。</p>
    <button type="button" class="btn-save" id="shutdownCloseBtn">关闭本页</button>
  </div>`;
  document.body.appendChild(div);
  div.querySelector('#shutdownCloseBtn').onclick = () => {
    window.close();
    setTimeout(() => {
      const msg = div.querySelector('#shutdownMsg');
      if (msg) msg.innerHTML = '后台服务已关闭。如果浏览器没有自动关掉页面，手动关闭这个标签页即可。';
    }, 300);
  };
}

/* ================================================================== */
/* 舞台交互                                                            */
/* ================================================================== */

async function onStageClick(e) {
  const sample = e.target.closest('[data-sample]');
  if (sample) {
    const p = SAMPLE_PROMPTS[Number(sample.dataset.sample)];
    if (p) {
      setPrompt(p);
      toast('已填入灵感提示词', 'success', 1600);
      $('#promptInput')?.focus();
    }
    return;
  }
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const act = el.dataset.action;
  if (act === 'demo-mode') {
    switchToDemo();
    return;
  }
  if (act === 'cancel') {
    cancelQueue();
    return;
  }
  if (act === 'open-settings') {
    openSettings(state.provider === 'mock' ? 'ark' : state.provider);
    return;
  }
  const task = state.session.tasks.find((t) => t.id === el.dataset.task);
  if (!task) return;
  if (act === 'retry') {
    retryTask(task);
    return;
  }
  const item = resolveItem(task.results?.[0]);
  if (!item) return;
  switch (act) {
    case 'zoom':
      openLightbox(item, galleryActions);
      break;
    case 'download':
      downloadUrl(item.url, fileNameOf(item));
      toast('已开始下载', 'success', 1600);
      break;
    case 'fav':
      await toggleFavorite(item);
      break;
    case 'use-ref':
      await useAsReference(item);
      break;
    case 'inpaint':
      await openInpaint(item);
      break;
    case 'describe':
      await describeItem(item);
      break;
    case 'reuse':
      applyParams(item);
      break;
    case 'delete':
      await deleteItem(item);
      break;
    default:
      break;
  }
}

/* ================================================================== */
/* 事件绑定与启动                                                       */
/* ================================================================== */

function bindEvents() {
  $('#mainTabs').addEventListener('click', (e) => {
    const tab = e.target.closest('.tab');
    if (tab) switchView(tab.dataset.view);
  });
  $('#brandHome').addEventListener('click', () => switchView('studio'));
  $('#btnOpenSettings').addEventListener('click', () => openSettings());
  $('#btnInlineSettings').addEventListener('click', () => openSettings(state.provider === 'mock' ? 'ark' : state.provider));
  $('#btnGenerate').addEventListener('click', startGeneration);
  $('#btnCancelQueue').addEventListener('click', cancelQueue);
  $('#btnClearSession').addEventListener('click', clearSession);

  $('#selProvider').addEventListener('change', (e) => onProviderChange(e.target.value));
  $('#selModel').addEventListener('change', (e) => {
    state.model = e.target.value;
    const isCustom = state.model === '__custom__';
    $('#inpCustomModel').classList.toggle('hidden', !isCustom);
    if (isCustom) setTimeout(() => $('#inpCustomModel').focus(), 0);
    syncModelUI();
    persistStudio();
  });
  $('#inpCustomModel').addEventListener('input', (e) => {
    state.customModel = e.target.value;
    const caps = modelCapabilities(state.provider, selectedModel() || '__custom__');
    if (!caps.tiers.includes(state.tier)) {
      state.tier = caps.tiers.includes('2K') ? '2K' : caps.tiers[caps.tiers.length - 1];
      renderTierSeg();
    }
    updateSummary();
    persistStudio();
  });

  // 参考图
  $('#refDrop').addEventListener('click', () => {
    if (!$('#refDrop').disabled) $('#refFileInput').click();
  });
  $('#refFileInput').addEventListener('change', async (e) => {
    const files = e.target.files;
    e.target.value = '';
    await addRefFiles(files);
  });
  const zone = $('#refZone');
  ['dragenter', 'dragover'].forEach((ev) =>
    zone.addEventListener(ev, (e) => {
      e.preventDefault();
      e.stopPropagation();
      zone.classList.add('dragover');
    }),
  );
  ['dragleave', 'drop'].forEach((ev) =>
    zone.addEventListener(ev, (e) => {
      e.preventDefault();
      e.stopPropagation();
      zone.classList.remove('dragover');
    }),
  );
  zone.addEventListener('drop', (e) => {
    const files = e.dataTransfer?.files;
    if (files?.length) addRefFiles(files);
  });
  $('#refList').addEventListener('click', (e) => {
    const del = e.target.closest('.ref-del');
    if (!del) return;
    state.refs = state.refs.filter((r) => r.id !== del.dataset.id);
    renderRefs();
    updateSummary();
    persistStudio();
  });
  $('#btnClearRefs').addEventListener('click', () => {
    state.refs = [];
    renderRefs();
    updateSummary();
    persistStudio();
  });

  // 提示词
  $('#promptInput').addEventListener('input', (e) => {
    state.prompt = e.target.value;
    updatePromptCount();
    persistStudio();
  });
  $('#btnClearPrompt').addEventListener('click', () => {
    setPrompt('');
    $('#promptInput').focus();
  });
  $('#btnDescribeRef').addEventListener('click', describeFromRef);

  // 风格
  $('#styleChips').addEventListener('click', (e) => {
    const chip = e.target.closest('.style-chip');
    if (!chip) return;
    const id = chip.dataset.style;
    if (state.styles.includes(id)) {
      state.styles = state.styles.filter((s) => s !== id);
    } else {
      if (state.styles.length >= MAX_STYLES) {
        toast(`最多同时选择 ${MAX_STYLES} 个风格`, 'info', 2000);
        return;
      }
      state.styles.push(id);
    }
    renderStyleChips();
    updateSummary();
    persistStudio();
  });

  // 比例 / 档位 / 数量
  $('#ratioGrid').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ratio]');
    if (!btn) return;
    state.ratio = btn.dataset.ratio;
    renderRatioGrid();
    updateSummary();
    persistStudio();
  });
  $('#tierSeg').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tier]');
    if (!btn) return;
    state.tier = btn.dataset.tier;
    renderTierSeg();
    updateSummary();
    persistStudio();
  });
  $('#countSeg').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-count]');
    if (!btn) return;
    state.count = Number(btn.dataset.count);
    renderCountSeg();
    updateSummary();
    persistStudio();
  });

  // 负面提示词板块
  $('#negPrompt').addEventListener('input', (e) => {
    state.negativePrompt = e.target.value;
    renderNegChips();
    updateNegTip();
    persistStudio();
  });
  $('#negChips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-neg]');
    if (!chip) return;
    const preset = NEGATIVE_PRESETS.find((p) => p.id === chip.dataset.neg);
    if (!preset) return;
    let text = state.negativePrompt || '';
    if (text.includes(preset.text)) {
      text = text.replace(preset.text, '');
      text = text.replace(/^[，,、\s]+/, '').replace(/[，,、\s]+$/, '').replace(/[，,]{2,}/g, '，');
    } else {
      text = text.trim() ? `${text.replace(/[，,、\s]+$/, '')}，${preset.text}` : preset.text;
    }
    state.negativePrompt = text;
    $('#negPrompt').value = text;
    renderNegChips();
    updateNegTip();
    persistStudio();
  });
  $('#chkNegCompat').addEventListener('change', (e) => {
    state.negativeCompat = e.target.checked;
    updateNegTip();
    persistStudio();
  });
  $('#btnFillNegative').addEventListener('click', () => {
    state.negativePrompt = DEFAULT_NEGATIVE;
    $('#negPrompt').value = DEFAULT_NEGATIVE;
    renderNegChips();
    updateNegTip();
    persistStudio();
    toast('已填入常用负面提示词', 'success', 1800);
  });
  $('#seedInput').addEventListener('input', (e) => {
    state.seed = e.target.value;
    persistStudio();
  });
  $('#chkPromptExtend').addEventListener('change', (e) => {
    state.promptExtend = e.target.checked;
    persistStudio();
  });

  // 舞台 / 胶片条
  $('#stageMain').addEventListener('click', onStageClick);
  $('#filmstrip').addEventListener('click', (e) => {
    const card = e.target.closest('[data-task-id]');
    if (!card) return;
    state.session.selectedId = card.dataset.taskId;
    state.session.manual = true;
    renderStage();
    renderFilmstrip();
  });

  // 快捷键
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && state.view === 'studio' && !document.getElementById('modalRoot').children.length) {
      e.preventDefault();
      startGeneration();
    }
  });

  // 粘贴图片为参考图
  document.addEventListener('paste', (e) => {
    if (state.view !== 'studio') return;
    if (document.getElementById('modalRoot').children.length) return;
    const items = e.clipboardData?.items || [];
    const files = [];
    for (const it of items) {
      if (it.kind === 'file' && it.type.startsWith('image/')) {
        const f = it.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length) {
      e.preventDefault();
      addRefFiles(files);
    }
  });

  // 阻止浏览器直接打开拖入的文件
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());
}

async function boot() {
  $('#btnOpenSettings').innerHTML = `${icon('settings', 16)}<span>设置</span>`;
  $('#btnGenerate').innerHTML = `${icon('sparkles', 17)}<span>开始创作</span>`;
  $('#refDropIcon').innerHTML = icon('upload', 17);

  try {
    const res = await api.getConfig();
    state.config = res.config;
  } catch (err) {
    state.config = { providers: {}, defaults: {} };
    toast(`读取配置失败：${err.message || err}`, 'error', 5000);
  }

  renderProviderSelect();
  restoreStudio();
  bindEvents();
  syncAllUIFromState();
  renderStage();
  renderFilmstrip();
  updateGenButtons();
  renderCountSeg();
  setInterval(tickElapsed, 500);

  await Promise.allSettled([loadGallery(), loadTemplates()]);
  updateGalleryBadge();
  if (state.view === 'gallery') renderGalleryView($('#galleryRoot'), state, galleryActions);
}

boot();
