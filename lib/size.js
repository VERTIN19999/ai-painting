// 尺寸计算：把「比例 + 分辨率档位」换算成各平台需要的实际像素尺寸
import { RATIO_MAP, TIER_AREA } from '../public/js/catalog.js';

function snap(v, step) {
  return Math.max(step * 2, Math.floor(v / step) * step);
}

/**
 * 在给定面积约束内，按比例求一个合法的宽高（向下对齐到 step 的倍数）。
 */
export function fitArea(ratioId, area, { minArea = 0, maxArea = Infinity, step = 16 } = {}) {
  const r = RATIO_MAP[ratioId] || RATIO_MAP['1:1'];
  const ratio = r.w / r.h;
  const target = Math.min(Math.max(area, minArea), maxArea);
  let w = snap(Math.sqrt(target * ratio), step);
  let h = snap(Math.sqrt(target / ratio), step);
  let guard = 0;
  while (w * h > maxArea && guard++ < 8) {
    const s = Math.sqrt((maxArea * 0.99) / (w * h));
    w = snap(w * s, step);
    h = snap(h * s, step);
  }
  guard = 0;
  while (w * h < minArea && guard++ < 8) {
    const s = Math.sqrt((minArea * 1.01) / (w * h));
    w = snap(w * s, step);
    h = snap(h * s, step);
  }
  // 极端长宽比下，若单边超出最大面积限制，再收一次
  return { width: w, height: h };
}

export function resolveArkSize(model, ratioId, tier) {
  const m = String(model || '');
  let opt;
  let area = TIER_AREA[tier] || TIER_AREA['2K'];
  if (/seedream-5-5/i.test(m)) {
    opt = { minArea: 921600, maxArea: 8294400 };
  } else if (/seedream-5-0/i.test(m)) {
    opt = { minArea: 921600, maxArea: 4624220 };
  } else if (/seedream-4/i.test(m)) {
    opt = { minArea: 921600, maxArea: 16777216 };
  } else if (/seedream-3/i.test(m)) {
    opt = { minArea: 1024 * 1024, maxArea: 4096 * 4096 };
    if (tier === '4K' || tier === '1.5K') area = tier === '4K' ? TIER_AREA['2K'] : TIER_AREA['1K'];
  } else {
    // 未知 / 自定义模型：按 Seedream 通用范围
    opt = { minArea: 921600, maxArea: 8294400 };
    if (area > TIER_AREA['2K']) area = TIER_AREA['2K'];
  }
  const { width, height } = fitArea(ratioId, area, opt);
  return `${width}x${height}`;
}

export function resolveQwenSize(ratioId, tier) {
  let area = TIER_AREA[tier] || TIER_AREA['2K'];
  area = Math.min(area, TIER_AREA['2K']);
  const { width, height } = fitArea(ratioId, area, { minArea: 512 * 512, maxArea: 2048 * 2048, step: 16 });
  return `${width}*${height}`;
}

export function resolveWan27Size(model, ratioId, tier, hasImages) {
  const isPro = /pro/i.test(String(model));
  let area = TIER_AREA[tier] || TIER_AREA['2K'];
  const maxArea = hasImages || !isPro ? TIER_AREA['2K'] : TIER_AREA['4K'];
  area = Math.min(area, maxArea);
  const { width, height } = fitArea(ratioId, area, { minArea: 768 * 768, maxArea, step: 16 });
  return `${width}*${height}`;
}

export function resolveWan26Size(ratioId) {
  const { width, height } = fitArea(ratioId, 1690000, { minArea: 1280 * 1280, maxArea: 1440 * 1440, step: 16 });
  return `${width}*${height}`;
}

export function resolveDashscopeSize(model, ratioId, tier, hasImages) {
  const m = String(model || '');
  if (/^wan2\.7/i.test(m)) return resolveWan27Size(m, ratioId, tier, hasImages);
  if (/^wan2\.6-t2i/i.test(m)) return resolveWan26Size(ratioId);
  if (/^wan/i.test(m)) return resolveWan27Size(m, ratioId, tier, hasImages);
  return resolveQwenSize(ratioId, tier);
}

export function resolveGenericSize(ratioId, tier, { maxArea = TIER_AREA['2K'], minArea = 512 * 512 } = {}) {
  const area = Math.min(TIER_AREA[tier] || TIER_AREA['2K'], maxArea);
  const { width, height } = fitArea(ratioId, area, { minArea, maxArea, step: 16 });
  return { width, height };
}
