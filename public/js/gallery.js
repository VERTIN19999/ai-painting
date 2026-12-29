// 画廊页 + 大图详情 Lightbox
import { PROVIDERS, PROVIDER_MAP, providerName, modelName } from './catalog.js';
import { icon, escapeHtml, formatTime, timeAgo, formatDuration, downloadUrl, toast, openOverlay, copyText } from './ui.js';

const view = { q: '', filter: 'all', sort: 'new', limit: 60 };

function fileName(item) {
  const ext = (item.file || 'image.png').split('.').pop() || 'png';
  return `画境_${item.id}.${ext}`;
}

function matches(items) {
  const q = view.q.trim().toLowerCase();
  let list = items.slice();
  if (view.filter === 'fav') list = list.filter((i) => i.favorite);
  else if (view.filter.startsWith('p:')) list = list.filter((i) => i.provider === view.filter.slice(2));
  if (q) {
    list = list.filter((i) =>
      `${i.prompt || ''} ${i.fullPrompt || ''} ${i.model || ''} ${providerName(i.provider)}`.toLowerCase().includes(q),
    );
  }
  list.sort((a, b) => {
    const d = Date.parse(a.createdAt || 0) - Date.parse(b.createdAt || 0);
    return view.sort === 'old' ? d : -d;
  });
  return list;
}

function cardHtml(item) {
  const sub = `${providerName(item.provider)} · ${modelName(item.provider, item.model)}${item.width ? ` · ${item.width}×${item.height}` : ''}`;
  return `<article class="gcard" data-id="${item.id}">
    <img src="${item.url}" alt="${escapeHtml((item.prompt || '').slice(0, 60))}" loading="lazy" />
    ${item.demo ? '<span class="gcard-tag">演示占位图</span>' : ''}
    <button class="gcard-fav ${item.favorite ? 'on' : ''}" data-act="fav" data-id="${item.id}" title="收藏">${icon('star', 15)}</button>
    <div class="gcard-actions">
      <button data-act="use-ref" data-id="${item.id}" title="以图生图">${icon('image', 15)}</button>
      <button data-act="inpaint" data-id="${item.id}" title="局部重绘">${icon('brush', 15)}</button>
      <button data-act="download" data-id="${item.id}" title="下载">${icon('download', 15)}</button>
      <button data-act="delete" data-id="${item.id}" title="删除">${icon('trash', 15)}</button>
    </div>
    <div class="gcard-info">
      <div class="gcard-prompt">${escapeHtml(item.prompt || '（无提示词）')}</div>
      <div class="gcard-sub">${escapeHtml(sub)} · ${timeAgo(item.createdAt)}</div>
    </div>
  </article>`;
}

