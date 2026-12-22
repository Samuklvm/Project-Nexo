/*
 * Cortex · sala Investigações: o aviso de volta do laboratório, "Até onde o Cortex pode ir" (pactos e teto de
 * risco), o diário em abas com a página aberta, o diário de causas (criaturas), os instrumentos que faltaram, os
 * avisos guardados no "Sem interrupções", o ponto na barra e o pedido de ferramenta.
 * Parte de src/views/cortex/ (base.js abre o estado compartilhado cx).
 */
(function () {
  const cx = window.__nexoCortexView;
  if (!cx) return;
  const {
    $id, DETAIL_MAX, HSTATE, KNOBS, Page, Portao, RESUMO_VISTO, SEEN, VERB, askText, beastArt, bridge, cap,
    chipKey, chipText, detailOf, experimentResult, experimentRows, has, hypLabel, label, lower,
    medal, percent, question, readKept, renderBanner, renderStats, snippet, stamp, stepMark
  } = cx;
  const tr = (key, pt) => { try { const v = window.NexoI18n?.t?.(key, pt); return typeof v === 'string' && v && v !== key ? v : pt; } catch { return pt; } };
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  const RESTORE_KEY = 'nexo-cortex-volta-falhou';
  function readRestoreWarn() {
    try { const w = JSON.parse(localStorage.getItem(RESTORE_KEY) || 'null'); return w && typeof w.text === 'string' ? w : null; } catch { return null; }
  }
  function clearRestoreWarn() { try { localStorage.removeItem(RESTORE_KEY); } catch { /* só nesta sessão */ } if (Nexo.state.view === 'cortex') renderBanner(); }
  async function recoverNow() {
    try {
      const result = await bridge.recoverLab();
      const status = has('getLabStatus') ? await bridge.getLabStatus().catch(() => null) : null;
      if (result?.recovered || (status && !status.pending)) { clearRestoreWarn(); showToast('Pronto: tudo voltou ao original.'); Nexo.loadPower?.(); }
      else showToast(t('cortex.inv.aindaNaoConseguiVoltar'));
    } catch (error) { showToast(error.message || t('cortex.inv.naoConseguiRecuperarAgora')); }
  }
  function noteCortexLab(lab) {
    // O modo extremo manteve a combinação confirmada: entra no Diário como troca de plano, com volta em um clique.
    if (lab?.adotado && Nexo.journal) {
      const names = (Array.isArray(lab.knobs) ? lab.knobs : []).map((key) => KNOBS.get(String(key).split('=')[0])?.label).filter(Boolean);
      const delta = Number.isFinite(lab.compositeDelta) ? ` (${lab.compositeDelta > 0 ? '+' : ''}${lab.compositeDelta.toFixed(1).replace('.', ',')}%)` : '';
      if (lab.adotado.guid) Nexo.journal.record({ actionId: 'power-plan-switch', title: t('cortex.inv.planoAjustadoPeloCortex'), risk: 'moderado', reversible: true, riskSession: true,
        authorization: t('cortex.inv.modoExtremoCortexTestando'), before: lab.adotado.before, after: { guid: lab.adotado.guid, name: lab.adotado.name },
        detail: t('cortex.inv.ganhouPlano', { delta, nomes: names.length ? `: ${names.join(', ')}` : '' }) });
      // Laboratório profundo: cada ajuste do registro mantido entra como no Raio-X, com o valor de antes para reverter.
      for (const kept of Array.isArray(lab.adotado.registry) ? lab.adotado.registry.slice(0, 16) : []) {
        if (!kept?.before?.id || !Array.isArray(kept.before.values) || !kept.after) continue;
        Nexo.journal.record({ actionId: 'registry-tweak', title: String(kept.label || kept.id), risk: kept.risk || 'baixo', reversible: true, riskSession: true,
          authorization: t('cortex.inv.modoExtremoCortexLaboratorio'), before: kept.before, after: kept.after,
          detail: t('cortex.inv.ganhouTroca', { antes: kept.before.label || '?', depois: kept.after.label || '?', delta }) });
      }
      Nexo.emit?.('journal');
      showToast(t('cortex.inv.manteve', { delta }));
      return;
    }
    // Ajuste do registro (laboratório profundo): o nome e o risco vêm no próprio evento, o catálogo da tela é o do plano.
    const knobInfo = KNOBS.get(String(lab?.knob || '')) || (lab?.label ? { label: String(lab.label), risk: lab.risk || 'baixo' } : undefined);
    const { entry, warn } = Page.labEntry(lab, { knob: knobInfo, permission: cx.settings?.permission });
    if (entry && Nexo.journal) { Nexo.journal.record(entry); Nexo.emit?.('journal'); }
    if (!warn) return;
    try { localStorage.setItem(RESTORE_KEY, JSON.stringify({ text: warn, at: Date.now() })); } catch { /* o aviso fica só nesta sessão */ }
    showToast(warn, has('recoverLab') ? { label: t('cortex.inv.recuperarAgora'), run: recoverNow } : null);
    if (Nexo.state.view === 'cortex') renderBanner();
  }
  $id('cx-banner').addEventListener('click', (event) => { if (event.target.closest('[data-cx-recover]')) void recoverNow(); });
  // O lab recuperou sozinho ao abrir: o aviso sai. Ao abrir o app, aviso velho sem nada pendente também sai.
  if (has('onLabRecovered')) bridge.onLabRecovered(() => clearRestoreWarn());
  if (readRestoreWarn() && has('getLabStatus')) Promise.resolve(bridge.getLabStatus()).then((status) => { if (status && !status.pending) clearRestoreWarn(); }).catch(() => {});

  /* ---------- Permissão ---------- */
  // Função: o texto acompanha a troca de idioma com o app aberto.
  const pacts = () => [
    { id: 'observar', icon: 'i-eye', title: t('cortex.pact.observar.title'), text: t('cortex.pact.observar.text') },
    { id: 'pedir', icon: 'i-shield', title: t('cortex.pact.pedir.title'), text: t('cortex.pact.pedir.text') },
    { id: 'sozinho', icon: 'i-flask', title: t('cortex.pact.sozinho.title'), text: t('cortex.pact.sozinho.text') }
  ];
  const RISK_LABEL = { get baixo() { return t('cortex.inv.soBaixo'); }, get moderado() { return t('cortex.inv.ateModerado'); }, get alto() { return t('cortex.inv.ateAlto'); } };
  /** Roving tabindex de um grupo de escolha: só a opção marcada (ou a primeira) entra na ordem do Tab. */
  function roving(host, selector) {
    const all = host ? [...host.querySelectorAll(selector)] : [];
    const on = all.find((b) => b.getAttribute('aria-checked') === 'true') || all[0];
    for (const b of all) b.tabIndex = b === on ? 0 : -1;
  }
  function renderPacts() {
    const host = $id('cx-pacts');
    const s = cx.settings || { permission: 'observar', maxRisk: 'baixo', recommended: 'observar' };
    const off = !cx.settings || cx.stats?.ativo === false;
    host.innerHTML = pacts().map((pact) => {
      const on = s.permission === pact.id;
      const tag = on && s.chosen ? t('cortex.pact.yours') : pact.id !== s.recommended ? '' : s.recommended === 'sozinho' ? t('cortex.pact.recommended') : t('cortex.pact.default');
      return `<button type="button" class="cx-pact" role="radio" data-pact="${pact.id}" aria-checked="${on}"${off ? ' disabled' : ''}>
        <i aria-hidden="true"></i><span><strong>${escapeHtml(pact.title)}${tag ? ` <em class="pill">${tag}</em>` : ''}</strong><span class="cx-pact-text">${escapeHtml(pact.text)}</span></span></button>`;
    }).join('');
    roving(host, '.cx-pact');
    let extra = host.parentElement.querySelector('.cx-pact-extra');
    if (s.permission === 'observar' || off) { extra?.remove(); return; }
    // O teto de risco agora é a chave do modo extremo, na câmara do Laboratório.
    if (!extra) { extra = document.createElement('div'); extra.className = 'cx-pact-extra'; host.after(extra); }
    const ext = s.extremo || { on: false };
    const inUse = s.emUso ? '<p class="cx-note">' + t('cortex.inv.testandoMesmoVoceUsando') + '</p><button type="button" class="btn sm" data-emuso-off>' + t('cortex.inv.voltarEsperarPcParado') + '</button>' : '';
    // A pessoa recusou a janela do Windows, ou o modo já vinha ligado (IA conectada): o convite fica aqui até ela liberar.
    const solo = s.permission === 'sozinho' && cx.solo?.servico && !cx.solo.liberado
      ? `<p class="cx-note">${escapeHtml(t('cortex.solo.missing'))}</p><button type="button" class="btn sm primary" data-solo-allow>${escapeHtml(t('cortex.solo.allow'))}</button>`
      : s.permission === 'sozinho' && cx.solo?.liberado ? `<p>${escapeHtml(t('cortex.solo.active'))}</p>` : '';
    extra.innerHTML = `${inUse}${solo}<p>${ext.on ? t('cortex.inv.extremoLigado', { como: ext.modo === 'sozinho' ? t('cortex.inv.testaArriscadoSozinhoPc') : t('cortex.inv.arriscadoEsperaTestarAgora') }) : t('cortex.inv.ajustesRiscoModeradoAlto')}</p><button type="button" class="btn sm" data-goto-sala="laboratorio">${ext.on ? t('cortex.inv.verExtremo') : t('cortex.inv.ligarLab')}</button>${cx.pactNote ? `<p class="cx-note">${escapeHtml(cx.pactNote)}</p>` : ''}`;
  }

  $id('cx-pacts')?.parentElement?.addEventListener('click', (event) => {
    if (event.target.closest('[data-emuso-off]')) void choose({ emUso: false }, t('cortex.inv.cortexVoltaTestarSo'));
    const allow = event.target.closest('[data-solo-allow]');
    if (allow) { allow.disabled = true; void allowSolo(); }
  });
  async function allowSolo() {
    try {
      cx.solo = await bridge.cortexSoloAllow();
      showToast(cx.solo.liberado ? t('cortex.solo.granted') : t('cortex.solo.refused'));
    } catch (error) { showToast(error.message || t('cortex.solo.refused')); }
    renderPacts();
  }
  async function choose(patch, success) {
    if (!has('cortexSetSettings')) return;
    try {
      const result = await bridge.cortexSetSettings(patch);
      if (result?.ok) { cx.settings = result.settings || cx.settings; cx.pendingRisk = null; cx.pactNote = ''; if (success) showToast(success); if (has('cortexSoloState')) cx.solo = await bridge.cortexSoloState(); }
      else { cx.pactNote = result?.reason || t('cortex.inv.naoConseguiGuardarEscolha'); if (result?.settings) cx.settings = result.settings; }
    } catch (error) { cx.pactNote = error.message || t('cortex.inv.naoConseguiGuardarEscolha'); }
    renderPacts();
    renderStats();
  }
  const pactDone = () => ({ observar: t('cortex.pact.observar.done'), pedir: t('cortex.pact.pedir.done'), sozinho: t('cortex.pact.sozinho.done') });
  function pickPact(id) {
    const s = cx.settings || {};
    if (id === s.permission && id !== 'pedir') return;
    cx.pendingRisk = null; cx.pactNote = '';
    if (id === 'pedir') {
      if (s.permission === 'pedir') return;
      void choose({ permission: 'pedir', maxRisk: 'baixo' }, pactDone().pedir);
      return;
    }
    void choose({ permission: id }, pactDone()[id]);
  }
  function pickRisk(risk) {
    const s = cx.settings || {};
    cx.pactNote = '';
    if (!s.semFrase && Page.needsPhrase(s, { permission: 'pedir', maxRisk: risk })) { cx.pendingRisk = risk; renderPacts(); return; }
    cx.pendingRisk = null;
    void choose({ permission: 'pedir', maxRisk: risk }, t('cortex.inv.teto', { nivel: lower(RISK_LABEL[risk]) }));
  }

  /* ---------- Diário de investigações ---------- */
  const TABS = { abertas: () => t('cortex.inv.abertas'), aguardando: () => t('cortex.inv.aguardandoVoce'), concluidas: () => t('cortex.inv.concluidas'), 'nao-resolvidas': () => t('cortex.inv.naoResolvidas') };
  function renderTabs() {
    const counts = Object.fromEntries(Object.keys(TABS).map((id) => [id, 0]));
    for (const item of cx.items) counts[Page.group(item)] += 1;
    if (!cx.tab || (!counts[cx.tab] && cx.items.length)) cx.tab = counts.aguardando ? 'aguardando' : Object.keys(TABS).find((id) => counts[id]) || 'abertas';
    $id('cx-tabs').innerHTML = Object.entries(TABS).map(([id, text]) => `<button type="button" class="cx-tab" data-tab="${id}" aria-pressed="${cx.tab === id}"${id === 'aguardando' && counts[id] ? ' data-calls="true"' : ''}>${text()}<em>${counts[id]}</em></button>`).join('');
  }

  function renderList() {
    const list = cx.items.filter((item) => Page.group(item) === cx.tab);
    if (!list.some((item) => item.inv === cx.selected)) cx.selected = list[0]?.inv ?? null;
    $id('cx-list').innerHTML = list.length ? list.map((item) => `<li><button type="button" class="cx-entry" data-inv="${Number(item.inv)}" aria-pressed="${item.inv === cx.selected}">
        ${medal(item)}<span><small>Nº ${Number(item.inv)} · ${escapeHtml(stamp(item.at))} · <span class="cx-chip" data-s="${escapeHtml(chipKey(item))}">${escapeHtml(chipText(item))}</span></small>
        <strong>${escapeHtml(question(item))}</strong>${item.pensamento ? `<em>${escapeHtml(item.pensamento)}</em>` : ''}</span></button></li>`).join('')
      : `<li class="cx-empty">${cx.items.length ? t('cortex.inv.nadaAquiEnquanto') : t('cortex.inv.nenhumaInvestigacaoAinda')}</li>`;
  }

  function renderPage() {
    const host = $id('cx-page');
    const item = cx.items.find((entry) => entry.inv === cx.selected);
    if (!item) {
      host.innerHTML = `<div class="cx-empty">${cx.items.length ? t('cortex.inv.escolhaInvestigacaoLadoAbrir') : t('cortex.inv.diarioAindaBrancoQuando')}</div>`;
      return;
    }
    const d = detailOf(item.inv) || {};
    const hyps = (d.hipoteses || []).slice().sort((a, b) => Page.belief(b, d) - Page.belief(a, d));
    const thoughts = (d.pensamentos || []).slice(-60);
    const conclusion = [...thoughts].reverse().find((t) => t.type === 'conclusao' || t.type === 'arquivada');
    const asking = item.status === 'aguardando';
    const pending = asking ? item.pedido || [...(d.pedidos || [])].reverse().find((p) => p.status === 'pendente')?.action : null;
    const first = thoughts.find((t) => t.type === 'notei') || thoughts[0];
    const hypRow = (h) => {
      const state = Page.hypothesisState(h, d);
      const b = Page.belief(h, d);
      return `<li class="cx-hyp" data-s="${state}"><span class="cx-hyp-name">${escapeHtml(hypLabel(h))}</span><span class="cx-chip" data-s="${state}">${HSTATE[state]}</span>
        <span class="cx-thread" data-css="--b:${(b * 100).toFixed(1)}%"><i></i><b>${percent(b)}</b></span></li>`;
    };
    const tests = experimentRows(d.experimentos || []);
    const testRow = (e) => `<li><span class="cx-step" aria-hidden="true">${stepMark(e.action?.type)}</span><div><strong>${escapeHtml(`${VERB[e.action?.type] || t('cortex.inv.passo')}: “${label(e.action?.target)}”`)}</strong><span>${escapeHtml(experimentResult(e))}</span></div><time>${escapeHtml(stamp(e.at))}</time></li>`;
    const proofRow = (p) => {
      const text = p.kind === 'repeticao' ? t('cortex.inv.sintomaAconteceuNovo') : p.outcome ? `“${label(p.outcome.target)}” ${SEEN[p.outcome.observed] || 'mudou'}.` : t('cortex.inv.provaGuardada');
      return `<li><span class="cx-step" aria-hidden="true">✦</span><div><strong>${escapeHtml(text)}</strong>${snippet(p.anomaly)}</div><time>${escapeHtml(stamp(p.at))}</time></li>`;
    };
    host.innerHTML = `
      <header class="cx-page-head">${medal(item)}<div><p class="cx-kicker">${t('cortex.inv.investigacaoN')} ${Number(item.inv)} <span class="cx-chip" data-s="${escapeHtml(chipKey(item))}">${escapeHtml(chipText(item))}</span></p><h3>${escapeHtml(question({ ...item, anomaly: d.anomaly }))}</h3></div></header>
      ${first ? `<p class="cx-story">${escapeHtml(first.text)}</p>` : ''}
      ${asking ? `<div class="cx-ask"><strong>${t('cortex.inv.cortexPede')}</strong><p>${escapeHtml(askText(pending))}</p><div class="cx-actions"><button type="button" class="btn sm primary" data-answer="yes" data-inv="${Number(item.inv)}">${t('cortex.inv.podeTestar')}</button><button type="button" class="btn sm" data-answer="no" data-inv="${Number(item.inv)}">${t('cortex.inv.agoraNao')}</button></div></div>` : ''}
      ${conclusion ? `<p class="cx-verdict">${escapeHtml(conclusion.text)}</p>` : ''}
      ${hyps.length ? `<section class="cx-part"><h4>${t('cortex.inv.hipoteses')}</h4><ul class="cx-hyps">${hyps.map(hypRow).join('')}</ul></section>` : ''}
      ${tests.length ? `<section class="cx-part"><h4>${t('cortex.inv.testes')}</h4><ul class="cx-tests">${tests.map(testRow).join('')}</ul></section>` : ''}
      ${(d.provas || []).length ? `<section class="cx-part"><h4>${t('cortex.inv.provas')}</h4><ul class="cx-proofs">${d.provas.map(proofRow).join('')}</ul></section>` : ''}
      ${thoughts.length ? `<details class="cx-part"><summary>${escapeHtml(t('cortex.inv.linhaTempoN', { n: thoughts.length }))}</summary><ol class="cx-timeline">${thoughts.map((t) => `<li data-t="${escapeHtml(t.type || '')}"><time>${escapeHtml(stamp(t.at))}${t.type === 'coordenador' ? ` · ${escapeHtml(tr('cortex.timeline.palpite', 'palpite da IA'))}` : ''}</time><p>${escapeHtml(t.text)}</p></li>`).join('')}</ol></details>` : ''}
      ${!detailOf(item.inv) ? '<p class="cx-empty">' + t('cortex.inv.naoConseguiAbrirDetalhes') + '</p>' : ''}`;
  }

  /* ---------- Diário de causas e instrumentos ---------- */
  const SEEN_KEY = 'nexo-cortex-provadas';
  let bursts = [];
  function renderBestiary() {
    const host = $id('cx-bestiary');
    const all = cx.items.slice(0, DETAIL_MAX).map((item) => detailOf(item.inv));
    const list = Page.bestiary(all);
    const STATE = { apoiada: t('cortex.inv.provadaTeste'), correlacionada: t('cortex.inv.apareceJuntoSemProva'), suspeita: t('cortex.inv.soSuspeita'), derrubada: t('cortex.base.derrubada') };
    host.innerHTML = list.length ? list.map((entry) => `<article class="cx-beast" data-s="${entry.state}" data-cause="${escapeHtml(entry.cause)}">
        <div class="cx-beast-art" aria-hidden="true">${beastArt(entry.creature)}</div>
        <strong>${escapeHtml(label(entry.cause))}</strong><span>${STATE[entry.state]} · ${entry.count === 1 ? t('cortex.inv.em1') : t('cortex.inv.emN', { n: entry.count })}</span></article>`).join('')
      : '<p class="cx-empty">' + t('cortex.inv.nenhumaCausaInvestigadaAinda') + '</p>';
    // Causa que virou "apoiada" desde a última visita: clarão e anel (a criatura ganha cor).
    let seen = [];
    try { seen = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'); } catch { seen = []; }
    const proven = list.filter((entry) => entry.state === 'apoiada').map((entry) => entry.cause);
    const fresh = proven.filter((cause) => !seen.includes(cause));
    if (fresh.length && Nexo.state.view === 'cortex') {
      try { localStorage.setItem(SEEN_KEY, JSON.stringify([...new Set([...seen, ...proven])].slice(-200))); } catch { /* só nesta sessão */ }
      for (const cause of fresh) {
        const card = [...host.querySelectorAll('.cx-beast')].find((el) => el.dataset.cause === cause);
        if (card) whenSeen(card, () => { cx.burst(card.querySelector('.cx-beast-art'), [['flash', 'clarao'], ['ring', 'anel']]); cx.sceneFlash(); });
      }
    }
  }

  /** Roda quando o cartão aparece na tela (o diário de causas fica abaixo da dobra). */
  function whenSeen(element, run) {
    if (typeof IntersectionObserver !== 'function') { run(); return; }
    const watch = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      watch.disconnect();
      setTimeout(run, 250);
    }, { root: document.getElementById('stage'), threshold: 0.6 });
    watch.observe(element);
  }

  function renderNeeds() {
    const host = $id('cx-needs');
    const list = Page.instruments(cx.items.slice(0, DETAIL_MAX).map((item) => detailOf(item.inv)));
    const names = (keys) => keys.map((key) => `“${label(String(key).split('>')[0])}”`);
    const join = (a) => a.join(', ').replace(/, ([^,]*)$/, ` ${t('cortex.inv.e')} $1`);
    host.innerHTML = list.length ? list.map((need) => {
      const title = need.goal === 'apoiada' ? `Para provar ${join(names(need.between))}` : `Para separar ${join(names(need.between)) || t('cortex.inv.explicacoes')}`;
      return `<article class="cx-need"><small>${t('cortex.inv.investigacaoN')} ${Number(need.inv)}</small><strong>${escapeHtml(title)}</strong>
        ${need.reason ? `<p>${escapeHtml(cap(need.reason))}</p>` : ''}
        ${need.missing.length ? `<ul>${need.missing.map((id) => `<li>${escapeHtml(label(id))}</li>`).join('')}</ul>` : ''}
        ${need.outside ? '<p class="cx-outside">' + t('cortex.inv.parteFaltaForaNexo') + '</p>' : ''}</article>`;
    }).join('') : '<p class="cx-empty">' + t('cortex.inv.nadaFaltouAteAgora') + '</p>';
  }

  /* ---------- Portão de interrupção e "Sem interrupções" (fatia 4; src/cortex/portao.js) ---------- */
  const quietOn = () => cx.settings?.semInterrupcoes?.on === true;
  const toolText = (ask) => ask.text || (ask.action?.type === 'analise' ? t('cortex.inv.queroFazerVerificacaoCompleta') : t('cortex.inv.queroTestar', { ajuste: label(ask.action?.target) }));
  /** O que o Cortex quer dizer por conta própria agora: os pedidos das investigações e o pedido de instrumento. */
  function avisos() {
    const out = cx.items.filter((item) => item.status === 'aguardando').map((item) => ({ id: `inv:${item.inv}`, tipo: 'pedido', desde: Number(item.at) || Date.now(), texto: askText(item.pedido), inv: item.inv }));
    if (cx.toolAsk?.action) {
      const tipo = cx.toolAsk.action.type === 'manutencao' ? 'manutencao' : cx.toolAsk.action.type === 'analise' ? 'verificacao' : 'pedido';
      out.push({ id: `tool:${cx.toolAsk.id}`, tipo, desde: Number(cx.toolAsk.at) || Date.now(), texto: toolText(cx.toolAsk), tool: true });
    }
    // Imunidade (fase 3): SSD falhando, tela azul com padrão, driver vulnerável, Windows Update prestes a acordar.
    try { out.push(...(window.NexoImunidadeView?.avisos?.() || [])); } catch { /* sem a sala Saúde carregada */ }
    return out;
  }
  /** O que a pessoa está fazendo agora (o custo de atrapalhar). Ociosidade velha (mais de 2 min) não vale. */
  function gateCtx() {
    const fresh = Number.isFinite(cx.rhythm?.ociosoSeg) && Number.isFinite(cx.rhythm?.ociosoAt) && Date.now() - cx.rhythm.ociosoAt < 120000;
    const focused = document.visibilityState === 'visible' && document.hasFocus();
    return { semInterrupcoes: quietOn(), olhando: focused && Nexo.state?.view === 'cortex', jogo: cx.gameOn, jogoFim: cx.gameEnd, ociosoSeg: fresh ? cx.rhythm.ociosoSeg : null, nexoEmFoco: focused };
  }
  const hhmm = (t) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

  /* ---------- Indicador da barra: o Cortex espera a sua resposta (só quando vale mais do que atrapalhar) ---------- */
  function renderDot() {
    const dot = $id('cortex-nav-indicator');
    if (!dot) return;
    const list = avisos();
    if (!Portao) { dot.hidden = !list.length; return; }
    const ctx = gateCtx();
    const speak = list.map((a) => Portao.decide(a, ctx)).find((d) => d.mostrar);
    dot.hidden = !speak;
  }

  /* ---------- Pedido de instrumento (análise profunda ou teste de uma proposta, fora das investigações) ---------- */
  function toolButtons(ask) {
    // Manutenção que pede administrador: o "sim" roda agora, com você aqui (o Windows mostra o pedido de permissão).
    const yesLabel = ask.action?.type === 'manutencao' && ask.action?.needsAdmin ? t('cortex.inv.fazerAgora') : t('cortex.inv.podeFazer');
    return `<div class="cx-actions"><button type="button" class="btn sm primary" data-tool="yes" data-id="${Number(ask.id)}">${yesLabel}</button> <button type="button" class="btn sm" data-tool="no" data-id="${Number(ask.id)}">${t('cortex.inv.agoraNao')}</button></div>`;
  }
  /** A lista do que ficou guardado: o pedido de instrumento com os botões; os das investigações levam até elas. */
  function keptList(list) {
    return `<ol class="cx-kept">${(Portao ? Portao.resumo(list) : list).map((a) => `<li><p>${escapeHtml(a.texto)}</p>${a.tool && cx.toolAsk ? toolButtons(cx.toolAsk) : a.sala ? `<button type="button" class="btn sm" data-goto-sala="${escapeHtml(a.sala)}">${t('cortex.inv.verSalaSaude')}</button>` : `<button type="button" class="btn sm" data-goto-sala="investigacoes">${t('cortex.inv.verInvestigacaoN')} ${Number(a.inv)}</button>`}</li>`).join('')}</ol>`;
  }
  /** Voltou do "Sem interrupções": um resumo só, uma vez (em vez de uma fila de avisos acumulados). */
  function returnSummary() {
    const last = cx.settings?.semInterrupcoes?.ultimo;
    if (quietOn() || !last || !Number.isFinite(last.ate)) return '';
    let seen = 0;
    try { seen = Number(localStorage.getItem(RESUMO_VISTO)) || 0; } catch { seen = 0; }
    if (seen >= last.ate || Date.now() - last.ate > 7 * 86400000) return '';
    const done = cx.items.filter((item) => item.status === 'concluida' && Number(item.fimAt) >= last.desde && Number(item.fimAt) <= last.ate);
    const novas = cx.items.filter((item) => Number(item.at) >= last.desde && Number(item.at) <= last.ate);
    const kept = avisos();
    const notes = readKept().filter((k) => k.at >= last.desde && k.at <= last.ate);
    const parts = [
      done.length ? `${done.length === 1 ? t('cortex.inv.conclui1Investigacao') : t('cortex.inv.concluiN', { n: done.length })}` : '',
      novas.length ? `${novas.length === 1 ? t('cortex.inv.abri1InvestigacaoNova') : t('cortex.inv.abriN', { n: novas.length })}` : '',
      kept.length ? `${kept.length === 1 ? t('cortex.inv.1PedidoEsperaResposta') : t('cortex.inv.pedidosN', { n: kept.length })}` : ''
    ].filter(Boolean);
    if (notes.length) parts.push(notes.length === 1 ? t('cortex.inv.aviso1') : t('cortex.inv.avisoN', { n: notes.length }));
    const said = parts.length ? `${cap(parts.join(', ').replace(/, ([^,]*)$/, ` ${t('cortex.inv.e')} $1`))}.` : t('cortex.inv.nadaNovoSoContinuei');
    const noteList = notes.length ? `<ul class="cx-kept-notes">${notes.map((k) => `<li>${escapeHtml(k.texto)}</li>`).join('')}</ul>` : '';
    return `<div class="cx-resumo"><strong>${t('cortex.inv.enquanto', { de: hhmm(last.desde), ate: hhmm(last.ate) })}</strong><p>${escapeHtml(said)}</p>${noteList}${kept.length ? keptList(kept) : ''}<div class="cx-actions"><button type="button" class="btn sm" data-resumo-ok>${t('cortex.inv.entendi')}</button></div></div>`;
  }
  function renderToolAsk() {
    const host = $id('cx-tool-ask');
    if (!host) return;
    const summary = returnSummary();
    if (quietOn()) {
      const kept = avisos();
      host.hidden = !kept.length;
      host.classList.add('is-quiet');
      host.innerHTML = kept.length ? `<strong>${t('cortex.inv.semInterrupcoes')}</strong><p>${kept.length === 1 ? t('cortex.inv.guardei1') : t('cortex.inv.guardeiN', { n: kept.length })}</p><div class="cx-actions"><button type="button" class="btn sm" data-kept aria-expanded="${cx.keptOpen}">${cx.keptOpen ? t('cortex.inv.esconder') : t('cortex.inv.verGuardei')}</button></div>${cx.keptOpen ? keptList(kept) : ''}` : '';
      return;
    }
    host.classList.remove('is-quiet');
    if (summary) { host.hidden = false; host.innerHTML = summary; return; }
    host.hidden = !cx.toolAsk;
    if (!cx.toolAsk) { host.innerHTML = ''; return; }
    host.innerHTML = `<strong>${t('cortex.inv.cortexPede')}</strong><p>${escapeHtml(toolText(cx.toolAsk))}</p>${toolButtons(cx.toolAsk)}`;
  }
  Object.assign(cx, {
    RISK_LABEL, choose, hhmm, noteCortexLab, pickPact, pickRisk, quietOn, readRestoreWarn, renderBestiary,
    renderDot, renderList, renderNeeds, renderPacts, renderPage, renderTabs, renderToolAsk, roving
  });
})();
