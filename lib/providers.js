// 各平台生图 / 反推适配器（全部走官方 HTTP 接口，无第三方依赖）
import { RATIO_MAP, TIER_AREA, modelCapabilities, supportsNativeNegative } from '../public/js/catalog.js';
import { resolveArkSize, resolveDashscopeSize, fitArea, resolveGenericSize } from './size.js';
import { parseDataURL, splitDataURL, imageFromUrlOrData, downloadImage, sniffMime, extForMime } from './image.js';

export class ProviderError extends Error {
  constructor(message, { status = 0, code = '', raw = null, hint = '' } = {}) {
    super(message);
    this.name = 'ProviderError';
    this.status = status;
    this.code = code;
    this.raw = raw;
    this.hint = hint;
  }
}

/** 把各平台常见报错翻译成可操作的中文提示 */
function moderationHint(provider, message, raw) {
  const msg = String(message || '');
  const code = String(raw && typeof raw === 'object' ? raw.code || raw.error?.code || raw.error?.type || '' : '');

  // 火山方舟：模型未开通 / 旧模型 ID 已下线
  if (provider === 'ark') {
    if (/ModelNotOpen/i.test(code) || /has not activated the model/i.test(msg)) {
      return '这是火山方舟官方接口返回的「模型未开通」——API Key 和网络都没问题，而是方舟的图像模型需要在账号下单独开通。请打开火山方舟控制台 → 左侧「开通管理」→ 找到对应的 Seedream 模型点「开通」（部分模型有免费额度），开通后不用重启，直接点「重试」即可；也可以先换用已开通的模型（例如 Seedream 5.0 Pro）。';
    }
    if (/InvalidEndpointOrModel|does not exist or you do not have access/i.test(`${code} ${msg}`)) {
      return '方舟提示「模型或接入点不存在 / 无权限」：常见原因是这个旧模型 ID 已经下线（如 Seedream 3.0、4.5），或该模型未在账号下开通。请在模型下拉里换成 Seedream 5.5 / 5.0 Pro / 5.0 Flash / 4.0；如果你用的是控制台创建的推理接入点，请选「自定义模型…」并填入 ep-… 接入点 ID。';
    }
  }

  const isGreen = /green net check/i.test(msg) || /DataInspectionFailed|data_inspection_failed/i.test(code) || /inappropriate content/i.test(msg) || /绿网/.test(msg);
  if (isGreen) {
    if (/\(output\)|output data/i.test(msg)) {
      return '这是阿里云百炼的内容安全审核（绿网，DataInspectionFailed）拦截了模型刚生成的图片，不是网络、Key 或余额问题，通常也不会对失败结果计费。输出审核带一定随机性，直接点「重试」有时就能通过；若连续失败，请把提示词改得更含蓄中性，或在左侧「高级选项」里关闭「提示词智能改写」后再试，也可以换用其他模型（Qwen-Image 2.1、万相 2.7、Seedream、MiniMax H3 等）。';
    }
    if (/image\s*\(input\)|input image/i.test(msg)) {
      return '参考图被阿里云百炼的内容安全审核（绿网）拦截，还没有开始生成。请更换参考图，或降低参考图的敏感程度后重试。';
    }
    if (/\(input\)|input data|input\b|text/i.test(msg)) {
      return '提示词被阿里云百炼的内容安全审核（绿网，DataInspectionFailed）拦截，还没有开始生成。请把提示词改得更含蓄、中性（避免露骨、暴力、真实人物或品牌 / IP 名称等），再重新生成。';
    }
    return '内容被阿里云百炼的内容安全审核（绿网，DataInspectionFailed）拦截。请调整提示词或参考图后重试。';
  }
  if (/IPInfringementSuspect|版权|infring/i.test(`${msg} ${code}`)) {
    return '提示词或改写结果可能涉及受版权保护的作品 / 角色 / 名人，被百炼版权审核拦截。请去掉具体作品名、角色名或真实人名，或关闭「提示词智能改写」后再试。';
  }
  if (provider === 'gemini' && /safety|blocked|prohibited|policy/i.test(msg)) {
    return 'Gemini 的安全策略拦截了这次请求或输出。可以把提示词改得更含蓄中性后重试，或换用其他模型。';
  }
  if (provider === 'minimax' && /sensitive|risk|safety|审核|inappropriate|moderation/i.test(msg)) {
    return 'MiniMax 的内容安全审核拦截了这次请求或输出，请调整提示词 / 参考图后重试。';
  }
  if (/content.?policy|safety|moderation|违反.*政策|内容政策/i.test(msg)) {
    return '请求或输出触发了模型平台的内容安全审核，请把提示词改得更含蓄中性后重试，或换一个模型。';
  }
  return '';
}

function trimSlash(u) {
  return String(u || '').trim().replace(/\/+$/, '');
}

