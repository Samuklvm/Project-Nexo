/*
 * Telas do Painel Admin 2.0 (0.11.17, itens 48 a 55), servidas como /painel/admin2.js: Frota e Sync, Triagem por
 * versão, Flags e canário, Auditoria. Roda no navegador ao lado de /painel/app.js (que cuida das abas antigas e do
 * botão "Exportar para o Claude" no detalhe do erro). Sem estilo inline (o CSP do painel bloqueia): tamanhos via JS.
 */
export const PANEL_ADMIN2_JS = `
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String((v ?? null) === null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const num = (n) => (n === null || n === undefined ? '--' : Number(n).toLocaleString('pt-BR'));
  const pct = (x) => (x === null || x === undefined ? '--' : (x * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%');
  const when = (ms) => (ms ? new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '--');
  function dur(ms) {
    if (ms === null || ms === undefined) return '--';
    const m = Math.round(ms / 60000);
    if (m < 60) return m + ' min';
    if (m < 2880) return Math.round(m / 60) + ' h';
    return Math.round(m / 1440) + ' dias';
  }
  function bytes(b) {
    if (b >= 1048576) return (b / 1048576).toFixed(1) + ' MB';
    if (b >= 1024) return Math.round(b / 1024) + ' KB';
    return num(b) + ' B';
  }
  const MINE = ['frota', 'triagem', 'flags', 'auditoria'];
  const STATUS = { aberto: 'aberto', reaberto: 'voltou depois de corrigido', corrigido: 'corrigido', ignorado: 'ignorado' };
  const CANARIO = { rodando: 'rodando', travado: 'travado', concluido: 'concluído' };
  let can = new Set();

  async function api(path, options) {
    const response = await fetch('/painel/api/' + path, Object.assign({ credentials: 'same-origin', headers: { 'x-nexo-painel': '1', 'content-type': 'application/json' } }, options || {}));
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'Erro');
    return body;
  }
  const post = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body) });
  const fail = (error) => alert(error.message);
  const tiles = (target, list) => { target.innerHTML = list.map(([tone, label, n, extra]) => '<div class="tile ' + tone + '"><span class="muted">' + esc(label) + '</span><strong>' + esc(n) + '</strong>' + (extra ? '<em>' + esc(extra) + '</em>' : '') + '</div>').join(''); };
  const mini = (items) => (items && items.length ? '<ul class="list compact kv">' + items.map((i) => '<li><span>' + esc(i.key) + '</span><span class="muted">' + num(i.n) + '</span></li>').join('') + '</ul>' : '<p class="muted small">Sem dados.</p>');

  /* ---------- Frota e Sync ---------- */
  async function loadFrota() {
    const [f, s] = await Promise.all([api('frota'), api('sync')]);
    tiles($('fleet-tiles'), [['', 'Ativos hoje (DAU)', num(f.dau), ''], ['', 'Ativos em 7 dias', num(f.wau), ''], ['', 'Ativos em 30 dias', num(f.mau), ''],
      ['', 'Stickiness', pct(f.stickiness), 'DAU ÷ MAU'], [f.crashFree7 !== null && f.crashFree7 < 0.97 ? 'bad' : 'new', 'Sem erro (7 dias)', pct(f.crashFree7), 'crash-free'], ['', 'Telemetria (30 dias)', num(f.telemetria30), 'PCs que mandam']]);
    $('fleet-versions').querySelector('tbody').innerHTML = (f.porVersao || []).map((v) => '<tr><td>' + esc(v.versao) + '</td><td>' + num(v.ativos) + '</td><td>' + num(v.comErro) + '</td><td class="' + (v.crashFree !== null && v.crashFree < 0.97 ? 'bad' : '') + '">' + pct(v.crashFree) + '</td></tr>').join('') || '<tr><td colspan="4" class="muted">Sem dados nos últimos 7 dias.</td></tr>';
    const NOMES = { platforms: 'Sistemas', cpus: 'Processadores', gpus: 'Placas de vídeo', ram: 'Memória', cores: 'Núcleos', refresh: 'Hz das telas' };
    $('fleet-hw').innerHTML = Object.keys(NOMES).map((k) => '<div><h4>' + NOMES[k] + '</h4>' + mini((f.hardware || {})[k]) + '</div>').join('');
    const disp = s.dispositivos || {};
    tiles($('sync-tiles'), [['', 'Registros em 24 h', num(s.deltas24h), bytes(s.bytes24h)], ['', 'Contas ativas (7 dias)', num(s.contasAtivas7), ''], ['', 'PCs aprovados', num(disp.aprovado || 0), (disp.pendente || 0) + ' pendente(s)'],
      [s.pendentesHaMaisDe1Dia ? 'bad' : '', 'Pendentes há +1 dia', num(s.pendentesHaMaisDe1Dia), ''], [s.checksumsRuins ? 'bad' : 'new', 'Checksums fora do formato', num(s.checksumsRuins), ''], ['', 'Cofre em 24 h', num(s.cofre24h), 'envios']]);
    const p = s.propagacao || {};
    $('sync-prop').innerHTML = '<p class="muted small">PCs aprovados atrás do último registro da conta: <strong>' + num(p.atrasados) + '</strong> · p50 ' + dur(p.p50) + ' · p90 ' + dur(p.p90) + '</p>'
      + '<ul class="list compact kv"><li><span>até 1 h</span><span>' + num(p.ate1h) + '</span></li><li><span>até 24 h</span><span>' + num(p.ate24h) + '</span></li><li><span>até 7 dias</span><span>' + num(p.ate7d) + '</span></li><li><span>mais</span><span>' + num(p.mais) + '</span></li></ul>';
    const b = s.biblioteca || {};
    $('sync-lib').innerHTML = '<p class="muted small">' + num(b.metodos) + ' método(s) · ' + num(b.votos7) + ' voto(s) em 7 dias</p>' + ((b.ranking || []).length
      ? '<ol class="list compact kv">' + b.ranking.map((r) => '<li><span>' + esc(r.nome) + ' <span class="muted small">(' + esc(r.sintoma) + ')</span></span><span>' + num(r.decisivos) + ' decisivo(s) · ' + num(r.pcs) + ' PC(s) · ' + pct(r.taxaDecisiva) + '</span></li>').join('') + '</ol>'
      : '<p class="muted small">Nenhum voto ainda.</p>');
  }

  /* ---------- Triagem ---------- */
  async function loadTriagem() {
    const st = $('tri-status').value;
    const d = await api('triagem?' + (st ? 'status=' + encodeURIComponent(st) + '&' : '') + ($('tri-avisos').checked ? 'avisos=1' : ''));
    $('tri-sum').textContent = d.grupos.length + ' erro(s) · ' + d.regressoes + ' regressão(ões)';
    $('tri-list').innerHTML = d.grupos.map((g) => '<li data-tri="' + esc(g.assinatura) + '"><div><strong>' + esc(g.mensagem) + '</strong>'
      + '<div class="chips">' + (g.regressao ? '<span class="reg">REGRESSÃO na ' + esc(g.regressao.versao) + ' (' + num(g.regressao.pcs) + ' PC)</span>' : '') + '<span class="chip ' + esc(g.status) + '">' + esc(STATUS[g.status] || g.status) + '</span>' + (g.corrigidoEm ? '<span class="chip">corrigido em ' + esc(g.corrigidoEm) + '</span>' : '') + '</div>'
      + '<p class="muted small">' + (g.versoes.map((v) => esc(v.versao) + ': ' + num(v.pcs) + ' PC · ' + num(v.ocorrencias) + '×').join(' | ') || 'sem relatos guardados') + '</p></div>'
      + '<div class="row"><button type="button" class="ghost" data-abrir="' + esc(g.assinatura) + '">Abrir</button><button type="button" class="ghost" data-exportar="' + esc(g.assinatura) + '">Exportar para o Claude</button></div></li>').join('') || '<li class="muted">Nada aqui.</li>';
  }
  /** Copia o pacote Markdown do erro (o mesmo do botão no detalhe). */
  async function exportar(sig, button) {
    const d = await api('exportar?sig=' + encodeURIComponent(sig));
    await navigator.clipboard.writeText(d.markdown);
    if (button) button.textContent = 'Copiado: cole no Claude Code';
  }
  window.NexoPainelExportar = exportar;

  /* ---------- Flags e canário ---------- */
  let flags = [];
  async function loadFlags() {
    const [f, c] = await Promise.all([api('flags'), api('canario')]);
    flags = f.flags || [];
    const edit = can.has('flags');
    $('flags-form').hidden = !edit;
    $('flags-list').querySelector('tbody').innerHTML = flags.map((x) => {
      const recorte = [x.min_version ? '≥ ' + x.min_version : '', x.max_version ? '≤ ' + x.max_version : '', x.platforms || ''].filter(Boolean).join(' · ') || 'todos';
      return '<tr><td><code>' + esc(x.key) + '</code>' + (x.note ? '<div class="muted small">' + esc(x.note) + '</div>' : '') + '</td><td class="' + (x.enabled ? '' : 'bad') + '">' + (x.enabled ? 'ligada' : 'DESLIGADA') + '</td><td>' + num(x.rollout) + '%</td><td>' + esc(recorte) + '</td><td class="muted small">' + esc(when(x.updated_at)) + '</td>'
        + '<td>' + (edit ? '<button type="button" class="ghost" data-flag-edit="' + esc(x.key) + '">Editar</button><button type="button" class="ghost" data-flag-kill="' + esc(x.key) + '">' + (x.enabled ? 'Desligar' : 'Ligar') + '</button><button type="button" class="ghost" data-flag-del="' + esc(x.key) + '">Remover</button>' : '') + '</td></tr>';
    }).join('') || '<tr><td colspan="6" class="muted">Nenhuma flag. Chave ausente = o padrão do app.</td></tr>';
    $('canary-form').hidden = !can.has('canario');
    const ACOES = { rodando: ['avancar', 'travar', 'concluir'], travado: ['retomar', 'concluir'], concluido: [] };
    const NOME = { avancar: 'Avançar', travar: 'Travar', retomar: 'Retomar', concluir: 'Concluir (100%)' };
    $('canary-list').innerHTML = (c.canarios || []).map((k) => {
      const a = k.agora;
      const taxa = a ? 'erro na versão ' + pct(a.nova.ativos ? a.nova.comErro / a.nova.ativos : 0) + ' (' + num(a.nova.comErro) + '/' + num(a.nova.ativos) + ' PCs) · base ' + pct(a.base) : '';
      return '<li><div><strong>' + esc(k.version) + '</strong> <span class="chip ' + (k.status === 'travado' ? 'reaberto' : '') + '">' + esc(CANARIO[k.status] || k.status) + ' · ' + num(k.stage) + '%</span>'
        + '<p class="muted small">desde ' + esc(when(k.started_at)) + (taxa ? ' · ' + esc(taxa) : '') + (k.locked_reason ? ' · motivo: ' + esc(k.locked_reason) : '') + '</p></div>'
        + (can.has('canario') ? '<div class="row">' + ACOES[k.status].map((acao) => '<button type="button" class="ghost" data-canary="' + esc(k.version) + '" data-acao="' + acao + '">' + NOME[acao] + '</button>').join('') + '</div>' : '') + '</li>';
    }).join('') || '<li class="muted">Nenhum canário. Sem canário, a versão sai para todos pelo caminho normal.</li>';
    $('canary-hint').textContent = 'Estágios ' + (c.estagios || []).join(' → ') + '% · trava sozinho se a taxa de PCs com erro passar de 2× a base (ou base + 5 p.p.) com ' + num(c.amostraMin) + '+ PCs.';
  }
  function fillFlag(key) {
    const x = flags.find((f) => f.key === key) || {};
    $('flag-key').value = x.key || '';
    $('flag-enabled').checked = x.enabled !== 0;
    $('flag-rollout').value = x.rollout ?? 100;
    $('flag-min').value = x.min_version || '';
    $('flag-max').value = x.max_version || '';
    $('flag-win').checked = String(x.platforms || '').includes('win32');
    $('flag-linux').checked = String(x.platforms || '').includes('linux');
    $('flag-note').value = x.note || '';
  }
  const saveFlag = (extra) => post('flags', Object.assign({ key: $('flag-key').value.trim(), enabled: $('flag-enabled').checked, rollout: Number($('flag-rollout').value),
    minVersion: $('flag-min').value.trim(), maxVersion: $('flag-max').value.trim(), platforms: [$('flag-win').checked ? 'win32' : '', $('flag-linux').checked ? 'linux' : ''].filter(Boolean), note: $('flag-note').value.trim() }, extra || {}));

  /* ---------- Auditoria ---------- */
  async function loadAuditoria() {
    const d = await api('auditoria');
    $('audit-list').querySelector('tbody').innerHTML = d.entradas.map((e) => '<tr><td class="muted small">' + esc(when(e.at)) + '</td><td>' + esc(e.actor) + ' <span class="muted small">(' + esc(e.role) + ')</span></td><td><code>' + esc(e.action) + '</code></td><td>' + esc(e.target || '') + '</td><td class="muted small">' + esc(e.detail ? JSON.stringify(e.detail) : '') + '</td></tr>').join('') || '<tr><td colspan="5" class="muted">Nenhuma mudança registrada.</td></tr>';
  }

  /* ---------- Abas e eventos ---------- */
  const LOAD = { frota: loadFrota, triagem: loadTriagem, flags: loadFlags, auditoria: loadAuditoria };
  document.querySelectorAll('[data-tab]').forEach((button) => button.addEventListener('click', () => {
    for (const name of MINE) $('tab-' + name).hidden = button.dataset.tab !== name;
    if (LOAD[button.dataset.tab]) LOAD[button.dataset.tab]().catch(fail);
  }));
  $('tri-status').onchange = () => loadTriagem().catch(fail);
  $('tri-avisos').onchange = () => loadTriagem().catch(fail);
  $('tri-list').onclick = (event) => {
    const ex = event.target.closest('[data-exportar]');
    if (ex) { exportar(ex.dataset.exportar, ex).catch(fail); return; }
    const ab = event.target.closest('[data-abrir]');
    if (!ab) return;
    document.querySelector('[data-tab="erros"]').click();
    const li = document.querySelector('#errors li[data-sig="' + CSS.escape(ab.dataset.abrir) + '"]');
    if (li) li.click();
  };
  $('flag-save').onclick = () => saveFlag().then(() => { fillFlag(''); return loadFlags(); }).catch(fail);
  $('flags-list').onclick = (event) => {
    const ed = event.target.closest('[data-flag-edit]');
    if (ed) { fillFlag(ed.dataset.flagEdit); $('flag-key').focus(); return; }
    const kill = event.target.closest('[data-flag-kill]');
    if (kill) {
      const x = flags.find((f) => f.key === kill.dataset.flagKill);
      if (!x || (x.enabled && !confirm('Desligar "' + x.key + '" em todos os PCs (kill switch)? Vale na próxima checagem do app, em até 15 min.'))) return;
      post('flags', { key: x.key, enabled: !x.enabled, rollout: x.rollout, minVersion: x.min_version, maxVersion: x.max_version, platforms: x.platforms || '', note: x.note || '' }).then(loadFlags).catch(fail);
      return;
    }
    const del = event.target.closest('[data-flag-del]');
    if (del && confirm('Remover "' + del.dataset.flagDel + '"? O app volta ao padrão dele.')) post('flags/remover', { key: del.dataset.flagDel }).then(loadFlags).catch(fail);
  };
  $('canary-start').onclick = () => { const v = $('canary-version').value.trim(); if (v && confirm('Iniciar o canário da ' + v + ' em 5% dos PCs?')) post('canario', { version: v }).then(() => { $('canary-version').value = ''; return loadFlags(); }).catch(fail); };
  $('canary-list').onclick = (event) => {
    const b = event.target.closest('[data-canary]');
    if (!b) return;
    const reason = b.dataset.acao === 'travar' ? prompt('Motivo da trava (opcional):') : '';
    if (reason === null) return;
    post('canario/acao', { version: b.dataset.canary, acao: b.dataset.acao, reason: reason || '' }).then(loadFlags).catch(fail);
  };
  api('resumo').then((s) => { can = new Set(s.permissions || []); $('tab-btn-auditoria').hidden = !can.has('auditoria'); }).catch(() => {});
})();
`;
