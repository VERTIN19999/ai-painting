// 图片工具：base64 / dataURL 解析、下载、MIME 嗅探、宽高探测

export function sniffMime(buf) {
  if (!buf || !buf.length) return 'application/octet-stream';
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (buf.length >= 4 && buf.subarray(0, 4).toString('latin1') === 'GIF8') return 'image/gif';
  const head = buf.subarray(0, 256).toString('utf8').trimStart();
  if (head.startsWith('<svg') || head.startsWith('<?xml') || head.startsWith('<svg ')) return 'image/svg+xml';
  return 'application/octet-stream';
}

export function extForMime(mime) {
  switch (mime) {
    case 'image/png': return 'png';
    case 'image/jpeg': return 'jpg';
    case 'image/webp': return 'webp';
    case 'image/gif': return 'gif';
    case 'image/svg+xml': return 'svg';
    default: return 'bin';
  }
}

export function parseDataURL(str) {
  const s = String(str || '');
  const m = /^data:([^;,]+)?(?:;charset=[^;,]+)?;base64,(.*)$/s.exec(s);
  if (m) {
    return { mime: m[1] || 'application/octet-stream', data: m[2], buffer: Buffer.from(m[2], 'base64') };
  }
  // 有些接口返回纯 base64（没有 data: 前缀）
  const clean = s.replace(/\s+/g, '');
  if (clean && /^[A-Za-z0-9+/]+=*$/.test(clean) && clean.length > 64) {
    const buffer = Buffer.from(clean, 'base64');
    return { mime: sniffMime(buffer), data: clean, buffer };
  }
  return null;
}

export function splitDataURL(dataURL) {
  const parsed = parseDataURL(dataURL);
  if (!parsed) {
    // 可能是 http URL —— 调用方应先用 imageFromUrlOrData
    throw new Error('图片不是有效的 Data URL');
  }
  return { mime: parsed.mime, data: parsed.data, buffer: parsed.buffer };
}

export async function downloadImage(url, timeoutMs = 120000) {
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    throw new Error(`下载生成图片失败：${err.cause?.message || err.message}`);
  }
  if (!res.ok) throw new Error(`下载生成图片失败（HTTP ${res.status}）`);
  const ab = await res.arrayBuffer();
  const buffer = Buffer.from(ab);
  if (!buffer.length) throw new Error('下载生成图片失败：内容为空');
  return { buffer, mime: sniffMime(buffer) };
}

/** 同时支持 dataURL、纯 base64、http(s) URL */
export async function imageFromUrlOrData(value) {
  const s = String(value || '');
  if (/^https?:\/\//i.test(s)) return downloadImage(s);
  const parsed = parseDataURL(s);
  if (parsed) return { buffer: parsed.buffer, mime: parsed.mime };
  throw new Error('无法解析返回的图片数据');
}

/** 读取图片宽高（PNG / JPEG / WebP / SVG），失败返回 null */
export function probeSize(buf, mime) {
  try {
    const m = mime || sniffMime(buf);
    if (m === 'image/png' && buf.length >= 24) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    if (m === 'image/jpeg') {
      let i = 2;
      while (i + 9 < buf.length) {
        if (buf[i] !== 0xff) { i++; continue; }
        const marker = buf[i + 1];
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
        const len = buf.readUInt16BE(i + 2);
        const isSOF = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
        if (isSOF) {
          return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
        }
        i += 2 + len;
      }
    }
    if (m === 'image/webp' && buf.length >= 30) {
      const chunk = buf.subarray(12, 16).toString('latin1');
      if (chunk === 'VP8X') {
        const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
        const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
        return { width: w, height: h };
      }
      if (chunk === 'VP8 ') {
        return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
      }
    }
    if (m === 'image/svg+xml') {
      const head = buf.toString('utf8', 0, Math.min(buf.length, 2000));
      const wm = /width="(\d+(?:\.\d+)?)"/.exec(head);
      const hm = /height="(\d+(?:\.\d+)?)"/.exec(head);
      if (wm && hm) return { width: Math.round(Number(wm[1])), height: Math.round(Number(hm[1])) };
    }
  } catch {
    // ignore
  }
  return null;
}