function normalizeDashscopeBase(u) {
  let base = trimSlash(u || 'https://dashscope.aliyuncs.com');
  base = base.replace(/\/api\/v1$/i, '').replace(/\/compatible-mode\/v1$/i, '');
  return base;
}

function normalizeMinimaxBase(u) {
  let base = trimSlash(u || 'https://api.minimax.cn');
  base = base.replace(/\/v1$/i, '');
  return base;
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function extractErrorMessage(json, text) {
  if (json && typeof json === 'object') {
    const e = json.error;
    if (e) {
      if (typeof e === 'string') return e;
      return e.message || e.code || JSON.stringify(e);
    }
    const rm = json.ResponseMetadata?.Error;
    if (rm) return `${rm.Code || ''}${rm.Message ? `：${rm.Message}` : ''}`;
    if (json.message) return String(json.message);
    if (json.msg) return String(json.msg);
    if (json.detail) return typeof json.detail === 'string' ? json.detail : JSON.stringify(json.detail);
  }
  const t = String(text || '').trim();
  return t ? t.slice(0, 400) : '接口返回错误';
}

async function requestJson(url, { method = 'GET', headers = {}, body, timeoutMs = 240000 } = {}) {
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const msg = err?.name === 'TimeoutError' ? `请求超时（${Math.round(timeoutMs / 1000)} 秒）` : `网络请求失败：${err?.cause?.message || err?.message || err}`;
    throw new ProviderError(msg, { code: 'NETWORK' });
  }
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    throw new ProviderError(extractErrorMessage(json, text), { status: res.status, raw: json || text.slice(0, 800) });
  }
  if (!json) throw new ProviderError(`接口返回了无法解析的内容：${text.slice(0, 160)}`, { raw: text.slice(0, 800) });
  if (json.error && !json.data && !json.candidates && !json.output) {
    throw new ProviderError(extractErrorMessage(json, text), { status: res.status, raw: json });
  }
  return json;
}

/* ------------------------------------------------------------------ */
/* 提示词组装                                                          */
/* ------------------------------------------------------------------ */

export function buildInpaintPrompt(provider, instruction) {
  const ins = String(instruction || '').trim();
  if (provider === 'openai') {
    return `【局部重绘】请只修改蒙版（mask）标出的区域，其余区域的内容、构图、光影与画风必须保持完全不变，并让修改区域与原图自然融合。\n修改要求：${ins}`;
  }
  return `【局部重绘任务】第 1 张图是原图，第 2 张图是区域标注图：标注图中用半透明红色涂抹的区域为需要修改的区域，其余区域未涂抹。\n修改要求（必须按此要求在红色区域内画出看得见的改动，不要把原图原样复制）：${ins}\n请只修改红色标注覆盖的区域，其他所有区域的内容、构图、人物身份、光影和画风必须保持完全不变，并使修改区域与原图自然衔接融合。`;
}

export function buildFinalPrompt(userPrompt, styleFragments = []) {
  const parts = [String(userPrompt || '').trim()];
  for (const f of styleFragments) if (f && String(f).trim()) parts.push(String(f).trim());
  return parts.filter(Boolean).join('，');
}

/**
 * 负面提示词处理：
 * - 模型原生支持 negative_prompt（百炼 Qwen 3.0 / 2.0、万相 2.6 等）→ mode='native'，不改提示词；
 * - 不支持原生参数的平台（Seedream / MiniMax / Gemini / OpenAI 兼容等）→ 兼容模式把负面词以「避免出现以下内容：…」附到提示词末尾；
 * - 关闭兼容模式则不生效（仅随作品记录）；演示模式忽略。
 */
export function applyNegativeCompat({ provider, model, prompt, negativePrompt, negativeCompat = true }) {
  const neg = String(negativePrompt || '').trim();
  if (!neg || provider === 'mock') return { prompt, mode: '' };
  if (supportsNativeNegative(provider, model)) return { prompt, mode: 'native' };
  if (negativeCompat === false) return { prompt, mode: 'ignored' };
  return { prompt: `${prompt}\n避免出现以下内容：${neg}`, mode: 'compat' };
}

/* ------------------------------------------------------------------ */
/* 火山方舟 Seedream                                                   */
/* ------------------------------------------------------------------ */