export function renderGalleryView(root, state, ctx) {
  const items = state.gallery || [];
  const favCount = items.filter((i) => i.favorite).length;
  const providersPresent = PROVIDERS.filter((p) => items.some((i) => i.provider === p.id));
  const filterChips = [
    { id: 'all', label: '全部' },
    { id: 'fav', label: '★ 收藏' },
    ...providersPresent.map((p) => ({ id: `p:${p.id}`, label: p.name })),
  ];

  root.innerHTML = `
    <div class="page-head">
      <div>
        <div class="page-kicker">GALLERY <span>/ 作品集</span></div>
        <h1 class="page-title">画廊<small id="galCount"></small></h1>
        <p class="page-desc">每一张作品都自动保存在本机 <code>data/images</code> 目录。点击图片查看详情，可下载、以图生图、局部重绘、反推提示词或复用参数。</p>
      </div>
      <button type="button" class="btn-ghost" data-act="go-studio">＋ 去创作</button>
    </div>
    <div class="toolbar">
      <div class="search-box">${icon('zoom', 15)}<input class="input" id="galSearch" placeholder="搜索提示词 / 模型…" value="${escapeHtml(view.q)}" /></div>
      <div class="filter-chips">
        ${filterChips.map((c) => `<button type="button" class="filter-chip ${view.filter === c.id ? 'active' : ''}" data-filter="${c.id}">${escapeHtml(c.label)}</button>`).join('')}
      </div>
      <span class="spacer"></span>
      <div class="select-wrap">
        <select class="select" id="galSort">
          <option value="new" ${view.sort === 'new' ? 'selected' : ''}>最新优先</option>
          <option value="old" ${view.sort === 'old' ? 'selected' : ''}>最早优先</option>
        </select>
      </div>
    </div>
    <div id="galGrid"></div>`;

  const grid = root.querySelector('#galGrid');
  const countEl = root.querySelector('#galCount');

  function renderGrid() {
    const list = matches(state.gallery || []);
    countEl.textContent = `共 ${items.length} 张 · 收藏 ${favCount} 张 · 当前筛选 ${list.length} 张`;
    if (!state.gallery.length) {
      grid.innerHTML = `<div class="empty-state">
        <span class="state-icon">${icon('image', 26)}</span>
        <h4>画廊还是空的</h4>
        <p>去创作台生成第一张作品吧。所有生成的图片都会自动收进这里，即使 API 返回的链接过期，本机也已保存好原图。</p>
        <button type="button" class="btn-ghost" data-act="go-studio">开始第一张创作</button>
      </div>`;
      return;
    }
    if (!list.length) {
      grid.innerHTML = `<div class="empty-state">
        <span class="state-icon">${icon('zoom', 24)}</span>
        <h4>没有符合条件的作品</h4>
        <p>试试更换筛选条件或清空搜索关键词。</p>
      </div>`;
      return;
    }
    const shown = list.slice(0, view.limit);
    grid.innerHTML = `<div class="gallery-grid">${shown.map(cardHtml).join('')}</div>
      ${list.length > shown.length ? `<div class="load-more"><button type="button" class="btn-ghost" data-act="more">加载更多（还有 ${list.length - shown.length} 张）</button></div>` : ''}`;
  }

  root.onclick = async (e) => {
    const chip = e.target.closest('[data-filter]');
    if (chip) {
      view.filter = chip.dataset.filter;
      view.limit = 60;
      root.querySelectorAll('.filter-chip').forEach((c) => c.classList.toggle('active', c.dataset.filter === view.filter));
      renderGrid();
      return;
    }
    const actEl = e.target.closest('[data-act]');
    if (actEl) {
      const act = actEl.dataset.act;
      if (act === 'go-studio') { ctx.goStudio(); return; }
      if (act === 'more') { view.limit += 60; renderGrid(); return; }
      const id = actEl.dataset.id;
      const item = (state.gallery || []).find((i) => i.id === id);
      if (!item) return;
      if (act === 'fav') {
        await ctx.toggleFavorite(item);
        renderGrid();
      } else if (act === 'download') {
        downloadUrl(item.url, fileName(item));
        toast('已开始下载', 'success', 1800);
      } else if (act === 'use-ref') {
        await ctx.useAsRef(item);
      } else if (act === 'inpaint') {
        await ctx.inpaint(item);
      } else if (act === 'delete') {
        await ctx.delete(item);
      }
      return;
    }
    const card = e.target.closest('.gcard');
    if (card) {
      const item = (state.gallery || []).find((i) => i.id === card.dataset.id);
      if (item) openLightbox(item, ctx);
    }
  };

  const searchInput = root.querySelector('#galSearch');
  searchInput.addEventListener('input', () => {
    view.q = searchInput.value;
    view.limit = 60;
    renderGrid();
  });
  root.querySelector('#galSort').addEventListener('change', (e) => {
    view.sort = e.target.value;
    renderGrid();
  });

  renderGrid();
}

