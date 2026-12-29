// 局部重绘：在图片上涂抹蒙版 → 生成 原图 / 标注图 / alpha 蒙版 → 送入编辑模型
import { MODELS, PROVIDERS, PROVIDER_MAP, RATIOS, modelCapabilities, findModel, modelName } from './catalog.js';
import { icon, openOverlay, toast, escapeHtml, loadImage, urlToDataURL } from './ui.js';

function nearestRatio(w, h) {
  const target = Math.log(w / h);
  let best = '1:1';
  let bestD = Infinity;
  for (const r of RATIOS) {
    const d = Math.abs(Math.log(r.w / r.h) - target);
    if (d < bestD) {
      bestD = d;
      best = r.id;
    }
  }
  return best;
}

function newCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/**
 * @param item 画廊 / 结果项 {url, ...}
 * @param ctx { state, providerHasKey(id), onStart(payload), saveLastModel(provider, model) }
 */
export async function openMaskEditor(item, ctx) {
  let imgDataUrl;
  try {
    imgDataUrl = await urlToDataURL(item.url, 2048, 0.95);
  } catch (err) {
    toast(`读取图片失败：${err.message || err}`, 'error');
    return;
  }
  let img;
  try {
    img = await loadImage(imgDataUrl);
  } catch {
    toast('图片加载失败，无法进入局部重绘', 'error');
    return;
  }

  const { panel, close } = openOverlay({ className: 'mask-overlay', closeOnBackdrop: false });
  panel.classList.add('mask-panel');

  const defaultProvider = ctx.state.provider || 'ark';
  const defaultModel = ctx.state.model && ctx.state.model !== '__custom__' ? ctx.state.model : '';
  const providerOptions = PROVIDERS.map((p) => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('');

  panel.innerHTML = `
    <div class="modal-head">
      <div class="modal-title">${icon('brush', 18)} 局部重绘 <small>涂抹需要修改的区域，其余部分保持不变</small></div>
      <button type="button" class="modal-close" data-close title="关闭">${icon('close')}</button>
    </div>
    <div class="mask-body">
      <div class="mask-stage">
        <div class="mask-canvas-wrap"><canvas id="maskView"></canvas></div>
      </div>
      <div class="mask-toolbar">
        <div class="mask-tool-group">
          <button type="button" class="mask-tool active" data-tool="brush">${icon('brush', 15)} 画笔</button>
          <button type="button" class="mask-tool" data-tool="eraser">${icon('eraser', 15)} 橡皮</button>
        </div>
        <label class="mask-size">笔刷大小 <input type="range" id="maskSize" min="6" max="160" value="36" /> <span id="maskSizeVal">36</span> px</label>
        <button type="button" class="btn-ghost sm" id="maskClear">${icon('trash', 14)} 清空蒙版</button>
        <span class="mask-tip">红色半透明区域 = 需要重绘，按住鼠标拖动涂抹</span>
      </div>
      <div class="mask-instr">
        <div class="field">
          <div class="field-label"><span>修改要求</span></div>
          <textarea id="maskInstruction" class="textarea" rows="2" maxlength="1000" placeholder="写清楚要把红色区域改成什么样，例如：把中间少女的两只眼睛向鼻梁靠拢，眼距缩小约五分之一 / 给这里戴上眼镜 / 背景换成星空…"></textarea>
          <div class="field-hint" style="margin-top:6px;line-height:1.6">请写正向、明确的改动（把 A 改成 B，写清哪个人物、改成什么）；「别这么大 / 不要…」这类否定句模型往往不执行。一次只涂一个人的脸、只改一处，更容易成功。</div>
        </div>
        <div class="field model-pick">
          <div class="field-label"><span>重绘模型 <em class="opt">需支持图像编辑</em></span></div>
          <div class="select-wrap" style="margin-bottom:6px"><select id="maskProvider" class="select">${providerOptions}</select></div>
          <div class="select-wrap"><select id="maskModel" class="select"></select></div>
        </div>
      </div>
      <div class="mask-actions">
        <span class="mask-tip" id="maskModelTip" style="margin-right:auto"></span>
        <button type="button" class="btn-ghost" data-close>取消</button>
        <button type="button" class="btn-save" id="maskStart">${icon('sparkles', 15)} 开始重绘</button>
      </div>
    </div>`;

  panel.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));

  const view = panel.querySelector('#maskView');
  const providerSel = panel.querySelector('#maskProvider');
  const modelSel = panel.querySelector('#maskModel');
  const modelTip = panel.querySelector('#maskModelTip');
  const instrInput = panel.querySelector('#maskInstruction');
  const sizeRange = panel.querySelector('#maskSize');
  const sizeVal = panel.querySelector('#maskSizeVal');
  const startBtn = panel.querySelector('#maskStart');

  providerSel.value = PROVIDER_MAP[defaultProvider] ? defaultProvider : 'ark';

  function populateModels(preferred) {
    const p = providerSel.value;
    const list = MODELS[p] || [];
    const usable = list.filter((m) => !m.custom && (m.modes || []).includes('i2i'));
    modelSel.innerHTML = usable.map((m) => `<option value="${m.id}">${escapeHtml(m.name)}${m.badge ? ` · ${escapeHtml(m.badge)}` : ''}</option>`).join('');
    const want = preferred && usable.some((m) => m.id === preferred) ? preferred : usable[0]?.id;
    if (want) modelSel.value = want;
    updateModelTip();
  }
  function updateModelTip() {
    const p = providerSel.value;
    const okKey = ctx.providerHasKey(p);
    if (!okKey) {
      modelTip.textContent = `⚠ 「${PROVIDER_MAP[p]?.name}」尚未配置 API Key，开始时会提示去设置`;
      modelTip.style.color = 'var(--warn)';
    } else {
      modelTip.textContent = `输出比例会跟随原图（${img.naturalWidth}×${img.naturalHeight}）`;
      modelTip.style.color = '';
    }
  }
  populateModels(defaultProvider === providerSel.value ? defaultModel : null);
  providerSel.addEventListener('change', () => populateModels(null));
  modelSel.addEventListener('change', updateModelTip);

  /* --------------------------- 画布尺寸 --------------------------- */
  const natW = img.naturalWidth;
  const natH = img.naturalHeight;
  const maxW = Math.min(900, window.innerWidth * 0.82);
  const maxH = Math.min(560, window.innerHeight * 0.48);
  const fit = Math.min(maxW / natW, maxH / natH, 1); // 小图不放大，最大 1
  const dw = Math.max(120, Math.round(natW * fit));
  const dh = Math.max(80, Math.round(natH * fit));
  const dpr = Math.min(2, window.devicePixelRatio || 1);

  view.style.width = `${dw}px`;
  view.style.height = `${dh}px`;
  view.width = Math.round(dw * dpr);
  view.height = Math.round(dh * dpr);
  const vctx = view.getContext('2d');

  const maskC = newCanvas(Math.round(dw * dpr), Math.round(dh * dpr));
  const mctx = maskC.getContext('2d');
  mctx.scale(dpr, dpr);

  const tintC = newCanvas(maskC.width, maskC.height);
  const tctx = tintC.getContext('2d');

  let tool = 'brush';
  let brushSize = 36;
  let painted = false;
  let drawing = false;
  let last = null;

  function redraw(cursor) {
    vctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    vctx.clearRect(0, 0, dw, dh);
    vctx.drawImage(img, 0, 0, dw, dh);

    // 蒙版着色
    tctx.setTransform(1, 0, 0, 1, 0, 0);
    tctx.globalCompositeOperation = 'source-over';
    tctx.clearRect(0, 0, tintC.width, tintC.height);
    tctx.drawImage(maskC, 0, 0);
    tctx.globalCompositeOperation = 'source-in';
    tctx.fillStyle = 'rgba(255, 54, 92, 0.62)';
    tctx.fillRect(0, 0, tintC.width, tintC.height);
    tctx.globalCompositeOperation = 'source-over';
    vctx.drawImage(tintC, 0, 0, dw, dh);

    if (cursor) {
      vctx.beginPath();
      vctx.arc(cursor.x, cursor.y, Math.max(2, brushSize / 2), 0, Math.PI * 2);
      vctx.strokeStyle = tool === 'eraser' ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.95)';
      vctx.lineWidth = 1.4;
      vctx.setLineDash([4, 3]);
      vctx.stroke();
      vctx.setLineDash([]);
    }
  }

  function getPos(e) {
    const r = view.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * dw,
      y: ((e.clientY - r.top) / r.height) * dh,
    };
  }

  function stamp(from, to) {
    mctx.save();
    mctx.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : 'source-over';
    mctx.strokeStyle = 'rgba(255,255,255,1)';
    mctx.fillStyle = 'rgba(255,255,255,1)';
    mctx.lineWidth = brushSize;
    mctx.lineCap = 'round';
    mctx.lineJoin = 'round';
    mctx.beginPath();
    mctx.moveTo(from.x, from.y);
    mctx.lineTo(to.x, to.y);
    mctx.stroke();
    if (Math.abs(from.x - to.x) < 0.01 && Math.abs(from.y - to.y) < 0.01) {
      mctx.beginPath();
      mctx.arc(to.x, to.y, brushSize / 2, 0, Math.PI * 2);
      mctx.fill();
    }
    mctx.restore();
    if (tool === 'brush') painted = true;
  }

  view.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    try { view.setPointerCapture?.(e.pointerId); } catch { /* 合成事件或触屏场景下可能不可用 */ }
    drawing = true;
    last = getPos(e);
    stamp(last, last);
    redraw(last);
  });
  view.addEventListener('pointermove', (e) => {
    const p = getPos(e);
    if (drawing && last) {
      stamp(last, p);
      last = p;
      redraw(p);
    } else {
      redraw(p);
    }
  });
  const endDraw = () => { drawing = false; last = null; };
  view.addEventListener('pointerup', endDraw);
  view.addEventListener('pointercancel', () => { endDraw(); redraw(null); });
  view.addEventListener('pointerleave', () => { if (!drawing) redraw(null); });

  panel.querySelectorAll('.mask-tool').forEach((btn) => {
    btn.addEventListener('click', () => {
      tool = btn.dataset.tool;
      panel.querySelectorAll('.mask-tool').forEach((b) => b.classList.toggle('active', b === btn));
      redraw(null);
    });
  });
  sizeRange.addEventListener('input', () => {
    brushSize = Number(sizeRange.value) || 36;
    sizeVal.textContent = String(brushSize);
    redraw(null);
  });
  panel.querySelector('#maskClear').addEventListener('click', () => {
    mctx.save();
    mctx.setTransform(1, 0, 0, 1, 0, 0);
    mctx.clearRect(0, 0, maskC.width, maskC.height);
    mctx.restore();
    painted = false;
    redraw(null);
  });

  redraw(null);

  /* --------------------------- 导出 --------------------------- */
  function buildExports() {
    const scale = Math.min(1, 2048 / Math.max(natW, natH));
    const outW = Math.max(64, Math.round(natW * scale));
    const outH = Math.max(64, Math.round(natH * scale));

    // 1) 原图（JPEG）
    const c1 = newCanvas(outW, outH);
    const x1 = c1.getContext('2d');
    x1.fillStyle = '#ffffff';
    x1.fillRect(0, 0, outW, outH);
    x1.drawImage(img, 0, 0, outW, outH);
    const orig = c1.toDataURL('image/jpeg', 0.95);

    // 2) 蒙版缩放层（alpha 形状）
    const ms = newCanvas(outW, outH);
    const mx = ms.getContext('2d');
    mx.drawImage(maskC, 0, 0, outW, outH);

    // 3) 标注图：原图 + 红色半透明涂抹
    const c2 = newCanvas(outW, outH);
    const x2 = c2.getContext('2d');
    x2.drawImage(img, 0, 0, outW, outH);
    const tint = newCanvas(outW, outH);
    const tx = tint.getContext('2d');
    tx.drawImage(ms, 0, 0);
    tx.globalCompositeOperation = 'source-in';
    tx.fillStyle = 'rgba(255, 54, 92, 0.62)';
    tx.fillRect(0, 0, outW, outH);
    x2.drawImage(tint, 0, 0);
    const overlay = c2.toDataURL('image/jpeg', 0.93);

    // 4) OpenAI 规范蒙版：黑色不透明底，涂抹区透明（透明 = 需要重绘）
    const c3 = newCanvas(outW, outH);
    const x3 = c3.getContext('2d');
    x3.fillStyle = '#000000';
    x3.fillRect(0, 0, outW, outH);
    x3.globalCompositeOperation = 'destination-out';
    x3.drawImage(ms, 0, 0);
    const alphaMask = c3.toDataURL('image/png');

    return { orig, overlay, alphaMask };
  }

  startBtn.addEventListener('click', () => {
    if (!painted) {
      toast('请先在图片上涂抹需要修改的区域', 'error');
      return;
    }
    const instruction = instrInput.value.trim();
    if (!instruction) {
      toast('请填写修改要求（要把涂抹区域改成什么）', 'error');
      instrInput.focus();
      return;
    }
    const provider = providerSel.value;
    const model = modelSel.value;
    if (!model) {
      toast('请选择重绘模型', 'error');
      return;
    }
    let exported;
    try {
      exported = buildExports();
    } catch (err) {
      toast(`生成蒙版失败：${err.message}`, 'error');
      return;
    }
    ctx.saveLastModel?.(provider, model);
    const payload = {
      provider,
      model,
      mode: 'inpaint',
      userPrompt: instruction,
      prompt: instruction,
      negativePrompt: '',
      styles: [],
      ratio: nearestRatio(natW, natH),
      tier: ctx.state.tier || '2K',
      seed: undefined,
      promptExtend: false,
      images: [exported.orig, exported.overlay],
      mask: exported.alphaMask,
    };
    close();
    ctx.onStart(payload);
  });

  // 打开后聚焦输入框
  setTimeout(() => instrInput.focus(), 220);
}