async function generateArk({ creds, p }) {
  const base = trimSlash(creds.baseURL || 'https://ark.cn-beijing.volces.com/api/v3');
  const hasRef = (p.mode === 'img2img' || p.mode === 'inpaint') && p.images.length > 0;
  const caps = modelCapabilities('ark', p.model);
  const body = {
    model: p.model,
    prompt: p.mode === 'inpaint' ? buildInpaintPrompt('ark', p.prompt) : p.prompt,
    response_format: 'b64_json',
    watermark: false,
  };
  if (!hasRef) {
    body.size = resolveArkSize(p.model, p.ratio, p.tier);
  } else if (p.mode === 'inpaint') {
    body.image = [p.images[0], p.images[1]].filter(Boolean).slice(0, 2);
  } else {
    body.image = p.images.slice(0, Math.max(2, caps.maxRefs || 10));
  }
  if (p.seed !== undefined && p.seed !== null && p.seed !== '') body.seed = Number(p.seed);

  const json = await requestJson(`${base}/images/generations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${creds.apiKey}` },
    body,
    timeoutMs: 300000,
  });
  const datas = Array.isArray(json.data) ? json.data : [];
  const images = [];
  let lastErr = '';
  for (const d of datas) {
    if (d?.error) {
      lastErr = d.error.message || JSON.stringify(d.error);
      continue;
    }
    if (d?.b64_json) {
      const buffer = Buffer.from(String(d.b64_json).replace(/^data:[^;]+;base64,/, ''), 'base64');
      images.push({ buffer, mime: sniffMime(buffer) });
    } else if (d?.url) {
      images.push(await imageFromUrlOrData(d.url));
    }
  }
  if (!images.length) {
    throw new ProviderError(lastErr || '模型未返回图片', { raw: json });
  }
  return { images, meta: { size: datas[0]?.size || body.size || null } };
}

/* ------------------------------------------------------------------ */
/* 阿里百炼 Qwen-Image / 万相                                           */
/* ------------------------------------------------------------------ */

function dashscopeSupportsNegative(model) {
  return supportsNativeNegative('dashscope', model);
}

async function generateDashscope({ creds, p }) {
  const base = normalizeDashscopeBase(creds.baseURL);
  const hasRef = (p.mode === 'img2img' || p.mode === 'inpaint') && p.images.length > 0;
  const caps = modelCapabilities('dashscope', p.model);
  const content = [];
  if (hasRef) {
    const maxRefs = Math.max(1, caps.maxRefs || 3);
    if (p.mode === 'inpaint') {
      for (const img of [p.images[0], p.images[1]].filter(Boolean).slice(0, maxRefs)) content.push({ image: img });
    } else {
      for (const img of p.images.slice(0, maxRefs)) content.push({ image: img });
    }
  }
  content.push({ text: p.mode === 'inpaint' ? buildInpaintPrompt('dashscope', p.prompt) : p.prompt });

  const isWan27 = /^wan2\.7/i.test(p.model);
  const isWan26 = /^wan2\.6/i.test(p.model);
  const params = { watermark: false, n: 1 };
  if (!isWan27) params.prompt_extend = p.promptExtend !== false;

  if (!hasRef) {
    params.size = resolveDashscopeSize(p.model, p.ratio, p.tier, false);
  } else if (isWan26) {
    throw new ProviderError('万相 2.6 文生图模型不支持参考图，请改用万相 2.7 或 Qwen-Image 系列', { code: 'MODEL_NO_IMG' });
  }
  // 图生图 / 局部重绘：不传 size，让输出跟随输入图比例
  if (p.negativePrompt && dashscopeSupportsNegative(p.model)) params.negative_prompt = p.negativePrompt;
  if (p.seed !== undefined && p.seed !== null && p.seed !== '') params.seed = Number(p.seed);

  // 输出图片被绿网审核拦截带随机性：自动重试一次（只对成功出图计费）
  let json = null;
  let retriedOutputCheck = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      json = await requestJson(`${base}/api/v1/services/aigc/multimodal-generation/generation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${creds.apiKey}` },
        body: { model: p.model, input: { messages: [{ role: 'user', content }] }, parameters: params },
        timeoutMs: 300000,
      });
      break;
    } catch (err) {
      const msg = String(err?.message || '');
      const code = err?.raw && typeof err.raw === 'object' ? String(err.raw.code || '') : '';
      const outputRejected =
        /Green net check rejected image\s*\(output\)|Output data may contain inappropriate content/i.test(msg) ||
        (code === 'DataInspectionFailed' && /\(output\)|output data/i.test(msg));
      if (outputRejected && attempt === 0) {
        retriedOutputCheck = true;
        await new Promise((r) => setTimeout(r, 900));
        continue;
      }
      throw err;
    }
  }
  if (json.code && !json.output) {
    throw new ProviderError(`${json.code}：${json.message || ''}`, { raw: json });
  }
  const images = [];
  for (const ch of json.output?.choices || []) {
    for (const part of ch?.message?.content || []) {
      if (part?.image) images.push(await imageFromUrlOrData(part.image));
    }
  }
  if (!images.length) {
    throw new ProviderError(json.message || '模型未返回图片', { raw: json });
  }
  return {
    images,
    meta: {
      size: params.size || null,
      ...(retriedOutputCheck ? { notice: '刚生成的图片曾被百炼绿网审核拦截，已自动重试并成功出图' } : {}),
    },
  };
}