export function openLightbox(item, ctx) {
  const { panel, close } = openOverlay({ className: 'lightbox-overlay' });
  panel.classList.add('lightbox-panel');
  panel.innerHTML = `
    <div class="lb-img">
      <img id="lbImage" src="" alt="" />
      <button type="button" class="lb-nav prev" id="lbPrev" title="上一张">${icon('arrowLeft')}</button>
      <button type="button" class="lb-nav next" id="lbNext" title="下一张">${icon('arrowRight')}</button>
      <button type="button" class="modal-close" id="lbClose" style="position:absolute;top:12px;right:12px;background:rgba(14,14,14,.8);border:1px solid #2a2a2a;z-index:3" title="关闭">${icon('close')}</button>
    </div>
    <div class="lb-side" id="lbSide"></div>`;

  const img = panel.querySelector('#lbImage');
  const side = panel.querySelector('#lbSide');
  const prev = panel.querySelector('#lbPrev');
  const next = panel.querySelector('#lbNext');
  panel.querySelector('#lbClose').onclick = close;

  let current = { ...item };
  const getItems = () => (typeof ctx.items === 'function' ? ctx.items() : []);
  let list = getItems();

  function renderCurrent() {
    const it = current;
    img.src = it.url;
    img.alt = it.prompt || '';
    const idx = list.findIndex((i) => i.id === it.id);
    prev.style.display = idx > 0 ? '' : 'none';
    next.style.display = idx >= 0 && idx < list.length - 1 ? '' : 'none';

    const meta = [
      ['平台', providerName(it.provider)],
      ['模型', modelName(it.provider, it.model) === it.model ? it.model : `${modelName(it.provider, it.model)}（${it.model}）`],
      ['比例 / 档位', `${it.ratio || '—'}${it.tier ? ' · ' + it.tier : ''}`],
      ['尺寸', it.width ? `${it.width} × ${it.height}` : '—'],
      ['耗时', formatDuration(it.durationMs) || '—'],
      ['创建时间', formatTime(it.createdAt)],
    ];
    if (it.seed !== null && it.seed !== undefined) meta.push(['随机种子', String(it.seed)]);

    side.innerHTML = `
      <div>
        <div class="lb-section-label"><span>提示词</span><button type="button" class="link-btn" data-act="copy-prompt">${icon('copy', 12)} 复制</button></div>
        <div class="lb-prompt-box">${escapeHtml(it.fullPrompt || it.prompt || '（无）')}</div>
        ${it.styles?.length ? `<div class="tpl-card-meta" style="margin-top:8px">${it.styles.map((s) => `<span class="meta-tag">风格 · ${escapeHtml(s.name)}</span>`).join('')}</div>` : ''}
      </div>
      ${it.revisedPrompt && it.revisedPrompt.trim() && it.revisedPrompt.trim() !== String(it.fullPrompt || it.prompt || '').trim() ? `<div><div class="lb-section-label"><span>模型改写后的提示词</span><span>REVISED BY MODEL</span></div><div class="lb-prompt-box dim">${escapeHtml(it.revisedPrompt)}</div></div>` : ''}
      ${it.negativePrompt ? `<div><div class="lb-section-label"><span>负面提示词</span><span>${it.negativeMode === 'native' ? 'NATIVE 参数' : it.negativeMode === 'compat' ? '已附到提示词末尾' : it.negativeMode === 'ignored' ? '未生效' : ''}</span></div><div class="lb-prompt-box" style="max-height:90px">${escapeHtml(it.negativePrompt)}</div></div>` : ''}
      <dl class="meta-grid">${meta.map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd>`).join('')}</dl>
      <div class="lb-actions">
        <button type="button" class="btn-ghost" data-act="download">${icon('download', 15)} 下载</button>
        <button type="button" class="btn-ghost" data-act="fav">${icon('star', 15)} <span>${it.favorite ? '取消收藏' : '收藏'}</span></button>
        <button type="button" class="btn-ghost" data-act="use-ref">${icon('image', 15)} 以图生图</button>
        <button type="button" class="btn-ghost" data-act="inpaint">${icon('brush', 15)} 局部重绘</button>
        <button type="button" class="btn-ghost" data-act="describe">${icon('sparkles', 15)} 反推提示词</button>
        <button type="button" class="btn-ghost" data-act="reuse">${icon('refresh', 15)} 复用参数</button>
        <button type="button" class="btn-danger full" data-act="delete">${icon('trash', 15)} 删除作品</button>
      </div>`;
  }

  side.onclick = async (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    if (act === 'copy-prompt') {
      const ok = await copyText(current.fullPrompt || current.prompt || '');
      toast(ok ? '已复制提示词' : '复制失败', ok ? 'success' : 'error', 1800);
    } else if (act === 'download') {
      downloadUrl(current.url, fileName(current));
      toast('已开始下载', 'success', 1800);
    } else if (act === 'fav') {
      const updated = await ctx.toggleFavorite(current);
      if (updated) {
        current = { ...current, ...updated };
        renderCurrent();
      }
    } else if (act === 'use-ref') {
      close();
      await ctx.useAsRef(current);
    } else if (act === 'inpaint') {
      close();
      await ctx.inpaint(current);
    } else if (act === 'describe') {
      btn.disabled = true;
      btn.innerHTML = `<span class="spinner mini-spinner"></span> 正在反推…`;
      const text = await ctx.describe(current);
      if (text !== null && text !== undefined) close();
      else {
        btn.disabled = false;
        btn.innerHTML = `${icon('sparkles', 15)} 反推提示词`;
      }
    } else if (act === 'reuse') {
      close();
      ctx.reuse(current);
    } else if (act === 'delete') {
      const ok = await ctx.delete(current);
      if (!ok) return;
      const fresh = getItems();
      list = fresh;
      if (!fresh.length) {
        close();
        return;
      }
      const idx = Math.min(Math.max(0, list.findIndex((i) => i.id === current.id)), list.length - 1);
      current = { ...fresh[idx] };
      renderCurrent();
    }
  };

  prev.onclick = () => {
    list = getItems();
    const idx = list.findIndex((i) => i.id === current.id);
    if (idx > 0) {
      current = { ...list[idx - 1] };
      renderCurrent();
    }
  };
  next.onclick = () => {
    list = getItems();
    const idx = list.findIndex((i) => i.id === current.id);
    if (idx >= 0 && idx < list.length - 1) {
      current = { ...list[idx + 1] };
      renderCurrent();
    }
  };

  // 键盘左右切换
  const onKey = (e) => {
    if (document.getElementById('modalRoot')?.lastElementChild !== panel.parentElement) return;
    if (e.key === 'ArrowLeft') prev.click();
    if (e.key === 'ArrowRight') next.click();
  };
  document.addEventListener('keydown', onKey);
  // openOverlay 的 close 无法拦截，监听 overlay 移除后清理键盘监听
  const timer = setInterval(() => {
    if (!document.body.contains(panel)) {
      clearInterval(timer);
      document.removeEventListener('keydown', onKey);
    }
  }, 400);

  renderCurrent();
}
