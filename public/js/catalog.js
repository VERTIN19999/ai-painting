// 共享目录：前端与后端共同 import 这一份纯数据（不依赖任何浏览器 API）

export const APP_NAME = '画境';
export const APP_SUB = 'AI 绘画工坊';

export const RATIOS = [
  { id: '1:1', label: '1:1', w: 1, h: 1 },
  { id: '4:3', label: '4:3', w: 4, h: 3 },
  { id: '3:4', label: '3:4', w: 3, h: 4 },
  { id: '16:9', label: '16:9', w: 16, h: 9 },
  { id: '9:16', label: '9:16', w: 9, h: 16 },
  { id: '3:2', label: '3:2', w: 3, h: 2 },
  { id: '2:3', label: '2:3', w: 2, h: 3 },
  { id: '21:9', label: '21:9', w: 21, h: 9 },
];

export const RATIO_MAP = Object.fromEntries(RATIOS.map((r) => [r.id, r]));

export const TIER_AREA = {
  '1K': 1024 * 1024,
  '1.5K': 1536 * 1536,
  '2K': 2048 * 2048,
  '4K': 4096 * 4096,
};

export const DEFAULT_NEGATIVE =
  '低分辨率，低画质，模糊，噪点，过曝，畸变，肢体畸形，多余的手指，错误的手部结构，五官扭曲，画面过饱和，水印，文字，签名，边框';

// 负面提示词快捷片段（点一下追加到负面提示词，再点一下移除）
export const NEGATIVE_PRESETS = [
  { id: 'quality', label: '低画质', text: '低分辨率，低画质，模糊，噪点' },
  { id: 'hand', label: '手部畸形', text: '多余的手指，错误的手部结构，肢体畸形' },
  { id: 'face', label: '五官崩坏', text: '五官扭曲，面部不对称' },
  { id: 'text', label: '文字水印', text: '水印，文字，签名，边框' },
  { id: 'over', label: '过曝/AI感', text: '过曝，过饱和，塑料感，AI感' },
];

// 哪些平台 / 模型原生支持 negative_prompt 参数（其余平台需要「兼容模式」附到提示词末尾）
export function supportsNativeNegative(provider, model) {
  if (provider !== 'dashscope') return false;
  const m = String(model || '');
  return (
    /^qwen-image-3/i.test(m) ||
    /^qwen-image-2\.0/i.test(m) ||
    /^qwen-image-plus/i.test(m) ||
    /^qwen-image$/i.test(m) ||
    /^wan2\.6/i.test(m)
  );
}