/* ------------------------------------------------------------------ */
/* Google Gemini                                                       */
/* ------------------------------------------------------------------ */

async function generateGemini({ creds, p }) {
  const base = trimSlash(creds.baseURL || 'https://generativelanguage.googleapis.com');
  const hasRef = (p.mode === 'img2img' || p.mode === 'inpaint') && p.images.length > 0;
  const caps = modelCapabilities('gemini', p.model);
  const parts = [];
  if (hasRef) {
    const maxRefs = Math.max(1, caps.maxRefs || 14);
    const refs = p.mode === 'inpaint' ? [p.images[0], p.images[1]].filter(Boolean) : p.images;
    for (const img of refs.slice(0, maxRefs)) {
      const { mime, data } = splitDataURL(img);
      parts.push({ inlineData: { mimeType: mime, data } });
    }
  }
  parts.push({ text: p.mode === 'inpaint' ? buildInpaintPrompt('gemini', p.prompt) : p.prompt });

  const generationConfig = { responseModalities: ['TEXT', 'IMAGE'] };
  const is25 = /2\.5/.test(p.model);
  const imageConfig = {};
  if (!hasRef && p.ratio) imageConfig.aspectRatio = p.ratio;
  if (!is25 && p.tier && ['1K', '2K', '4K'].includes(p.tier)) imageConfig.imageSize = p.tier;
  if (Object.keys(imageConfig).length) generationConfig.imageConfig = imageConfig;

  const json = await requestJson(`${base}/v1beta/models/${encodeURIComponent(p.model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': creds.apiKey },
    body: { contents: [{ role: 'user', parts }], generationConfig },
    timeoutMs: 300000,
  });
  if (json.promptFeedback?.blockReason) {
    throw new ProviderError(`请求被 Gemini 安全策略拦截（${json.promptFeedback.blockReason}）`, { raw: json });
  }
  const cand = json.candidates?.[0];
  if (!cand) throw new ProviderError('模型未返回候选结果', { raw: json });
  const texts = [];
  const images = [];
  for (const part of cand.content?.parts || []) {
    const inline = part.inlineData || part.inline_data;
    if (inline?.data) {
      const buffer = Buffer.from(inline.data, 'base64');
      images.push({ buffer, mime: inline.mimeType || inline.mime_type || sniffMime(buffer) });
    }
    if (part.text && !part.thought) texts.push(String(part.text));
  }
  if (!images.length) {
    const reason = cand.finishReason && cand.finishReason !== 'STOP' ? `（finishReason: ${cand.finishReason}）` : '';
    throw new ProviderError(`${texts.join(' ').trim() || '模型未返回图片'}${reason}`, { raw: json });
  }
  return { images, meta: { text: texts.join('\n').trim() || undefined } };
}

/* ------------------------------------------------------------------ */
/* OpenAI 兼容（images/generations & images/edits & JSON image 扩展）     */
/* ------------------------------------------------------------------ */

function gptSize(ratioId) {
  const r = RATIO_MAP[ratioId] || RATIO_MAP['1:1'];
  if (r.w === r.h) return '1024x1024';
  return r.w > r.h ? '1536x1024' : '1024x1536';
}

function dalle3Size(ratioId) {
  const r = RATIO_MAP[ratioId] || RATIO_MAP['1:1'];
  if (r.w === r.h) return '1024x1024';
  return r.w > r.h ? '1792x1024' : '1024x1792';
}

function guessJsonEdit(base, model) {
  const b = String(base || '').toLowerCase();
  if (b.includes('siliconflow') || b.includes('dashscope') || b.includes('aliyuncs.com')) return true;
  return /qwen|flux|kolors|seedream|cogview|hunyuan|wanx|wan2|glm|doubao|seededit/i.test(String(model || ''));
}

function toBlobFromDataURL(dataURL) {
  const { mime, buffer } = splitDataURL(dataURL);
  return new Blob([buffer], { type: mime });
}

async function generateOpenai({ creds, p }) {
  const base = trimSlash(creds.baseURL || 'https://api.openai.com/v1');
  const hasRef = (p.mode === 'img2img' || p.mode === 'inpaint') && p.images.length > 0;
  const isGptImage = /^gpt-image/i.test(p.model);
  const isDalle3 = /^dall-e-3/i.test(p.model);
  const size = isGptImage ? gptSize(p.ratio) : isDalle3 ? dalle3Size(p.ratio) : (() => {
    const s = resolveGenericSize(p.ratio, p.tier);
    return `${s.width}x${s.height}`;
  })();

  let useEdits = false;
  if (hasRef) {
    const em = creds.editMode && creds.editMode !== 'auto' ? creds.editMode : (isGptImage ? 'edits' : guessJsonEdit(base, p.model) ? 'json' : 'edits');
    useEdits = em === 'edits';
  }

  const authHeaders = { Authorization: `Bearer ${creds.apiKey}` };
  let json;

  if (!useEdits) {
    // JSON：images/generations（文生图；或 JSON 图生图 / 局部重绘）
    const body = { model: p.model, prompt: p.prompt, n: 1, size };
    if (hasRef) {
      if (p.mode === 'inpaint') {
        body.prompt = buildInpaintPrompt('dashscope', p.prompt);
        body.image = [p.images[0], p.images[1]].filter(Boolean).slice(0, 2);
      } else {
        body.image = p.images.length === 1 ? p.images[0] : p.images.slice(0, 10);
      }
    }
    json = await requestJson(`${base}/images/generations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body,
      timeoutMs: 300000,
    });
  } else {
    // multipart：images/edits
    const form = new FormData();
    form.append('model', p.model);
    form.append('prompt', p.mode === 'inpaint' ? buildInpaintPrompt('openai', p.prompt) : p.prompt);
    form.append('n', '1');
    form.append('size', size);
    const list = p.mode === 'inpaint' ? [p.images[0]].filter(Boolean) : p.images.slice(0, 16);
    list.forEach((img, i) => {
      const blob = toBlobFromDataURL(img);
      const parsed = parseDataURL(img);
      const name = `image_${i}.${extForMime(parsed?.mime || 'image/png')}`;
      form.append(list.length === 1 ? 'image' : 'image[]', blob, name);
    });
    if (p.mode === 'inpaint' && p.mask) {
      const blob = toBlobFromDataURL(p.mask);
      form.append('mask', blob, 'mask.png');
    }
    json = await requestJson(`${base}/images/edits`, {
      method: 'POST',
      headers: authHeaders,
      body: form,
      timeoutMs: 300000,
    });
  }

  const datas = Array.isArray(json.data) ? json.data : [];
  const images = [];
  let lastErr = '';
  for (const d of datas) {
    if (!d) continue;
    if (d.b64_json) {
      const buffer = Buffer.from(String(d.b64_json).replace(/^data:[^;]+;base64,/, ''), 'base64');
      images.push({ buffer, mime: sniffMime(buffer) });
    } else if (d.url) {
      images.push(await imageFromUrlOrData(d.url));
    } else if (d.error) {
      lastErr = d.error.message || JSON.stringify(d.error);
    }
  }
  if (!images.length) {
    throw new ProviderError(lastErr || json.message || '模型未返回图片', { raw: json });
  }
  return { images, meta: { size, revisedPrompt: datas[0]?.revised_prompt || null } };
}

