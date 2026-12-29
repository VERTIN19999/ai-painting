// 与本地后端通信的 API 封装

export class ApiError extends Error {
  constructor(message, info = {}) {
    super(message);
    this.name = 'ApiError';
    this.info = info;
  }
}

async function request(path, { method = 'GET', body, signal } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw new ApiError('已取消', { aborted: true });
    throw new ApiError('无法连接本地服务，请确认「启动.bat」窗口仍在运行');
  }
  let json = null;
  const text = await res.text();
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok || !json || json.ok === false) {
    const info = json?.error || {};
    throw new ApiError(info.message || `请求失败（HTTP ${res.status}）`, { ...info, status: res.status });
  }
  return json;
}

export const api = {
  getConfig: () => request('/api/config'),
  saveConfig: (patch) => request('/api/config', { method: 'PUT', body: patch }),

  generate: (payload, signal) => request('/api/generate', { method: 'POST', body: payload, signal }),
  describe: (payload) => request('/api/describe', { method: 'POST', body: payload }),

  gallery: () => request('/api/gallery'),
  setFavorite: (id, favorite) => request(`/api/gallery/${encodeURIComponent(id)}`, { method: 'PATCH', body: { favorite } }),
  deleteImage: (id) => request(`/api/gallery/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  templates: () => request('/api/templates'),
  saveTemplate: (payload) => request('/api/templates', { method: 'POST', body: payload }),
  deleteTemplate: (id) => request(`/api/templates/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  shutdown: () => request('/api/shutdown', { method: 'POST', body: {} }),

  balances: () => request('/api/balances'),
  refreshBalances: (ids) => request('/api/balances/refresh', { method: 'POST', body: ids ? { ids } : {} }),
  usage: () => request('/api/usage'),
};