export const PROVIDERS = [
  {
    id: 'ark',
    name: '火山方舟',
    sub: 'Seedream · 即梦同源',
    color: '#60a5fa',
    keyEnv: 'ARK_API_KEY',
    keyPlaceholder: '方舟 API Key',
    docsUrl: 'https://console.volcengine.com/ark/region:ark+cn-beijing/apiKey',
    docsLabel: '火山方舟控制台 → API Key',
    defaults: {
      baseURL: 'https://ark.cn-beijing.volces.com/api/v3',
      visionModel: 'doubao-seed-2-1-turbo-260628',
    },
    billing: { type: 'aksk', label: '火山引擎 AK/SK', note: '使用火山引擎费用中心只读接口查询云账户可用余额' },
    intro: '字节跳动 Seedream 系列，中文提示词理解出色，支持多参考图与图像编辑。',
  },
  {
    id: 'dashscope',
    name: '阿里百炼',
    sub: 'Qwen-Image · 万相',
    color: '#fb923c',
    keyEnv: 'DASHSCOPE_API_KEY',
    keyPlaceholder: '百炼 API Key（sk-...）',
    docsUrl: 'https://bailian.console.aliyun.com/?apiKey=1#/api-key',
    docsLabel: '阿里云百炼控制台 → API Key',
    defaults: {
      baseURL: 'https://dashscope.aliyuncs.com',
      visionModel: 'qwen3-vl-plus',
    },
    billing: { type: 'aksk', label: '阿里云 AK/SK', note: '使用阿里云费用中心 QueryAccountBalance 接口查询账户余额' },
    intro: '通义千问 Qwen-Image 与万相系列，中文文字渲染强，图生图 / 图像编辑能力全面。',
  },
  {
    id: 'minimax',
    name: 'MiniMax',
    sub: 'H3 Image · 海螺',
    color: '#f43f5e',
    keyEnv: 'MINIMAX_API_KEY',
    keyPlaceholder: 'MiniMax API Key',
    docsUrl: 'https://platform.minimax.cn/',
    docsLabel: 'MiniMax 开放平台控制台',
    defaults: {
      baseURL: 'https://api.minimax.cn',
      visionModel: 'MiniMax-M4',
    },
    billing: { type: 'adminKey', label: 'Admin API Key', note: '填写 MiniMax 管理密钥（Admin API Key）后可通过官方 /v1/admin/balance 查询按量付费余额；订阅 Key（sk-cp-…）可查询 M Plan 周期额度百分比' },
    intro: 'MiniMax H3 Image 系列支持文生图与 1–16 张参考图的图片编辑；同时兼容经典 image-01 文生图模型。',
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    sub: 'Nano Banana',
    color: '#818cf8',
    keyEnv: 'GEMINI_API_KEY',
    keyPlaceholder: 'Gemini API Key（AIza...）',
    docsUrl: 'https://aistudio.google.com/app/apikey',
    docsLabel: 'Google AI Studio → API Key',
    defaults: {
      baseURL: 'https://generativelanguage.googleapis.com',
      visionModel: 'gemini-2.5-flash',
    },
    billing: { type: 'none', label: '无公开余额接口', note: 'Google 未提供余额查询 API，请在 Google AI Studio 查看用量与账单' },
    intro: 'Gemini 原生图像生成与多轮编辑（Nano Banana 系列），擅长角色一致性与多图融合。',
  },
  {
    id: 'openai',
    name: 'OpenAI 兼容',
    sub: '自定义 Base URL',
    color: '#34d399',
    keyEnv: 'OPENAI_API_KEY',
    keyPlaceholder: 'API Key',
    docsUrl: 'https://platform.openai.com/api-keys',
    docsLabel: 'OpenAI → API Keys',
    defaults: {
      baseURL: 'https://api.openai.com/v1',
      visionModel: 'gpt-4o-mini',
      editMode: 'auto',
    },
    billing: { type: 'auto', label: '自动探测', note: '自动探测服务商余额接口（OpenRouter / 硅基流动 / one-api 中转 / 通用余额接口）' },
    intro: '任何兼容 OpenAI images 接口的服务都可接入：OpenAI 官方、OpenRouter、硅基流动、New API / one-api 中转等。',
  },
  {
    id: 'mock',
    name: '演示模式',
    sub: '占位图 · 无需 Key',
    color: '#c084fc',
    keyEnv: '',
    keyPlaceholder: '',
    docsUrl: '',
    docsLabel: '',
    defaults: {},
    billing: { type: 'demo', label: '演示模式', note: '占位图不调用任何模型，不计费、无额度限制；用来体验界面与流程' },
    intro: '不调用真实模型，生成一张写着提示词的占位图，用于在未配置 API Key 时体验全部流程。',
  },
];

export const PROVIDER_MAP = Object.fromEntries(PROVIDERS.map((p) => [p.id, p]));