/* ------------------------------------------------------------------ */
/* MiniMax：H3 Image（images/generations、images/edits）与经典 image-01   */
/* ------------------------------------------------------------------ */

async function generateMinimax({ creds, p }) {
  const base = normalizeMinimaxBase(creds.baseURL);
  const hasRef = (p.mode === 'img2img' || p.mode === 'inpaint') && p.images.length > 0;
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${creds.apiKey}` };

  // 经典 image-01 / image-01-live（仅文生图）
  if (/^image-01/i.test(p.model)) {
    if (hasRef) {
      throw new ProviderError('MiniMax image-01 经典模型不支持参考图 / 局部重绘，请改用 MiniMax-H3-Image 系列', { code: 'MODEL_NO_IMG' });
    }
    const ratio = p.model === 'image-01-live' && p.ratio === '21:9' ? '16:9' : p.ratio;
    const body = {
      model: p.model,
      prompt: p.prompt,
      aspect_ratio: ratio,
      response_format: 'base64',
      n: 1,
      prompt_optimizer: p.promptExtend !== false,
      aigc_watermark: false,
    };
    if (p.seed !== undefined && p.seed !== null && p.seed !== '') body.seed = Number(p.seed);
    const json = await requestJson(`${base}/v1/image_generation`, { method: 'POST', headers, body, timeoutMs: 300000 });
    const br = json.base_resp;
    if (br && br.status_code !== 0) {
      throw new ProviderError(`MiniMax 返回错误（${br.status_code}）：${br.status_msg || ''}`, { raw: json });
    }
    const images = [];
    for (const b64 of json.data?.image_base64 || []) {
      const buffer = Buffer.from(String(b64).replace(/^data:[^;]+;base64,/, ''), 'base64');
      images.push({ buffer, mime: sniffMime(buffer) });
    }
    for (const u of json.data?.image_urls || []) {
      if (u) images.push(await imageFromUrlOrData(u));
    }
    if (!images.length) throw new ProviderError('MiniMax 未返回图片', { raw: json });
    return { images, meta: { size: null } };
  }

  // H3 Image 系列：文生图 / 图片编辑
  const area = p.tier === '1.5K' ? '2K' : ['1K', '2K', '4K'].includes(p.tier) ? p.tier : '2K';
  const body = {
    model: p.model,
    prompt: hasRef && p.mode === 'inpaint' ? buildInpaintPrompt('minimax', p.prompt) : p.prompt,
    n: 1,
    aspect_ratio: p.ratio,
    area,
    response_format: 'b64_json',
    // 用 PNG 无损输出，避免 JPEG 压缩在网点/排线/丝袜等细密纹理上产生彩边与噪点（n=1 时 1K–4K 都在 PNG 面积上限内）
    output_format: 'png',
  };
  let url;
  if (hasRef) {
    url = `${base}/v1/images/edits`;
    const refs = p.mode === 'inpaint' ? [p.images[0], p.images[1]].filter(Boolean) : p.images;
    body.images = refs.slice(0, 16).map((img) => ({ image_url: img }));
  } else {
    url = `${base}/v1/images/generations`;
    // H3 文生图支持关闭提示词增强；关闭时必须给出 aspect_ratio（上面已传）
    body.disable_prompt_enhanced = p.promptExtend === false;
  }
  // 服务端最长可等待 600 秒，客户端超时不低于 600 秒
  const json = await requestJson(url, { method: 'POST', headers, body, timeoutMs: 620000 });
  const datas = Array.isArray(json.data) ? json.data : [];
  const images = [];
  let lastErr = '';
  for (const d of datas) {
    if (d?.error) {
      lastErr = d.error.message || JSON.stringify(d.error);
      continue;
    }
    if (d?.b64_json) {
      const buffer = Buffer.from(String(d.b64_json).replace(/^data:[^;]+;base64,/, ''), 'base64');
      images.push({ buffer, mime: sniffMime(buffer) });
    } else if (d?.url) {
      images.push(await imageFromUrlOrData(d.url));
    }
  }
  if (!images.length) throw new ProviderError(lastErr || 'MiniMax 未返回图片', { raw: json });
  return { images, meta: { size: datas[0]?.size || null, revisedPrompt: datas[0]?.revised_prompt || null } };
}

/* ------------------------------------------------------------------ */
/* 演示模式（占位图）                                                   */
/* ------------------------------------------------------------------ */

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function xmlEscape(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function wrapText(text, maxUnits, maxLines) {
  const lines = [];
  let cur = '';
  let units = 0;
  for (const ch of Array.from(String(text || ''))) {
    if (ch === '\n') {
      if (cur) lines.push(cur);
      cur = '';
      units = 0;
      continue;
    }
    const u = /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/.test(ch) ? 1 : 0.56;
    if (units + u > maxUnits) {
      lines.push(cur);
      cur = ch;
      units = u;
      if (lines.length >= maxLines) break;
    } else {
      cur += ch;
      units += u;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines;
}

function mockSvg(p) {
  const area = TIER_AREA[p.tier] || TIER_AREA['1K'];
  const { width, height } = fitArea(p.ratio, area, { step: 64 });
  const seed = hashStr(`${p.prompt}|${Date.now()}`);
  const hue = seed % 360;
  const hue2 = (hue + 60 + (seed % 80)) % 360;
  const hue3 = (hue + 300) % 360;
  const font = Math.round(Math.min(width, height) / 22);
  const lines = wrapText(p.prompt, Math.max(8, Math.floor((width * 0.78) / font)), 5);
  const startY = height / 2 - ((lines.length - 1) * font * 1.5) / 2;
  const labelSize = Math.round(Math.min(width, height) / 36);
  const tag = p.mode === 'inpaint' ? '局部重绘 · 演示占位' : p.mode === 'img2img' ? '图生图 · 演示占位' : '文生图 · 演示占位';
  const bodyText = lines
    .map((l, i) => `<text x="${width / 2}" y="${startY + i * font * 1.5}" text-anchor="middle" font-size="${font}" font-weight="600" fill="rgba(255,255,255,0.94)" font-family="'Microsoft YaHei','PingFang SC','Noto Sans SC',sans-serif">${xmlEscape(l)}</text>`)
    .join('\n  ');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="hsl(${hue},48%,16%)"/>
      <stop offset="0.55" stop-color="hsl(${(hue + 30) % 360},42%,10%)"/>
      <stop offset="1" stop-color="hsl(${hue2},48%,17%)"/>
    </linearGradient>
    <radialGradient id="g1" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="hsl(${hue},92%,66%)" stop-opacity="0.85"/>
      <stop offset="1" stop-color="hsl(${hue},92%,66%)" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="g2" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="hsl(${hue3},90%,64%)" stop-opacity="0.75"/>
      <stop offset="1" stop-color="hsl(${hue3},90%,64%)" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="g3" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="hsl(${hue2},92%,68%)" stop-opacity="0.7"/>
      <stop offset="1" stop-color="hsl(${hue2},92%,68%)" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="shine" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#fff" stop-opacity="0.16"/>
      <stop offset="0.5" stop-color="#fff" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="url(#bg)"/>
  <circle cx="${width * 0.2}" cy="${height * 0.22}" r="${Math.max(width, height) * 0.42}" fill="url(#g1)"/>
  <circle cx="${width * 0.86}" cy="${height * 0.78}" r="${Math.max(width, height) * 0.46}" fill="url(#g2)"/>
  <circle cx="${width * 0.72}" cy="${height * 0.12}" r="${Math.max(width, height) * 0.26}" fill="url(#g3)"/>
  <rect x="${width * 0.06}" y="${height * 0.06}" width="${width * 0.88}" height="${height * 0.88}" rx="${Math.min(width, height) * 0.035}" fill="url(#shine)" stroke="rgba(255,255,255,0.22)" stroke-width="${Math.max(1.5, Math.min(width, height) / 500)}"/>
  <text x="${width * 0.09}" y="${height * 0.135}" font-size="${labelSize}" fill="rgba(255,255,255,0.72)" font-family="'Microsoft YaHei','PingFang SC',sans-serif" letter-spacing="${labelSize * 0.12}">画境 · 演示模式 DEMO</text>
  <text x="${width * 0.91}" y="${height * 0.135}" text-anchor="end" font-size="${labelSize}" fill="rgba(255,255,255,0.72)" font-family="'Microsoft YaHei','PingFang SC',sans-serif">${xmlEscape(tag)}</text>
  ${bodyText}
  <text x="${width * 0.91}" y="${height * 0.915}" text-anchor="end" font-size="${labelSize}" fill="rgba(255,255,255,0.6)" font-family="'Microsoft YaHei','PingFang SC',sans-serif">${xmlEscape(p.ratio || '1:1')} · ${width}×${height} · 占位图</text>
</svg>`;
  return { buffer: Buffer.from(svg, 'utf8'), mime: 'image/svg+xml' };
}

