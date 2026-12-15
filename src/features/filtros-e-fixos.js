/*
 * Filtros, fixados e grupos: parte de src/features.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por compartilhado.
 */
(window.NexoPartes = window.NexoPartes || {})['features/filtros-e-fixos'] = function instalar(compartilhado) {
  const { FILTER_KEY, H, KINDS, PIN_KEY, cache, fin, health, icon, message, t } = compartilhado;
  /* ---------- Desenho ---------- */
  const pins = () => { try { const p = JSON.parse(localStorage.getItem(PIN_KEY) || '{}'); return p && typeof p === 'object' ? p : {}; } catch { return {}; } };
  const savePins = (value) => { try { localStorage.setItem(PIN_KEY, JSON.stringify(value)); } catch { /* só nesta sessão */ } };
  const filterOf = (view) => { try { return JSON.parse(localStorage.getItem(FILTER_KEY) || '{}')[view] || 'todos'; } catch { return 'todos'; } };
  // Grupos da tela de recursos: cada um mostra duas linhas de cartões e guarda (por tela) quais estão abertos.
  const GROUPS = [
    ['leitura', 'features.readings', 'features.readingsDescription'],
    ['ferramenta', 'features.tools', 'features.toolsDescription'],
    ['acao', 'features.actions', 'features.actionsDescription']
  ];
  const OPEN_KEY = 'nexo-feats-open';
  const expandedOf = (view) => { try { const v = JSON.parse(localStorage.getItem(OPEN_KEY) || '{}')[view]; return Array.isArray(v) ? v : []; } catch { return []; } };
  const saveExpanded = (view, value) => { try { const all = JSON.parse(localStorage.getItem(OPEN_KEY) || '{}'); all[view] = value; localStorage.setItem(OPEN_KEY, JSON.stringify(all)); } catch { /* só nesta sessão */ } };
  const sectionOf = (view) => document.querySelector(`[data-feats="${view}"]`);
  const saveFilter = (view, value) => { try { const all = JSON.parse(localStorage.getItem(FILTER_KEY) || '{}'); all[view] = value; localStorage.setItem(FILTER_KEY, JSON.stringify(all)); } catch { /* só nesta sessão */ } };
  const search = {};
  const lastHtml = new WeakMap();

  function sparkSvg(values) {
    const list = values.filter(fin);
    if (list.length < 2) return '';
    const lo = Math.min(...list); const hi = Math.max(...list); const span = hi - lo || 1;
    const pts = list.map((v, i) => [(i / (list.length - 1)) * 100, 24 - ((v - lo) / span) * 20 - 2]);
    const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
    return `<svg class="feat-spark" viewBox="0 0 100 26" preserveAspectRatio="none" aria-hidden="true"><path class="area" d="${line} L100 26 L0 26 Z"/><path d="${line}"/></svg>`;
  }

  /** HTML de um cartão de recurso: calcula o valor (um erro no cálculo vira cartão vazio, não quebra a tela). */
  function tileHtml(def, ctx, pinned) {
    let out;
    try { out = def.compute(ctx); } catch (error) { console.error(`[recurso ${def.view}/${def.id}]`, error); out = null; health.crashed.add(`${def.view}.${def.id}`); }
    const empty = !out || out.value === undefined || out.value === null || out.value === '';
    // Só conta como "sem dado" quando as fontes do cartão já responderam (carregando não é falta de dado).
    if (!empty || !(def.needs || []).some((name) => !cache[name] || cache[name].loading)) health.tiles[`${def.view}.${def.id}`] = empty ? 0 : 1;
    const value = empty ? (def.empty || t('features.noData')) : out.value;
    const isText = empty || out.text || (typeof value === 'string' && value.length > 9 && !out.unit);
    const tone = empty ? '' : out.tone || '';
    const actionLabel = def.action ? (typeof def.action.label === 'function' ? def.action.label(ctx, out) : def.action.label) : null;
    const actionHidden = def.action && def.action.when && !def.action.when(ctx, out);
    // Cada pedaço opcional do cartão é montado à parte; o cartão só junta.
    const toneAttr = tone ? ` data-tone="${tone}"` : '';
    const unit = !empty && out.unit ? `<small>${escapeHtml(out.unit)}</small>` : '';
    const spark = !empty && out.spark ? sparkSvg(out.spark) : '';
    const bar = !empty && fin(out.bar) ? `<div class="feat-bar"><i data-css="width:${(H.clamp(out.bar, 0, 1) * 100).toFixed(1)}%"></i></div>` : '';
    const listItem = ([k, v]) => `<span><em>${escapeHtml(String(k))}</em><b>${escapeHtml(String(v))}</b></span>`;
    const list = !empty && out.list?.length ? `<div class="feat-list">${out.list.slice(0, 4).map(listItem).join('')}</div>` : '';
    const action = def.action && !actionHidden ? `<button class="feat-action" type="button" data-act="${def.id}">${escapeHtml(actionLabel)}</button>` : '';
    const detail = escapeHtml(empty ? (def.emptyDetail || def.hint || '') : (out.detail || def.hint || ''));
    return `<article class="feat${pinned ? ' pinned' : ''}" data-id="${def.id}" data-kind="${def.kind}"${toneAttr}${empty ? ' data-state="empty"' : ''}>
      <div class="feat-top"><span class="feat-icon">${icon(def.icon)}</span><span class="feat-title">${escapeHtml(def.title)}</span><button class="feat-pin" type="button" data-pin="${def.id}" aria-pressed="${pinned}" title="${escapeHtml(t(pinned ? 'features.unpin' : 'features.pin'))}" aria-label="${escapeHtml(message(pinned ? 'features.unpinAria' : 'features.pinAria', { title: def.title }))}">★</button></div>
      <div class="feat-value${isText ? ' text' : ''}">${escapeHtml(String(value))}${unit}</div>
      <div class="feat-body">${spark}${bar}<div class="feat-detail">${detail}</div>${list}</div>
      <div class="feat-foot"><span class="feat-kind">${escapeHtml(t(KINDS[def.kind], ''))}</span>${action}</div>
    </article>`;
  }

  /**
   * Atualiza só os cartões que mudaram, sem recriar a grade (mantém foco e rolagem). O trabalho vai em pedaços,
   * nos intervalos entre os quadros (requestIdleCallback): mesmo com 7 dias de histórico, nada trava a tela.
   * Com `sync`, faz tudo de uma vez (usado nos testes e depois de um clique).
   */
  compartilhado.pass = 0;

  /* ---------- Ritmo: só a tela aberta, no máximo a cada 3 s, nada com o app sem foco ---------- */
  compartilhado.timer = null;
  compartilhado.lastAt = 0;
  Object.assign(compartilhado, {
    GROUPS, expandedOf, filterOf, lastHtml, pins, saveExpanded, saveFilter, savePins, search, sectionOf, tileHtml
  });
};