// 模型目录：tiers 可选分辨率档位；modes 支持的模式；maxRefs 最多参考图；supportsNegative 正向/反向提示词
export const MODELS = {
  ark: [
    { id: 'doubao-seedream-5-5-261028', name: 'Seedream 5.5', badge: '最新旗舰', desc: '多轮编辑一致性 · 原生透明底 · 高精细（需在方舟控制台开通）', tiers: ['1K', '1.5K', '2K'], modes: ['t2i', 'i2i'], maxRefs: 10 },
    { id: 'doubao-seedream-5-0-pro-260628', name: 'Seedream 5.0 Pro', desc: '旗舰画质 · 单图生成', tiers: ['1K', '1.5K', '2K'], modes: ['t2i', 'i2i'], maxRefs: 10 },
    { id: 'doubao-seedream-5-0-flash-260915', name: 'Seedream 5.0 Flash', desc: '高质量 · 生成更快（需开通）', tiers: ['1K', '1.5K', '2K'], modes: ['t2i', 'i2i'], maxRefs: 10 },
    { id: 'doubao-seedream-4-0-20260415', name: 'Seedream 4.0', desc: '支持组图 · 最高 4K 输出（需开通）', tiers: ['1K', '2K', '4K'], modes: ['t2i', 'i2i'], maxRefs: 14 },
    { id: '__custom__', name: '自定义模型 / 接入点…', desc: '手动填写 Model ID 或 Endpoint ID（ep-...）', custom: true, tiers: ['1K', '1.5K', '2K', '4K'], modes: ['t2i', 'i2i'], maxRefs: 10 },
  ],
  dashscope: [
    { id: 'qwen-image-3.0-pro', name: 'Qwen-Image 3.0 Pro', badge: '推荐', desc: '文生图 + 图像编辑 · 文字渲染强', tiers: ['1K', '1.5K', '2K'], modes: ['t2i', 'i2i'], maxRefs: 3, supportsNegative: true },
    { id: 'qwen-image-3.0', name: 'Qwen-Image 3.0', desc: '快速且高质量', tiers: ['1K', '1.5K', '2K'], modes: ['t2i', 'i2i'], maxRefs: 3, supportsNegative: true },
    { id: 'qwen-image-2.1-pro', name: 'Qwen-Image 2.1 Pro', desc: '最多 10 张参考图', tiers: ['1K', '1.5K', '2K'], modes: ['t2i', 'i2i'], maxRefs: 10 },
    { id: 'qwen-image-2.1-turbo', name: 'Qwen-Image 2.1 Turbo', desc: '极速出图', tiers: ['1K', '1.5K', '2K'], modes: ['t2i', 'i2i'], maxRefs: 10 },
    { id: 'qwen-image-2.0-pro', name: 'Qwen-Image 2.0 Pro', desc: '上一代专业版', tiers: ['1K', '1.5K', '2K'], modes: ['t2i', 'i2i'], maxRefs: 3 },
    { id: 'qwen-image-2.0', name: 'Qwen-Image 2.0', desc: '上一代标准版', tiers: ['1K', '1.5K', '2K'], modes: ['t2i', 'i2i'], maxRefs: 3 },
    { id: 'wan2.7-image-pro', name: '万相 2.7 Pro', badge: '4K', desc: '文生图 / 图像编辑 / 多图参考', tiers: ['1K', '2K', '4K'], modes: ['t2i', 'i2i'], maxRefs: 9 },
    { id: 'wan2.7-image', name: '万相 2.7', desc: '快速版 · 最高 2K', tiers: ['1K', '2K'], modes: ['t2i', 'i2i'], maxRefs: 9 },
    { id: 'wan2.6-t2i', name: '万相 2.6 文生图', desc: '纯文生图', tiers: ['1K'], modes: ['t2i'], maxRefs: 0 },
    { id: '__custom__', name: '自定义模型…', desc: '手动填写模型名', custom: true, tiers: ['1K', '1.5K', '2K'], modes: ['t2i', 'i2i'], maxRefs: 3 },
  ],
  minimax: [
    { id: 'MiniMax-H3-Image-Highspeed', name: 'MiniMax H3 Image Highspeed', badge: '高速', desc: 'H3 图片模型高速版 · 文生图 + 图片编辑（1–16 张参考图）', tiers: ['1K', '2K', '4K'], modes: ['t2i', 'i2i'], maxRefs: 16 },
    { id: 'MiniMax-H3-Image', name: 'MiniMax H3 Image', badge: '旗舰', desc: '旗舰画质 · 文生图 + 图片编辑（1–16 张参考图）', tiers: ['1K', '2K', '4K'], modes: ['t2i', 'i2i'], maxRefs: 16 },
    { id: 'image-01', name: 'image-01（经典）', desc: '经典文生图模型 · 仅文生图', tiers: ['1K'], modes: ['t2i'], maxRefs: 0 },
    { id: 'image-01-live', name: 'image-01-live（经典）', desc: '经典插画风文生图 · 仅文生图', tiers: ['1K'], modes: ['t2i'], maxRefs: 0 },
    { id: '__custom__', name: '自定义模型…', desc: '手动填写 MiniMax 模型名', custom: true, tiers: ['1K', '2K', '4K'], modes: ['t2i', 'i2i'], maxRefs: 16 },
  ],
  gemini: [
    { id: 'gemini-3-pro-image', name: 'Gemini 3 Pro Image', badge: 'Nano Banana Pro', desc: '复杂构图与多轮编辑旗舰', tiers: ['1K', '2K', '4K'], modes: ['t2i', 'i2i'], maxRefs: 14 },
    { id: 'gemini-3.1-flash-image', name: 'Gemini 3.1 Flash Image', desc: '快速高质量', tiers: ['1K', '2K', '4K'], modes: ['t2i', 'i2i'], maxRefs: 14 },
    { id: 'gemini-3.1-flash-lite-image', name: 'Gemini 3.1 Flash Lite Image', desc: '轻量极速', tiers: ['1K'], modes: ['t2i', 'i2i'], maxRefs: 14 },
    { id: 'gemini-2.5-flash-image', name: 'Gemini 2.5 Flash Image', desc: 'Nano Banana 初代 · 最多 3 张参考图', tiers: ['1K'], modes: ['t2i', 'i2i'], maxRefs: 3 },
    { id: '__custom__', name: '自定义模型…', desc: '手动填写模型名', custom: true, tiers: ['1K', '2K', '4K'], modes: ['t2i', 'i2i'], maxRefs: 14 },
  ],
  openai: [
    { id: 'gpt-image-1.5', name: 'GPT Image 1.5', desc: 'OpenAI 图像模型', tiers: ['1K'], modes: ['t2i', 'i2i'], maxRefs: 16, sizeMode: 'gpt' },
    { id: 'gpt-image-1', name: 'GPT Image 1', desc: 'OpenAI 图像模型', tiers: ['1K'], modes: ['t2i', 'i2i'], maxRefs: 16, sizeMode: 'gpt' },
    { id: 'dall-e-3', name: 'DALL·E 3', desc: '纯文生图', tiers: ['1K'], modes: ['t2i'], maxRefs: 0, sizeMode: 'dalle3' },
    { id: '__custom__', name: '自定义模型…', desc: '适用 OpenRouter / 硅基流动 / 中转站等其他模型', custom: true, tiers: ['1K', '2K'], modes: ['t2i', 'i2i'], maxRefs: 4 },
  ],
  mock: [
    { id: 'mock-v1', name: '演示占位图', desc: '不调用模型，生成占位图', tiers: ['1K', '2K'], modes: ['t2i', 'i2i'], maxRefs: 4, supportsNegative: false },
  ],
};