async function generateMock({ p }) {
  const img = mockSvg(p);
  return { images: [img], meta: { size: null, demo: true } };
}

/* ------------------------------------------------------------------ */
/* 统一入口                                                            */
/* ------------------------------------------------------------------ */

export async function runGeneration({ provider, creds, params }) {
  const p = {
    model: String(params.model || '').trim(),
    prompt: String(params.prompt || '').trim(),
    userPrompt: String(params.userPrompt || params.prompt || '').trim(),
    negativePrompt: String(params.negativePrompt || '').trim(),
    ratio: params.ratio || '1:1',
    tier: params.tier || '2K',
    mode: params.mode === 'inpaint' || params.mode === 'img2img' ? params.mode : 't2i',
    images: Array.isArray(params.images) ? params.images.filter((x) => typeof x === 'string' && x.length > 32) : [],
    mask: typeof params.mask === 'string' ? params.mask : null,
    seed: params.seed,
    promptExtend: params.promptExtend !== false,
  };
  if (!p.prompt && p.mode !== 'img2img') throw new ProviderError('提示词不能为空');
  if (provider !== 'mock' && !creds.apiKey) {
    throw new ProviderError('尚未配置该平台的 API Key，请点击右上角「设置」填写', { code: 'NO_KEY' });
  }
  try {
    switch (provider) {
      case 'ark':
        return await generateArk({ creds, p });
      case 'dashscope':
        return await generateDashscope({ creds, p });
      case 'gemini':
        return await generateGemini({ creds, p });
      case 'openai':
        return await generateOpenai({ creds, p });
      case 'minimax':
        return await generateMinimax({ creds, p });
      case 'mock':
        return await generateMock({ p });
      default:
        throw new ProviderError(`不支持的平台：${provider}`);
    }
  } catch (err) {
    if (err instanceof ProviderError && !err.hint) {
      const hint = moderationHint(provider, err.message, err.raw);
      if (hint) err.hint = hint;
    }
    throw err;
  }
}

