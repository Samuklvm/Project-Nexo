/* Código do painel do criador que roda no navegador, servido como /painel/app.js. */
export const PANEL_JS = `
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String((v ?? null) === null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const when = (ms) => ms ? new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '--';
  const STATUS = { aberto: 'aberto', reaberto: 'voltou depois de corrigido', corrigido: 'corrigido', ignorado: 'ignorado' };
  const SOURCE = { principal: 'processo principal', interface: 'interface', ipc: 'ação do app', servico: 'serviço', processo: 'processo do app' };
  let groups = [];
  let selected = null;
  let can = new Set();
  const ROLE = { dono: 'dono', colaborador: 'colaborador', leitura: 'leitura' };

  async function api(path, options) {
    const response = await fetch('/painel/api/' + path, Object.assign({ credentials: 'same-origin', headers: { 'x-nexo-painel': '1', 'content-type': 'application/json' } }, options || {}));
    const body = await response.json().catch(() => ({}));
    if (response.status === 401) { document.body.className = 'locked'; document.body.innerHTML = '<main><h1>Painel do Nexo</h1><p>A sessão acabou. Abra de novo pelo Nexo.</p></main>'; throw new Error('sessão'); }
    if (!response.ok) throw new Error(body.error || 'Erro');
    return body;
  }

  // Causas do "o que limita o PC" (classes fixas do app, src/bottleneck.js).
  const LIMITER = { gpu: 'Placa de vídeo no limite (de verdade)', 'gpu-energia': 'Placa de vídeo no teto de energia', 'gpu-calor': 'Placa de vídeo segurada pelo calor', 'gpu-vram': 'Memória de vídeo cheia',
    'gpu-baixo-clock': 'GPU "100%" mas em clock baixo', 'gpu-e-cpu': 'GPU e processador no limite', 'cpu-thread': 'Um núcleo do processador no limite', 'cpu-total': 'Processador inteiro no limite',
    'cpu-calor': 'Processador segurado pelo calor', memoria: 'Memória RAM no limite', 'limite-de-quadros': 'Limite de quadros / V-Sync', equilibrado: 'Sem gargalo claro' };
  // Áreas da Imunidade (nomes fixos do app, src/cortex/imunidade.js).
  const IMUNIDADE = { 'sem-aviso': 'PCs sem nenhum aviso', 'com-aviso': 'PCs com algum aviso', nvme: 'Vida do SSD', memoria: 'Erros de memória', bateria: 'Bateria gasta', autopsia: 'Tela azul', drivers: 'Driver perigoso ou sem assinatura',
    deriva: 'PC esquentando mais com o tempo', conexao: 'Placa de vídeo com menos linhas PCIe', 'windows-update': 'Atualização do Windows falhando em círculo', shader: 'Cache de shader estourado', emboscada: 'Atualização marcada para a hora do jogo', som: 'Som parado', usb: 'Aparelho USB travado' };
  let resumo = null;
  let contagem = null;
  const num = (n) => (n === null || n === undefined ? '--' : Number(n).toLocaleString('pt-BR'));
  const shortDay = (day) => (day ? day.split('-').reverse().slice(0, 2).join('/') : '--');
  async function summary() {
    const [s, c] = await Promise.all([api('resumo'), api('contagem').catch(() => null)]);
    resumo = s;
    contagem = c;
    can = new Set(s.permissions || []);
    $('who').textContent = 'Entrou como ' + s.admin + ' (' + (ROLE[s.role] || s.role) + ')';
    $('updated').textContent = 'atualizado às ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    document.querySelector('[data-tab="equipe"]').hidden = !can.has('equipe');
    const nu = s.newUsers || {};
    const f = (c && c.funil) || {};
    const novos30 = ((c && c.porDia && c.porDia.novos) || []).reduce((sum, d) => sum + d.n, 0);
    const tiles = [['new', 'Usuários reais', num(f.reais ?? 0), 'abriram em 2+ dias'], ['', 'Ativos hoje', num(f.ativosHoje ?? 0), ''], ['', 'Ativos em 7 dias', num(f.ativos7 ?? 0), ''],
      ['new', 'PCs novos em 30 dias', num(novos30), ''], ['bad', 'Erros abertos', s.openErrors, ''], ['bad', 'PCs com erro (7 dias)', s.reportingInstalls7, ''],
      ['', 'Contas sincronizando', s.accounts, nu.accounts7 ? '+' + nu.accounts7 + ' em 7 dias' : '']];
    $('tiles').innerHTML = tiles.map(([tone, label, n, extra]) => '<div class="tile ' + tone + '"><span class="muted">' + esc(label) + '</span><strong>' + esc(n) + '</strong>' + (extra ? '<em>' + esc(extra) + '</em>' : '') + '</div>').join('');
    renderOverview();
  }

  /** Visão geral: usuários novos por dia, o que limita os PCs, versões e os erros que pedem atenção. */
  function dayBars(target, perDay, days) {
    const map = new Map((perDay || []).map((d) => [d.day, d.n]));
    const list = [];
    for (let i = days - 1; i >= 0; i -= 1) { const day = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10); list.push({ day, n: map.get(day) || 0 }); }
    const max = Math.max(1, ...list.map((d) => d.n));
    target.innerHTML = list.map((d) => '<i class="' + (d.n ? '' : 'zero') + '" title="' + esc(d.day.split('-').reverse().join('/') + ': ' + d.n + ' novo(s)') + '" data-h="' + (d.n ? Math.max(4, (d.n / max) * 100) : 2) + '"></i>').join('');
    target.querySelectorAll('[data-h]').forEach((el) => { el.style.height = el.dataset.h + '%'; });
    return list.reduce((sum, d) => sum + d.n, 0);
  }
  function renderOverview() {
    if (!resumo) return;
    // Sem a contagem (erro de rede ou do servidor) não é "zero PCs novos": diz que está indisponível.
    if (!contagem) { dayBars($('new-days'), [], 30); $('new-note').textContent = 'Contagem indisponível agora (erro ao buscar). Tente atualizar.'; }
    else {
      const total = dayBars($('new-days'), contagem.porDia ? contagem.porDia.novos : [], 30);
      const old = contagem.antigo ? contagem.antigo.novos30 : 0;
      $('new-note').textContent = (total ? total + ' PC(s) novo(s) em 30 dias. Passe o mouse nas barras para ver o dia.' : 'Nenhum PC novo na contagem exata nos últimos 30 dias.') + (startedRecently() ? ' A contagem exata começou há pouco; pela contagem antiga (telemetria e erros) foram ' + old + ' em 30 dias.' : '');
    }
    $('geral-versions').innerHTML = bars((resumo.versions || []).map((v) => ({ key: v.version, n: v.n })));
    sizes($('geral-versions'));
    renderUsers();
  }

  /** A contagem exata começou há menos de 30 dias (ou ainda não começou). */
  function startedRecently() {
    const start = contagem && contagem.funil ? contagem.funil.inicio : null;
    return !start || Date.now() - Date.parse(start + 'T00:00:00Z') < 30 * 86400000;
  }
  const OS = (p) => (p === 'win32' ? 'Windows' : p === 'linux' ? 'Linux' : p);
  /** Aba Usuários: funil, chips do lado, ativos por dia, anéis de retenção e últimos PCs. */
  function renderUsers() {
    if (!contagem) { $('funnel').innerHTML = '<p class="muted">Contagem indisponível agora.</p>'; return; }
    const f = contagem.funil;
    const start = $('count-start');
    start.hidden = !startedRecently();
    start.textContent = f.inicio ? 'A contagem exata começou em ' + shortDay(f.inicio) + ' e vai enchendo conforme as pessoas atualizam o Nexo. Pela contagem antiga (só quem manda telemetria ou erro): ' + contagem.antigo.instalacoesVistas + ' instalação(ões) já vista(s).'
      : 'A contagem exata começa quando sair a versão do Nexo com ela. Até lá, pela contagem antiga (só quem manda telemetria ou erro): ' + contagem.antigo.instalacoesVistas + ' instalação(ões) já vista(s).';
    // Cada passo diz a parte de qual base: abrir sobre quem instalou; o resto sobre quem abriu (ativos em 30 dias podem
    // passar dos usuários reais: quem chegou há pouco ainda não teve 2 dias).
    const share = (n, base) => (base ? Math.round((n / base) * 100) : 0);
    const steps = [['Instalaram', f.instalaram, false, 'todo PC conhecido'], ['Abriram', f.abriram, false, share(f.abriram, f.instalaram) + '% de quem instalou'],
      ['Usuários reais', f.reais, true, share(f.reais, f.abriram) + '% de quem abriu'], ['Ativos em 30 dias', f.ativos30, false, share(f.ativos30, f.abriram) + '% de quem abriu'],
      ['Ativos em 7 dias', f.ativos7, false, share(f.ativos7, f.abriram) + '% de quem abriu']];
    $('funnel').innerHTML = steps.map(([label, n, hero, note]) => {
      const conv = '<em>' + esc(note) + '</em>';
      return '<div class="step' + (hero ? ' hero' : '') + '"><span>' + esc(label) + '</span><strong>' + esc(num(n)) + '</strong>' + conv + '</div>';
    }).join('');
    const gh = contagem.github || {};
    $('funnel-side').innerHTML = [['Experimentaram', f.experimentaram, 'abriram 1 dia só e não voltaram em 7 dias'], ['Reinstalaram', f.reinstalaram, 'instalaram de novo no mesmo PC'], ['Desinstalaram', f.desinstalaram, ''], ['Desligaram a contagem', f.desligaram.total, 'no app: ' + f.desligaram.app + ' · no instalador: ' + f.desligaram.instalador]]
      .map(([label, n, tip]) => '<span title="' + esc(tip) + '">' + esc(label) + ' <b>' + esc(num(n)) + '</b></span>').join('')
      + '<span class="gh" title="O GitHub conta qualquer download do instalador: as atualizações automáticas do app, quem baixa duas vezes, revisões e robôs. Use a contagem por PC.">⚠ Downloads no GitHub ≈ <b>' + esc(num(gh.total)) + '</b> (impreciso)</span>';
    // Ativos por dia, com os novos do dia por dentro.
    const act = new Map((contagem.porDia.ativos || []).map((d) => [d.day, d.n]));
    const neu = new Map((contagem.porDia.novos || []).map((d) => [d.day, d.n]));
    const list = [];
    for (let i = 29; i >= 0; i -= 1) { const day = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10); list.push({ day, a: act.get(day) || 0, n: neu.get(day) || 0 }); }
    const max = Math.max(1, ...list.map((d) => d.a));
    $('active-days').innerHTML = list.map((d) => '<i class="' + (d.a ? '' : 'zero') + '" title="' + esc(shortDay(d.day) + ': ' + d.a + ' ativo(s), ' + d.n + ' novo(s)') + '" data-h="' + (d.a ? Math.max(4, (d.a / max) * 100) : 2) + '">' + (d.n ? '<b data-h="' + Math.min(100, (d.n / Math.max(1, d.a)) * 100) + '"></b>' : '') + '</i>').join('');
    sizes($('active-days'));
    // Anéis de retenção.
    const C = 2 * Math.PI * 38;
    $('rings').innerHTML = '<svg width="0" height="0" aria-hidden="true"><defs><linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5ad7ff"/><stop offset="1" stop-color="#46e6a0"/></linearGradient></defs></svg>'
      + [['d1', 'depois de 1 dia'], ['d7', 'depois de 7 dias'], ['d30', 'depois de 30 dias']].map(([key, label]) => {
        const r = contagem.retencao[key];
        const pct = r.pct === null ? 0 : r.pct;
        const base = r.de ? 'de ' + r.de + ' PC(s)' : 'ainda sem PCs com esse tempo';
        return '<div class="ring"><div class="dial"><svg viewBox="0 0 92 92" aria-hidden="true"><circle class="track" cx="46" cy="46" r="38"/><circle class="arc" cx="46" cy="46" r="38" stroke-dasharray="' + C.toFixed(1) + '" stroke-dashoffset="' + (C * (1 - pct / 100)).toFixed(1) + '"/></svg><strong>' + (r.pct === null ? '--' : esc(String(Math.round(r.pct))) + '%') + '</strong></div><span>' + esc(label) + '</span><small>' + esc(base) + '</small></div>';
      }).join('');
    const rows = contagem.ultimos || [];
    $('pcs-recent').querySelector('tbody').innerHTML = rows.length ? rows.map((r) => '<tr><td>' + esc(shortDay(r.primeira)) + '</td><td>' + esc(r.versao) + '</td><td>' + esc(OS(r.sistema)) + '</td><td>' + esc(r.dias) + '</td><td>' + (r.reinstalou ? 'sim' : 'não') + '</td><td>' + esc(shortDay(r.ultima)) + '</td></tr>').join('') : '<tr><td colspan="6" class="muted">Ainda nenhum PC na contagem exata.</td></tr>';
  }

  /** Aba Versões: saúde de cada versão e as regressões da mais nova. */
  async function loadVersions() {
    const v = await api('versoes');
    const tone = (p) => (p === null ? '' : p >= 90 ? 'good' : p >= 70 ? 'mid' : 'bad');
    $('versions').querySelector('tbody').innerHTML = v.versoes.length ? v.versoes.map((row) => '<tr class="' + (row.version === v.maisNova ? 'newest' : '') + '"><td><strong>' + esc(row.version) + '</strong>' + (row.version === v.maisNova ? '<span class="vtag">mais nova</span>' : '') + '</td><td>' + esc(num(row.ativos7)) + '</td><td>' + esc(num(row.desde)) + '</td>'
      + '<td>' + (row.pctSemErro === null ? '<span class="muted">--</span>' : '<div class="health"><i><b class="' + tone(row.pctSemErro) + '" data-w="' + row.pctSemErro + '"></b></i><span>≈ ' + esc(String(row.pctSemErro).replace('.', ',')) + '%</span></div>') + '</td>'
      + '<td>' + esc(row.errosAbertos) + (row.regressoes.length ? ' <span class="reg">REGRESSÃO ×' + row.regressoes.length + '</span>' : '') + '</td></tr>').join('') : '<tr><td colspan="5" class="muted">A contagem exata ainda não tem PCs.</td></tr>';
    sizes($('versions'));
    const newest = v.versoes.find((row) => row.version === v.maisNova);
    $('regressions').innerHTML = newest && newest.regressoes.length ? newest.regressoes.map((r) => '<li tabindex="0" data-go="' + esc(r.signature) + '"><strong><span class="reg">REGRESSÃO</span> ' + esc(r.message) + '</strong><div class="chips"><span class="chip">só na ' + esc(v.maisNova) + '</span><span class="chip">' + esc(r.installs) + ' instalação(ões)</span><span class="chip">' + esc(r.occurrences) + '×</span></div></li>').join('') : '';
  }
  async function loadOverviewExtras() {
    try {
      const t = await api('telemetria?dias=30');
      $('geral-limiter').innerHTML = bars(nice(t.limiter, (key) => LIMITER[key] || key));
      sizes($('geral-limiter'));
    } catch { $('geral-limiter').innerHTML = '<p class="muted">Sem dados ainda.</p>'; }
    const top = groups.filter((g) => ['aberto', 'reaberto'].includes(g.status)).slice(0, 6);
    $('geral-errors').innerHTML = top.length ? top.map((g) => '<li tabindex="0" data-go="' + esc(g.signature) + '"><strong>' + esc(g.message) + '</strong><div class="chips"><span class="chip ' + esc(g.status) + '">' + esc(STATUS[g.status] || g.status) + '</span><span class="chip">' + esc(g.installs) + ' PC(s)</span><span class="chip">' + esc(g.occurrences) + '×</span></div></li>').join('') : '<li class="muted">Nenhum erro aberto. 🎉</li>';
  }
  const sizes = (root) => { root.querySelectorAll('[data-w]').forEach((el) => { el.style.width = el.dataset.w + '%'; }); root.querySelectorAll('[data-h]').forEach((el) => { el.style.height = el.dataset.h + '%'; }); };

  /* Vigias: avisos por tipo (o nome vem em context.vigia). Clicar num vigia filtra a lista por ele. */
  const VIGIA = { 'leitura-impossivel': 'Leitura impossível', 'sensores-sumiram': 'Sensores sumiram', 'fonte-falhando': 'Fonte de dados falhando', 'abertura-lenta': 'Abertura lenta',
    'ceu-lento': 'Céu lento', 'memoria-alta': 'Memória alta', 'contagem-recusada': 'Contagem recusada', 'tela-travada': 'Tela travada', 'acao-lenta': 'Ação lenta',
    'processo-travado': 'Processo travado', 'janela-sem-resposta': 'Janela sem resposta', 'queda-nativa': 'Queda nativa', 'memoria-da-tela': 'Memória da tela', 'arquivo-nao-carregou': 'Arquivo não carregou',
    'console-aviso': 'Aviso no console', outro: 'Outros avisos' };
  const vigiaOf = (context) => ((/"vigia"\\s*:\\s*"([a-z0-9-]{1,40})"/i.exec(String(context || '')) || [])[1] || 'outro').toLowerCase();
  let vigiaFilter = null;
  async function loadVigias() {
    const data = await api('vigias?dias=7');
    $('vigias').innerHTML = data.vigias.length ? data.vigias.map((v) => '<button type="button" role="listitem" class="vigia' + (v.abertos ? ' hot' : '') + (v.vigia === vigiaFilter ? ' sel' : '') + '" data-vigia="' + esc(v.vigia) + '" title="' + esc(v.exemplo || '') + '">'
      + '<span class="nome">' + esc(VIGIA[v.vigia] || v.vigia) + '</span><span class="pcs">' + esc(num(v.pcs)) + '<small>PC' + (v.pcs === 1 ? '' : 's') + '</small></span>'
      + '<span class="meta">' + esc(num(v.ocorrencias)) + '× · ' + (v.abertos ? '<b>' + esc(v.abertos) + ' aberto' + (v.abertos === 1 ? '' : 's') + '</b>' : 'nada aberto') + ' · ' + esc((v.versoes || []).join(', ') || '--') + '</span></button>').join('')
      : '<p class="vazio">Nenhum aviso nos últimos 7 dias. Os vigias chegam com a versão 0.11.4 do app. 🌙</p>';
    document.querySelectorAll('[data-vigia]').forEach((button) => { button.onclick = () => { vigiaFilter = vigiaFilter === button.dataset.vigia ? null : button.dataset.vigia; if (vigiaFilter) $('avisos').checked = true; loadErrors().then(loadVigias).catch(() => {}); }; });
    $('vigias-hint').hidden = !vigiaFilter;
  }
  async function loadErrors() {
    const params = new URLSearchParams();
    if ($('status').value) params.set('status', $('status').value);
    if ($('avisos').checked) params.set('avisos', '1');
    groups = (await api('erros?' + params)).groups;
    renderErrors();
  }
  function renderErrors() {
    const q = $('busca').value.trim().toLowerCase();
    const list = groups.filter((g) => (!q || String(g.message).toLowerCase().includes(q)) && (!vigiaFilter || (g.level === 'aviso' && vigiaOf(g.context) === vigiaFilter)));
    $('errors').innerHTML = list.length ? list.map((g) => '<li tabindex="0" data-sig="' + esc(g.signature) + '" class="' + (g.signature === selected ? 'sel' : '') + '"><strong>' + esc(g.message) + '</strong><div class="chips"><span class="chip ' + esc(g.status) + '">' + esc(STATUS[g.status] || g.status) + (g.fixed_in ? ' na ' + esc(g.fixed_in) : '') + '</span><span class="chip ' + esc(g.level) + '">' + esc(g.level) + '</span><span class="chip">' + esc(g.installs) + ' PC(s)</span><span class="chip">' + esc(g.occurrences) + '×</span><span class="chip">' + esc(g.emails) + ' e-mail(s)</span><span class="chip">versões ' + esc(g.versions || '--') + '</span><span class="chip">' + esc(when(g.last_at)) + '</span></div></li>').join('') : '<li class="muted">Nenhum erro aqui. 🎉</li>';
  }

  async function showDetail(signature) {
    selected = signature;
    renderErrors();
    const d = await api('erros/' + signature);
    const g = d.group;
    // A trilha (últimas ações antes do erro) vem dentro do contexto: mostrada como lista, o resto como texto.
    let context = g.context || '';
    let trail = [];
    try { const parsed = JSON.parse(context); if (parsed && Array.isArray(parsed.trilha)) { trail = parsed.trilha; delete parsed.trilha; context = Object.keys(parsed).length ? JSON.stringify(parsed) : ''; } } catch { /* contexto em texto */ }
    const info = d.emailInfo || d.emails.map((email) => ({ email, confirmed: true }));
    $('detail').innerHTML = '<h3>' + esc(g.message) + '</h3><div class="chips"><span class="chip ' + esc(g.status) + '">' + esc(STATUS[g.status] || g.status) + '</span><span class="chip ' + esc(g.level) + '">' + esc(g.level) + '</span><span class="chip">' + esc(SOURCE[g.source] || g.source) + '</span><span class="chip">#' + esc(g.signature) + '</span><span class="chip">desde ' + esc(when(g.first_at)) + '</span></div>'
      + (context ? '<p class="muted">Contexto: ' + esc(context) + '</p>' : '')
      + (trail.length ? '<p class="muted small">O que o app fez logo antes (mais antigo primeiro):</p><ol class="trail">' + trail.map((step) => '<li>' + esc(step) + '</li>').join('') + '</ol>' : '')
      + (g.stack ? '<pre>' + esc(g.stack) + '</pre>' : '<p class="muted">Sem detalhes técnicos.</p>')
      + (d.emailsHidden ? '<p class="muted">O seu papel no painel não mostra os e-mails dos usuários.</p>' : '<p><strong>' + d.emails.length + ' pessoa(s) para avisar</strong></p><div class="emails">' + (info.length ? info.map((item) => item.confirmed ? esc(item.email) : '<span class="unconfirmed" title="Informado pelo app (conta Google entrada no Nexo), sem a sincronização ligada">' + esc(item.email) + ' (não confirmado)</span>').join(', ') : '<span class="muted">Ninguém deixou o e-mail neste erro.</span>') + '</div>'
      + '<div class="row">' + (d.emails.length ? '<button type="button" id="copy-emails">Copiar e-mails</button>' : '') + '</div>')
      + (can.has('status') ? '<div class="row"><input type="text" id="fixed-in" placeholder="Corrigido na versão (ex.: 0.8.2)" value="' + esc(g.fixed_in || '') + '"><button type="button" class="ok" data-status="corrigido">Marcar como corrigido</button></div>'
      + '<div class="row"><input type="text" id="note" placeholder="Nota (opcional)" value="' + esc(g.note || '') + '"><button type="button" class="ghost" data-status="ignorado">Ignorar</button><button type="button" class="ghost" data-status="aberto">Reabrir</button></div>' : '')
      + '<p class="muted">' + d.reports.length + ' PC(s): ' + esc([...new Set(d.reports.map((r) => r.version + ' ' + r.platform))].join(' · ')) + '</p>'
      + '<div class="row"><button type="button" class="ghost" id="export-claude">Exportar para o Claude</button></div>';
    $('export-claude').onclick = () => window.NexoPainelExportar && window.NexoPainelExportar(signature, $('export-claude')).catch((error) => alert(error.message));
    const copy = $('copy-emails');
    if (copy) copy.onclick = () => navigator.clipboard.writeText(d.emails.join(', ')).then(() => { copy.textContent = 'Copiado'; });
    $('detail').querySelectorAll('[data-status]').forEach((button) => { button.onclick = async () => {
      try { await api('erros/' + signature, { method: 'POST', body: JSON.stringify({ status: button.dataset.status, fixedIn: $('fixed-in').value.trim(), note: $('note').value.trim() }) }); await loadErrors(); await summary(); await showDetail(signature); }
      catch (error) { alert(error.message); }
    }; });
  }

  function bars(items, total) {
    const max = Math.max(1, ...items.map((i) => i.n));
    return '<div class="bars">' + (items.length ? items.slice(0, 12).map((i) => '<div class="bar"><span title="' + esc(i.key) + '">' + esc(i.key) + '</span><i data-w="' + Math.max(2, (i.n / max) * 100) + '"></i><span>' + esc(i.n) + '</span></div>').join('') : '<p class="muted">Sem dados ainda.</p>') + '</div>';
  }
  // Nomes legíveis para o que vem como código do app.
  const LABEL = {
    home: 'Início', analysis: 'Análise', hardware: 'Hardware', maintenance: 'Manutenção', optimize: 'Otimizar', sessions: 'Sessões', library: 'Jogos', atlas: 'Atlas', lab: 'Extremo', activity: 'Atividade', settings: 'Ajustes', updates: 'Atualizações',
    completo: 'Completo', leve: 'Leve', realtime: 'Tempo real', balanced: 'Equilibrada', eco: 'Econômica', jogos: 'Jogos', trabalho: 'Trabalho e criação', geral: 'Uso geral',
    busca: 'Buscou um recurso', filtro: 'Filtrou recursos', expandir: 'Abriu "ver mais" nos recursos', fixar: 'Fixou um recurso', acao: 'Botão de um recurso', paleta: 'Abriu a busca (Ctrl K)', novidades: 'Reabriu as novidades', 'novidades-sozinha': 'Viu as novidades depois de atualizar', meteoros: 'Pediu chuva de meteoros', tour: 'Fez o tour',
    fireflies: 'Vagalumes', twinkle: 'Estrelas piscando', meteors: 'Estrelas cadentes', showers: 'Chuva de meteoros', cursor: 'Vagalumes curiosos', skyHour: 'Céu acompanha a hora', wallpaper: 'Papel de parede próprio', autoClean: 'Limpeza automática', reducedMotion: 'Sistema pede menos movimento',
    autostart: 'Abre com o Windows', tray: 'Fica na bandeja', autoSession: 'Sessão automática', onlineCovers: 'Capas online',
    instalador: 'Instalador do Windows', appimage: 'AppImage', deb: 'Pacote .deb', win32: 'Windows', linux: 'Linux', darwin: 'macOS'
  };
  const nice = (items, fmt) => (items || []).map((i) => ({ key: fmt ? fmt(i.key) : (LABEL[i.key] || i.key), n: i.n }));
  const minutes = (items) => (items || []).map((i) => ({ key: LABEL[i.key] || i.key, n: Math.round(i.n / 60) }));
  async function loadTelemetry() {
    const t = await api('telemetria?dias=' + $('dias').value);
    const max = Math.max(1, ...t.activeByDay.map((d) => d.n));
    const card = (title, items, note) => '<div class="card"><h3>' + esc(title) + '</h3>' + (note ? '<p class="muted small">' + esc(note) + '</p>' : '') + bars(items) + '</div>';
    const group = (title, cards) => '<h2 class="group">' + esc(title) + '</h2><div class="cols">' + cards.join('') + '</div>';
    const numbers = (t.numbers || []).length
      ? '<div class="card wide"><h3>Números do dia (entre os resumos diários do período)</h3><table class="nums"><thead><tr><th>Medida</th><th>Mediana</th><th>9 em cada 10 até</th><th>Resumos</th></tr></thead><tbody>'
        + t.numbers.map((m) => '<tr><td>' + esc(m.key) + '</td><td>' + esc(String(m.median).replace('.', ',')) + '</td><td>' + esc(String(m.p90).replace('.', ',')) + '</td><td>' + esc(m.n) + '</td></tr>').join('') + '</tbody></table></div>'
      : '';
    $('telemetry').innerHTML = '<div class="card"><h3>PCs ativos por dia · ' + esc(t.installs) + ' PC(s) e ' + esc(t.reports || 0) + ' resumo(s) diário(s) no período</h3><div class="days">' + t.activeByDay.map((d) => '<i title="' + esc(d.day + ': ' + d.n) + '" data-h="' + Math.max(3, (d.n / max) * 100) + '"></i>').join('') + '</div></div>'
      + group('Os PCs', [card('Versões', t.versions), card('Sistema', nice(t.platforms)), card('Como instalou', nice(t.channels)), card('Idioma', t.locales), card('Processador', t.cpus), card('Modelo do processador', t.cpuModels), card('Threads', t.cores), card('Memória', t.ram), card('Placa de vídeo', t.gpus), card('Modelo da placa de vídeo', t.gpuModels), card('Sensores', t.sensors)])
      + group('Monitores', [card('Quantos monitores', t.monitors), card('Resolução', t.resolutions), card('Taxa de atualização', t.refresh), card('Escala do Windows', t.scales)])
      + group('Como o Nexo está configurado', [card('Efeitos visuais', nice(t.effects)), card('Cor de destaque', t.accents), card('Quantidade no céu', t.skyDensity), card('Céu e aparência ligados', nice(t.skyFlags)), card('Perfil de uso', nice(t.profiles)), card('Ritmo das leituras', nice(t.liveRates)), card('Opções do app ligadas', nice(t.appFlags)), card('Jogos por loja (soma)', t.stores)])
      + group('O que limita os PCs', [card('Causa nos minutos com carga', nice(t.limiter, (key) => LIMITER[key] || key), 'Somando os PCs: GPU "no limite" só conta com a placa em clock alto; ocupada mas devagar aparece separada.'),
        card('Causa nas sessões de jogo', nice(t.sessionLimiter, (key) => LIMITER[key] || key), 'O veredito de cada sessão gravada (com PresentMon, quem segurou os quadros decide).')])
      + group('Imunidade dos PCs', [card('Avisos por área (PCs)', nice(t.imunidade, (key) => IMUNIDADE[key] || key), 'Cada PC conta uma vez por área no período. Só a área e a gravidade chegam aqui.'),
        card('Os urgentes (PCs)', nice(t.imunidadeUrgente, (key) => IMUNIDADE[key] || key))])
      + group('Uso', [card('Telas mais abertas', nice(t.views)), card('Tempo em foco por tela (minutos)', minutes(t.viewTime)), card('Recursos usados', t.features), card('Botões dos cartões de recurso', t.actions), card('Atalhos e extras', nice(t.ui))])
      + (numbers ? group('Desempenho e saúde', [numbers]) : '')
      + group('Diagnóstico do app', [
        card('Ações internas que mais falham', t.ipcFails, 'Canal IPC e quantas falhas (muitas são esperadas, como recusar o UAC).'),
        card('Ações internas mais lentas (ms, média)', t.ipcSlow), card('Pior tempo de cada ação (ms)', t.ipcMax),
        card('Quedas, travadas e erros', t.events, 'telaFechou, gpuCaiu, processoCaiu, janelaTravou e erros por origem.'),
        card('Cartões que ficam sem dado', t.featsEmpty, 'Quantos PCs viram o cartão vazio no dia: dado que falta ou leitura que não funciona ali.'),
        card('Cartões cujo cálculo quebrou', t.featsCrashed), card('Fontes de dados que falham', t.sourceFails), card('Fontes mais lentas (ms, média)', t.sourceSlow)])
      + group('Instalações', [card('Tempo de uso do Nexo', t.ageDays), card('De qual versão atualizou', t.updatedFrom)]);
    // A política de segurança do painel não aceita style="" no HTML: tamanhos entram pelo JavaScript.
    $('telemetry').querySelectorAll('[data-w]').forEach((el) => { el.style.width = el.dataset.w + '%'; });
    $('telemetry').querySelectorAll('[data-h]').forEach((el) => { el.style.height = el.dataset.h + '%'; });
  }

  async function loadTeam() {
    const t = await api('equipe');
    $('team').innerHTML = t.owners.map((email) => '<li><strong>' + esc(email) + '</strong><div class="chips"><span class="chip corrigido">dono</span></div></li>').join('')
      + t.members.map((m) => '<li><strong>' + esc(m.email) + '</strong><div class="chips"><span class="chip">' + esc(m.role) + '</span><span class="chip">adicionado por ' + esc(m.added_by) + ' em ' + esc(when(m.added_at)) + '</span></div><div class="row"><button type="button" class="ghost" data-remove="' + esc(m.email) + '">Tirar da equipe</button></div></li>').join('');
    await loadClaude();
    const k = await api('chaves');
    $('keys').innerHTML = k.keys.length ? k.keys.map((key) => '<li><strong>' + esc(key.label) + '</strong><div class="chips"><span class="chip ' + (key.revoked ? 'ignorado' : 'corrigido') + '">' + (key.revoked ? 'revogada' : 'ativa') + '</span><span class="chip">criada em ' + esc(when(key.created_at)) + '</span><span class="chip">último uso ' + esc(when(key.last_used)) + '</span></div>' + (key.revoked ? '' : '<div class="row"><button type="button" class="danger" data-revoke="' + esc(key.id) + '">Revogar</button></div>') + '</li>').join('') : '<li class="muted">Nenhuma chave criada.</li>';
  }
  const ACTS = { corrigido: 'Marcou como corrigido', aberto: 'Reabriu', reaberto: 'Marcou como reaberto', ignorado: 'Ignorou' };
  async function loadClaude() {
    $('mcp-url').textContent = location.origin + '/mcp';
    const c = await api('claude');
    $('claude-conns').innerHTML = c.conexoes.length ? c.conexoes.map((x) => '<li><strong>' + esc(x.cliente) + ' · autorizado por ' + esc(x.autorizadoPor) + '</strong><div class="chips"><span class="chip ' + (x.estado === 'ativa' ? 'corrigido' : 'ignorado') + '">' + esc(x.estado || (x.revogada ? 'revogada' : 'ativa')) + '</span><span class="chip">desde ' + esc(when(x.criadoEm)) + '</span><span class="chip">último uso ' + esc(when(x.ultimoUso)) + '</span><span class="chip">' + esc(x.chamadasHoje) + ' chamada(s) hoje</span></div>' + (x.estado !== 'ativa' ? '' : '<div class="row"><button type="button" class="danger" data-claude-revoke="' + esc(x.id) + '">Revogar</button></div>') + '</li>').join('') : '<li class="muted">Nenhuma conexão ainda.</li>';
    $('claude-acts').innerHTML = c.acoes.length ? c.acoes.map((a) => {
      const after = a.depois || {};
      const verb = (ACTS[after.status] || 'Mudou') + (after.status === 'corrigido' && after.fixed_in ? ' na ' + after.fixed_in : '');
      return '<li><strong>' + esc(verb) + ': ' + esc(a.mensagem || a.alvo) + '</strong><div class="chips"><span class="chip">' + esc(when(a.em)) + '</span>' + (after.note ? '<span class="chip">nota: ' + esc(after.note) + '</span>' : '') + '<span class="chip">antes: ' + esc((a.antes && a.antes.status) || '--') + '</span></div></li>';
    }).join('') : '<li class="muted">O Claude ainda não mudou nada.</li>';
  }
  $('mcp-copy').onclick = () => navigator.clipboard.writeText($('mcp-url').textContent).then(() => { $('mcp-copy').textContent = 'Copiado'; });
  $('team-add').onclick = async () => { try { await api('equipe', { method: 'POST', body: JSON.stringify({ email: $('team-email').value.trim(), role: $('team-role').value }) }); $('team-email').value = ''; await loadTeam(); } catch (error) { alert(error.message); } };
  $('key-add').onclick = async () => {
    try {
      const created = await api('chaves', { method: 'POST', body: JSON.stringify({ label: $('key-label').value.trim() }) });
      $('key-new').innerHTML = '<p><strong>Copie agora: esta chave não aparece de novo.</strong></p><pre id="key-text"></pre><button type="button" id="key-copy">Copiar chave</button>';
      $('key-text').textContent = created.key;
      $('key-copy').onclick = () => navigator.clipboard.writeText(created.key).then(() => { $('key-copy').textContent = 'Copiada'; });
      $('key-label').value = '';
      await loadTeam();
    } catch (error) { alert(error.message); }
  };
  $('tab-equipe').onclick = async (event) => {
    const remove = event.target.closest('[data-remove]');
    const revoke = event.target.closest('[data-revoke]');
    try {
      if (remove && confirm('Tirar ' + remove.dataset.remove + ' da equipe?')) { await api('equipe/remover', { method: 'POST', body: JSON.stringify({ email: remove.dataset.remove }) }); await loadTeam(); }
      if (revoke && confirm('Revogar esta chave? A rotina que usa ela para de funcionar.')) { await api('chaves/revogar', { method: 'POST', body: JSON.stringify({ id: revoke.dataset.revoke }) }); await loadTeam(); }
      const claudeRevoke = event.target.closest('[data-claude-revoke]');
      if (claudeRevoke && confirm('Revogar esta conexão do Claude? Ele para de acessar o painel na hora.')) { await api('claude/revogar', { method: 'POST', body: JSON.stringify({ id: claudeRevoke.dataset.claudeRevoke }) }); await loadClaude(); }
    } catch (error) { alert(error.message); }
  };

  document.querySelectorAll('[data-tab]').forEach((button) => { button.onclick = () => {
    document.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b === button)));
    for (const name of ['geral', 'erros', 'usuarios', 'versoes', 'telemetria', 'equipe']) $('tab-' + name).hidden = button.dataset.tab !== name;
    if (button.dataset.tab === 'versoes') loadVersions().catch((error) => alert(error.message));
    if (button.dataset.tab === 'telemetria') loadTelemetry();
    if (button.dataset.tab === 'equipe') loadTeam().catch((error) => alert(error.message));
  }; });
  $('errors').onclick = (event) => { const li = event.target.closest('li[data-sig]'); if (li) showDetail(li.dataset.sig); };
  $('errors').onkeydown = (event) => { const li = event.target.closest('li[data-sig]'); if (li && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); showDetail(li.dataset.sig); } };
  const goToError = (li) => { if (!li) return; document.querySelector('[data-tab="erros"]').click(); showDetail(li.dataset.go); };
  $('geral-errors').onclick = (event) => goToError(event.target.closest('li[data-go]'));
  $('geral-errors').onkeydown = (event) => { if (event.key === 'Enter') goToError(event.target.closest('li[data-go]')); };
  $('regressions').onclick = (event) => goToError(event.target.closest('li[data-go]'));
  $('refresh').onclick = () => { summary().then(loadErrors).then(loadOverviewExtras).catch(() => {}); };
  $('status').onchange = loadErrors;
  $('avisos').onchange = () => { if (!$('avisos').checked) vigiaFilter = null; loadErrors().then(loadVigias).catch(() => {}); };
  $('vigias-clear').onclick = () => { vigiaFilter = null; loadErrors().then(loadVigias).catch(() => {}); };
  $('busca').oninput = renderErrors;
  $('dias').onchange = loadTelemetry;
  $('logout').onclick = async () => { await api('sair', { method: 'POST' }).catch(() => {}); location.reload(); };
  summary().then(loadErrors).then(loadOverviewExtras).catch(() => {});
  loadVigias().catch(() => {});
})();
`;