export function findModel(provider, modelId) {
  const list = MODELS[provider] || [];
  return list.find((m) => m.id === modelId) || null;
}

export function modelCapabilities(provider, modelId) {
  const m = findModel(provider, modelId);
  if (m) return m;
  // 自定义模型：给一份宽松的能力
  return { id: modelId, name: modelId, tiers: ['1K', '1.5K', '2K'], modes: ['t2i', 'i2i'], maxRefs: 10, custom: true };
}

export function providerName(id) {
  return PROVIDER_MAP[id]?.name || id;
}

export function modelName(provider, modelId) {
  const m = findModel(provider, modelId);
  if (m && m.id !== '__custom__') return m.name;
  return modelId;
}

export const STYLE_PRESETS = [
  { id: 'light-novel', name: '轻小说插画', emoji: '📖', color: '#f472b6', desc: '精致封面插画 · 细腻光影', fragment: '精致轻小说封面插画风格，唯美的人物设计，柔和的渐变光影，细腻的发丝与瞳色刻画，高完成度，构图考究' },
  { id: 'japanese-cel', name: '日系赛璐璐', emoji: '🎬', color: '#60a5fa', desc: '干净线稿 · 明快平涂', fragment: '日系动画赛璐璐风格，干净利落的线稿，明快的平涂色彩，清晰的二分阴影，高清动画质感' },
  { id: 'healing-sky', name: '治愈系青春', emoji: '🌤️', color: '#38bdf8', desc: '通透蓝天 · 绚烂晚霞', fragment: '治愈系青春动画电影风格，通透的蓝天与积云，绚丽的晚霞渐变，细腻的光斑与空气感，清新鲜活的色彩' },
  { id: 'impasto', name: '厚涂光影', emoji: '🎨', color: '#f59e0b', desc: '丰富笔触 · 电影级光影', fragment: '厚涂插画风格，丰富的笔触肌理，强烈的明暗对比，电影级光影氛围，色彩浓郁，画面有体积感' },
  { id: 'mono-manga', name: '黑白漫画', emoji: '🖋️', color: '#a3a3a3', desc: '钢笔线稿 · 网点质感', fragment: '黑白日式漫画风格，精细的钢笔线稿，网点纸质感，锐利的黑白对比，充满张力的构图' },
  { id: 'watercolor', name: '透明水彩', emoji: '💧', color: '#2dd4bf', desc: '水色晕染 · 纸纹质感', fragment: '透明水彩手绘风格，水色晕染与纸纹质感，柔和的色彩过渡，轻盈通透，留白自然' },
  { id: 'photo', name: '写实摄影', emoji: '📷', color: '#94a3b8', desc: '自然柔光 · 浅景深', fragment: '写实人像摄影，85mm 镜头，浅景深，自然柔光，细腻的皮肤与材质质感，高动态范围，真实光影' },
  { id: 'cinematic', name: '电影剧照', emoji: '🎞️', color: '#fb7185', desc: '宽银幕 · 戏剧布光', fragment: '电影剧照质感，宽银幕构图，戏剧性布光，冷暖对比色调，细腻的胶片颗粒，叙事感强烈' },
  { id: 'cyberpunk', name: '赛博朋克', emoji: '🌃', color: '#c084fc', desc: '霓虹雨夜 · 紫青撞色', fragment: '赛博朋克风格，霓虹灯光，雨夜街景，高饱和紫青撞色，未来科技氛围，湿润地面的光影倒影' },
  { id: 'chinese', name: '国风工笔', emoji: '🏮', color: '#ef4444', desc: '工笔重彩 · 东方意境', fragment: '中国风工笔重彩插画，细腻线描，典雅设色，古典东方意境，留白构图，韵味悠长' },
  { id: 'retro', name: '昭和复古', emoji: '📼', color: '#fbbf24', desc: '怀旧胶片 · 八十年代', fragment: '昭和复古动画风格，怀旧胶片色调，柔和颗粒感，八十年代日系美学，温暖怀旧氛围' },
  { id: 'storybook', name: '童话绘本', emoji: '🧸', color: '#fdba74', desc: '温暖手绘 · 梦幻稚拙', fragment: '童话绘本风格，稚拙可爱的造型，温暖的蜡笔与水粉质感，梦幻柔和的氛围，童趣盎然' },
  { id: 'oil', name: '古典油画', emoji: '🖼️', color: '#b45309', desc: '厚重笔触 · 典雅色调', fragment: '古典油画风格，厚重笔触与罩染技法，深沉典雅的色调，戏剧性的明暗对照，画布肌理细腻' },
  { id: 'render3d', name: '3D 渲染', emoji: '🧊', color: '#34d399', desc: '柔和全局光 · 细腻材质', fragment: '高品质 3D 渲染风格，柔和的全局光照，细腻的材质与次表面散射，毛发与织物细节丰富，电影级渲染' },
  { id: 'flat', name: '极简扁平', emoji: '🟦', color: '#818cf8', desc: '大胆色块 · 现代设计', fragment: '极简扁平插画，大胆的色块，简洁的几何构图，现代设计海报感，干净的负空间' },
  { id: 'pixel', name: '像素艺术', emoji: '👾', color: '#4ade80', desc: '16-bit · 复古游戏', fragment: '精细像素艺术，16-bit 复古游戏画面，清晰的像素颗粒，有限的调色板，层次分明的场景' },
];

export const STYLE_MAP = Object.fromEntries(STYLE_PRESETS.map((s) => [s.id, s]));

export const SAMPLE_PROMPTS = [
  '夕阳下的海边铁道，两位少女并肩走在回家的路上，暖橙色晚霞洒在发梢，微风扬起裙摆，清新治愈',
  '雨夜的霓虹街角，撑透明伞的白发少女回头微笑，湿润的地面倒映着紫红色灯光，电影感构图',
  '图书馆深处的窗边，黑发少女轻声为白发少女朗读，午后阳光穿过尘埃，安静而温柔，浅景深',
  '樱花纷飞的校园天台，放学后的两人背靠着背，蓝天白云，清新明亮的色彩，青春气息',
  '万圣节夜晚的古老街道，戴猫耳斗篷的少女与戴尖帽的魔女牵手同行，南瓜灯暖光点点，梦幻氛围',
];

export const MAX_STYLES = 3;
export const MAX_COUNT = 6;