/* ------------------------------------------------------------------ */
/* 提示词反推（视觉理解）                                               */
/* ------------------------------------------------------------------ */

function describeInstruction(lang) {
  if (lang === 'en') {
    return 'You are an expert AI art prompt writer. Look at this image and write a single paragraph that can be used directly as an AI image generation prompt in English. Cover in order: subject and characters (appearance, hair, expression, outfit), action and interaction, setting and environment, composition and camera angle, lighting and color palette, art style and quality. Use comma-separated descriptive phrases, no bullet points, no title, no explanation. Output only the prompt itself, within 130 words.';
  }
  return '你是一位资深的 AI 绘画提示词专家。请仔细观察这张图片，写一段可以直接用于 AI 绘画的中文提示词。要求：按「主体与人物（外貌、发型、表情、服饰）→ 动作与互动 → 场景与环境 → 构图与视角 → 光线与色彩 → 画风与画质」的顺序描述，语言具体、有画面感；使用逗号分隔的短语，不要分点、不要标题、不要解释，只输出提示词本身，控制在 180 字以内。';
}

function extractChatText(json) {
  const content = json?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((c) => (typeof c === 'string' ? c : c?.text || '')).join('');
  }
  if (typeof json?.output_text === 'string') return json.output_text;
  return '';
}

