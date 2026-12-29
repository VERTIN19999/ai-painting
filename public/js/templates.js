// 模板库页：内置风格预设 + 我的模板
import { STYLE_PRESETS, PROVIDER_MAP, modelName, RATIO_MAP } from './catalog.js';
import { icon, escapeHtml, formatTime } from './ui.js';

export function renderTemplatesView(root, state, ctx) {
  const templates = state.templates || [];
  root.innerHTML = `
    <div class="page-head">
      <div>
        <div class="page-kicker">TEMPLATES <span>/ 模板库</span></div>
        <h1 class="page-title">模板库<small>风格预设 × 我的配方</small></h1>
        <p class="page-desc">「风格预设」是一段可复用的画风描述词，点击即可套用到创作台；「我的模板」会完整保存提示词、负面词、比例、分辨率与所选风格，一键还原整套创作配方。</p>
      </div>
      <button type="button" class="btn-ghost" data-act="save-current">${icon('plus', 15)} 保存当前配方为模板</button>
    </div>

    <section class="tpl-section">
      <div class="tpl-section-head">
        <h2 class="tpl-section-title">${icon('palette', 17)} 风格预设 <small>${STYLE_PRESETS.length} 种画风 · 创作台最多同时叠加 3 种</small></h2>
      </div>
      <div class="style-grid">
        ${STYLE_PRESETS.map((s) => `
          <button type="button" class="style-card" data-style="${s.id}" style="--c:${s.color}" title="套用「${escapeHtml(s.name)}」">
            <span class="style-apply">套用 ↗</span>
            <span class="style-card-top">
              <span class="style-swatch"></span>
              <span>
                <span class="style-name" style="display:block">${escapeHtml(s.name)}</span>
                <span class="style-desc">${escapeHtml(s.desc)}</span>
              </span>
            </span>
            <span class="style-fragment">${escapeHtml(s.fragment)}</span>
          </button>`).join('')}
      </div>
    </section>

    <section class="tpl-section">
      <div class="tpl-section-head">
        <h2 class="tpl-section-title">${icon('layers', 17)} 我的模板 <small>${templates.length} 个</small></h2>
      </div>
      ${templates.length ? `
        <div class="saved-grid">
          ${templates.map((t) => {
            const model = t.model ? modelName(t.provider, t.model) : '';
            const styleNames = (t.styles || []).map((id) => STYLE_PRESETS.find((s) => s.id === id)?.name).filter(Boolean);
            return `<div class="tpl-card">
              <div class="tpl-card-head">
                <span class="tpl-card-name">${escapeHtml(t.name || '未命名模板')}</span>
                <span class="field-hint">${escapeHtml(formatTime(t.createdAt))}</span>
              </div>
              <div class="tpl-card-prompt">${escapeHtml(t.prompt || '')}</div>
              <div class="tpl-card-meta">
                <span class="meta-tag">${escapeHtml(PROVIDER_MAP[t.provider]?.name || t.provider || '—')}</span>
                ${model ? `<span class="meta-tag">${escapeHtml(model)}</span>` : ''}
                <span class="meta-tag">${escapeHtml(t.ratio || '1:1')}</span>
                <span class="meta-tag">${escapeHtml(t.tier || '2K')}</span>
                <span class="meta-tag">${Number(t.count) || 1} 张</span>
                ${styleNames.map((n) => `<span class="meta-tag">风格 · ${escapeHtml(n)}</span>`).join('')}
              </div>
              <div class="tpl-card-actions">
                <button type="button" class="btn-ghost sm" data-act="apply" data-id="${t.id}">${icon('sparkles', 14)} 套用到创作台</button>
                <button type="button" class="btn-ghost sm" data-act="remove" data-id="${t.id}">${icon('trash', 14)} 删除</button>
              </div>
            </div>`;
          }).join('')}
        </div>` : `
        <div class="empty-state">
          <span class="state-icon">${icon('layers', 26)}</span>
          <h4>还没有保存的模板</h4>
          <p>在创作台写好提示词、选好风格和参数后，点右上角「保存当前配方为模板」，就会出现在这里，方便下次一键还原。</p>
          <button type="button" class="btn-ghost" data-act="save-current">${icon('plus', 14)} 保存当前配方为模板</button>
        </div>`}
    </section>`;

  root.onclick = async (e) => {
    const style = e.target.closest('[data-style]');
    if (style) {
      ctx.applyStyle(style.dataset.style);
      return;
    }
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    if (act === 'go-studio') ctx.goStudio();
    else if (act === 'save-current') await ctx.saveCurrent();
    else if (act === 'apply') {
      const tpl = (state.templates || []).find((t) => t.id === btn.dataset.id);
      if (tpl) ctx.applyTemplate(tpl);
    } else if (act === 'remove') {
      await ctx.remove(btn.dataset.id);
    }
  };
}