function cleanText(t) {
  return String(t || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^```[a-z]*\s*/i, '')
    .replace(/```\s*$/i, '')
    .replace(/^\s*(中文提示词|English prompt|Prompt)[:：]\s*/i, '')
    .trim();
}

function describeHint(provider, message, raw) {
  const msg = String(message || '');
  const code = String(raw && typeof raw === 'object' ? raw.code || raw.error?.code || raw.error?.type || '' : '');
  if (provider === 'ark') {
    if (/ModelNotOpen/i.test(code) || /has not activated the model/i.test(msg)) {
      return '方舟的「视觉反推模型」还没在该账号下开通。请到火山方舟控制台 →「开通管理」开通对应模型，再到「设置 → 火山方舟 → 视觉反推模型」改成该模型名；也可以先用已开通的 doubao-seed-2-1-turbo-260628。';
    }
    if (/InvalidEndpointOrModel|does not exist or you do not have access/i.test(`${code} ${msg}`)) {
      return '「视觉反推模型」不存在或已下线（旧默认 doubao-seed-1-6-vision-250815 已下线）。请到「设置 → 火山方舟 → 视觉反推模型」改为当前可用模型，例如 doubao-seed-2-1-turbo-260628。';
    }
  }
  return moderationHint(provider, message, raw);
}

export async function describeImage(args) {
  try {
    return await describeImageInner(args);
  } catch (err) {
    if (err instanceof ProviderError && !err.hint) {
      const hint = describeHint(args.provider, err.message, err.raw);
      if (hint) err.hint = hint;
    }
    throw err;
  }
}

async function describeImageInner({ provider, creds, image, lang = 'zh' }) {
  const instr = describeInstruction(lang);
  if (provider === 'mock') {
    return { text: '一位白发少女站在雨夜的霓虹街角，撑着透明雨伞回头微笑，湿润的地面倒映着紫红色灯光，夜景，电影感构图，细腻光影，高清插画质感（演示模式：这是固定示例文本）' };
  }
  if (!creds.apiKey) throw new ProviderError('尚未配置该平台的 API Key，请先在「设置」中填写', { code: 'NO_KEY' });
  const model = String(creds.visionModel || '').trim();
  if (!model) throw new ProviderError('尚未配置视觉反推模型，请在「设置」中填写');

  if (provider === 'gemini') {
    const { mime, data } = splitDataURL(image);
    const base = trimSlash(creds.baseURL || 'https://generativelanguage.googleapis.com');
    const json = await requestJson(`${base}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': creds.apiKey },
      body: {
        contents: [{ role: 'user', parts: [{ inlineData: { mimeType: mime, data } }, { text: instr }] }],
        generationConfig: { maxOutputTokens: 4096 },
      },
      timeoutMs: 120000,
    });
    const cand = json.candidates?.[0];
    const text = (cand?.content?.parts || []).filter((p) => p.text && !p.thought).map((p) => p.text).join('');
    if (!text.trim()) throw new ProviderError('视觉模型未返回文本结果，请检查反推模型名是否正确', { raw: json });
    return { text: cleanText(text) };
  }

  let url;
  if (provider === 'ark') url = `${trimSlash(creds.baseURL || 'https://ark.cn-beijing.volces.com/api/v3')}/chat/completions`;
  else if (provider === 'dashscope') url = `${normalizeDashscopeBase(creds.baseURL)}/compatible-mode/v1/chat/completions`;
  else if (provider === 'minimax') url = `${normalizeMinimaxBase(creds.baseURL)}/v1/chat/completions`;
  else url = `${trimSlash(creds.baseURL || 'https://api.openai.com/v1')}/chat/completions`;

  const json = await requestJson(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${creds.apiKey}` },
    body: {
      model,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: image } },
            { type: 'text', text: instr },
          ],
        },
      ],
    },
    timeoutMs: 180000,
  });
  const text = extractChatText(json);
  if (!text.trim()) {
    const br = json?.base_resp;
    if (br && br.status_code !== 0) {
      throw new ProviderError(`MiniMax 返回错误（${br.status_code}）：${br.status_msg || ''}`, { raw: json });
    }
    throw new ProviderError('视觉模型未返回文本结果，请检查反推模型名是否正确', { raw: json });
  }
  return { text: cleanText(text) };
}
