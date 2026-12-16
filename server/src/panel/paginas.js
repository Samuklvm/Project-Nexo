/* Páginas do painel do criador: a de entrada trancada e o HTML do painel (o CSS e o JS vêm em arquivos próprios). */

const escape = (value) => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

export const PANEL_LOCKED = (message) => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Painel do Nexo</title><link rel="stylesheet" href="/painel/app.css"></head>
<body class="locked"><main><h1>Painel do Nexo</h1><p>${escape(message)}</p></main></body></html>`;

export const PANEL_HTML = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Painel do Nexo</title><link rel="stylesheet" href="/painel/app.css"></head>
<body>
<div class="wall" aria-hidden="true"></div>
<header class="top">
  <div class="brand"><svg class="mark" viewBox="0 0 48 48" aria-hidden="true"><defs><linearGradient id="mk" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5ad7ff"/><stop offset="1" stop-color="#9b7bff"/></linearGradient></defs><circle cx="24" cy="24" r="22" fill="none" stroke="url(#mk)" stroke-opacity=".5"/><path d="M24 6 L28 20 L42 24 L28 28 L24 42 L20 28 L6 24 L20 20 Z" fill="url(#mk)"/></svg>
    <div><span class="badge">PAINEL DO CRIADOR</span><h1>Nexo Device Care</h1><p class="muted" id="who">Carregando…</p></div></div>
  <div class="top-actions"><span class="pill" id="updated">--</span><button id="refresh" type="button" class="ghost">Atualizar</button><button id="logout" type="button" class="ghost">Sair</button></div>
</header>
<section class="tiles" id="tiles" aria-live="polite"></section>
<nav class="tabs" role="tablist" aria-label="Seções do painel">
  <button type="button" role="tab" data-tab="geral" aria-selected="true">Visão geral</button>
  <button type="button" role="tab" data-tab="erros" aria-selected="false">Erros</button>
  <button type="button" role="tab" data-tab="usuarios" aria-selected="false">Usuários</button>
  <button type="button" role="tab" data-tab="versoes" aria-selected="false">Versões</button>
  <button type="button" role="tab" data-tab="telemetria" aria-selected="false">Telemetria</button>
  <button type="button" role="tab" data-tab="frota" aria-selected="false">Frota e sync</button>
  <button type="button" role="tab" data-tab="triagem" aria-selected="false">Triagem</button>
  <button type="button" role="tab" data-tab="flags" aria-selected="false">Flags e canário</button>
  <button type="button" role="tab" data-tab="equipe" aria-selected="false" hidden>Equipe e acessos</button>
  <button type="button" role="tab" data-tab="auditoria" aria-selected="false" id="tab-btn-auditoria" hidden>Auditoria</button>
</nav>
<section id="tab-geral" role="tabpanel">
  <div class="cols">
    <div class="card wide"><h3>PCs novos por dia <span class="muted small">(últimos 30 dias, contagem exata)</span></h3><div class="days tall" id="new-days"></div><p class="muted small" id="new-note"></p></div>
    <div class="card span2"><h3>O que mais limita os PCs</h3><p class="muted small">Minutos com carga por causa (últimos 30 dias). "GPU no limite" só conta com a placa em clock alto.</p><div id="geral-limiter"></div></div>
    <div class="card"><h3>Versões em uso <span class="muted small">(7 dias)</span></h3><div id="geral-versions"></div></div>
    <div class="card"><h3>Erros que mais precisam de atenção</h3><ul class="list compact" id="geral-errors"></ul></div>
  </div>
</section>
<section id="tab-erros" role="tabpanel" hidden>
  <div class="card vigias-card"><h3>Vigias <span class="muted small">avisos de coisas funcionando de forma estranha, por tipo · últimos 7 dias</span></h3><div class="vigias" id="vigias" role="list"></div><p class="muted small" id="vigias-hint" hidden>Filtrando a lista (todo o histórico) pelo vigia escolhido. <button type="button" class="lnk" id="vigias-clear">Mostrar tudo</button></p></div>
  <div class="filters"><label class="sr" for="status">Situação</label><select id="status"><option value="">Abertos e reabertos primeiro (todos)</option><option value="aberto">Só abertos</option><option value="reaberto">Só reabertos</option><option value="corrigido">Corrigidos</option><option value="ignorado">Ignorados</option></select>
  <label class="check"><input type="checkbox" id="avisos"> Incluir avisos</label><label class="sr" for="busca">Filtrar</label><input id="busca" type="search" placeholder="Filtrar pela mensagem"></div>
  <div class="split"><ul class="list" id="errors"></ul><aside class="detail" id="detail"><p class="muted">Escolha um erro para ver os detalhes, a trilha do que aconteceu antes, quem avisar e marcar como corrigido.</p></aside></div>
</section>
<section id="tab-usuarios" role="tabpanel" hidden>
  <p class="count-start" id="count-start" hidden></p>
  <div class="funnel" id="funnel" aria-label="Funil de usuários"></div>
  <div class="side" id="funnel-side"></div>
  <div class="cols users">
    <div class="card span2"><h3>PCs ativos por dia <span class="muted small">(últimos 30 dias)</span></h3><div class="days tall duo" id="active-days"></div><p class="legend small"><span class="key a"></span>ativos no dia <span class="key n"></span>novos no dia</p></div>
    <div class="card"><h3>Quantos voltam</h3><p class="muted small">Dos PCs que chegaram há pelo menos esse tempo, quantos abriram o Nexo de novo depois dele.</p><div class="rings" id="rings"></div></div>
    <div class="card wide"><h3>Últimos PCs <span class="muted small">(nada aqui identifica o PC)</span></h3><div class="table-wrap"><table class="nums" id="pcs-recent"><thead><tr><th>Primeira vez</th><th>Versão</th><th>Sistema</th><th>Dias com o app aberto</th><th>Reinstalou</th><th>Última vez</th></tr></thead><tbody></tbody></table></div>
      <p class="muted small">Contagem por PC: um código embaralhado do PC (reinstalar no mesmo PC não conta de novo), uma vez por dia, ligado por padrão e desligável no app. "Usuário real" = abriu o Nexo em 2 dias diferentes ou mais.</p></div>
  </div>
</section>
<section id="tab-versoes" role="tabpanel" hidden>
  <div class="card wide versions-card"><h3>Saúde de cada versão <span class="muted small">(últimos 7 dias)</span></h3>
    <p class="muted small">"Sem erro" é aproximado (≈): instalações que mandaram erro ÷ PCs ativos na versão. O servidor não liga o PC à instalação de propósito. <strong class="reg-inline">REGRESSÃO</strong> = erro aberto que só aparece na versão mais nova.</p>
    <div class="table-wrap"><table class="versions" id="versions"><thead><tr><th>Versão</th><th>PCs ativos (7 dias)</th><th>PCs desde que saiu</th><th>≈ Sem erro</th><th>Erros abertos</th></tr></thead><tbody></tbody></table></div>
    <ul class="list compact" id="regressions"></ul></div>
</section>
<section id="tab-telemetria" role="tabpanel" hidden>
  <div class="filters"><label class="sr" for="dias">Período</label><select id="dias"><option value="7">Últimos 7 dias</option><option value="30" selected>Últimos 30 dias</option><option value="90">Últimos 90 dias</option></select></div>
  <div id="telemetry"></div>
</section>
<section id="tab-equipe" role="tabpanel" hidden>
  <div class="cols">
    <div class="card"><h3>Equipe do painel</h3><p class="muted">Colaborador vê tudo e marca erros como corrigidos. Leitura só vê, sem os e-mails dos usuários. Só o dono adiciona e tira pessoas.</p>
      <ul class="list" id="team"></ul>
      <div class="row"><label class="sr" for="team-email">E-mail</label><input type="text" id="team-email" placeholder="e-mail Google da pessoa"><label class="sr" for="team-role">Papel</label><select id="team-role"><option value="colaborador">Colaborador</option><option value="leitura">Leitura</option></select><button type="button" id="team-add">Adicionar</button></div>
      <p class="muted">A pessoa entra pelo Nexo dela (Ajustes &gt; Painel do criador), logada com esse e-mail.</p></div>
    <div class="card"><h3>Chaves de acesso para ferramentas</h3><p class="muted">Só leitura dos erros, sem e-mails de usuários. Servem para a rotina que copia os erros abertos para o repositório privado. A chave aparece uma vez só.</p>
      <ul class="list" id="keys"></ul>
      <div class="row"><label class="sr" for="key-label">Nome da chave</label><input type="text" id="key-label" placeholder="Nome (ex.: relatórios no GitHub)"><button type="button" id="key-add">Criar chave</button></div>
      <div id="key-new"></div></div>
  </div>
  <div class="cols claude-cols">
    <div class="card claude"><h3><span class="spark" aria-hidden="true">✦</span> Conexões do Claude</h3><p class="muted">O Claude lê métricas, telemetria e erros e marca erros, sem nunca ver e-mails. Para conectar: no Claude, Configurações &gt; Conectores &gt; Adicionar conector personalizado, com o endereço abaixo; depois, autorize com este painel aberto.</p>
      <div class="row"><code id="mcp-url"></code><button type="button" class="ghost" id="mcp-copy">Copiar</button></div>
      <ul class="list compact" id="claude-conns"></ul></div>
    <div class="card claude"><h3><span class="spark" aria-hidden="true">✦</span> O que o Claude fez</h3><p class="muted">Cada mudança feita pelo Claude, da mais nova à mais velha.</p>
      <ul class="list compact" id="claude-acts"></ul></div>
  </div>
</section>
<section id="tab-frota" role="tabpanel" hidden>
  <section class="tiles" id="fleet-tiles" aria-live="polite"></section>
  <div class="cols">
    <div class="card"><h3>Sem erro por versão <span class="muted small">(crash-free, 7 dias: PCs sem erro ÷ PCs ativos)</span></h3><div class="table-wrap"><table class="nums" id="fleet-versions"><thead><tr><th>Versão</th><th>PCs ativos</th><th>Com erro</th><th>Sem erro</th></tr></thead><tbody></tbody></table></div></div>
    <div class="card span2"><h3>Hardware da frota <span class="muted small">(telemetria anônima, 30 dias)</span></h3><div class="hw-grid" id="fleet-hw"></div></div>
  </div>
  <h3 class="sec">Sync 2.0 <span class="muted small">(o servidor só vê envelopes cifrados)</span></h3>
  <section class="tiles" id="sync-tiles"></section>
  <div class="cols">
    <div class="card"><h3>Atraso de propagação</h3><div id="sync-prop"></div></div>
    <div class="card span2"><h3>Biblioteca Global de Métodos de Teste <span class="muted small">(mais decisivos)</span></h3><div id="sync-lib"></div></div>
  </div>
</section>
<section id="tab-triagem" role="tabpanel" hidden>
  <div class="filters"><label class="sr" for="tri-status">Situação</label><select id="tri-status"><option value="">Todos (regressões primeiro)</option><option value="aberto">Só abertos</option><option value="reaberto">Só reabertos</option><option value="corrigido">Corrigidos</option><option value="ignorado">Ignorados</option></select>
  <label class="check"><input type="checkbox" id="tri-avisos"> Incluir avisos</label><span class="pill" id="tri-sum">--</span></div>
  <p class="muted small">Cada erro por versão. <strong class="reg-inline">REGRESSÃO</strong> = corrigido numa versão e visto de novo numa versão igual ou mais nova. "Exportar para o Claude" copia um pacote em Markdown (sem e-mail) para colar no Claude Code.</p>
  <ul class="list" id="tri-list"></ul>
</section>
<section id="tab-flags" role="tabpanel" hidden>
  <div class="card wide"><h3>Feature flags e kill switches</h3><p class="muted small">O app pergunta a cada 15 min. Rollout em % é sorteado por PC (o mesmo PC sempre cai do mesmo lado). Desligar avisa no Discord/Slack, se configurados.</p>
    <div class="table-wrap"><table id="flags-list"><thead><tr><th>Chave</th><th>Estado</th><th>Rollout</th><th>Recorte</th><th>Mudou</th><th></th></tr></thead><tbody></tbody></table></div>
    <div class="row" id="flags-form" hidden><label class="sr" for="flag-key">Chave</label><input type="text" id="flag-key" placeholder="chave (ex.: cortex.autonomo)"><label class="check"><input type="checkbox" id="flag-enabled" checked> Ligada</label>
      <label class="sr" for="flag-rollout">Rollout</label><input type="number" id="flag-rollout" min="0" max="100" value="100" title="Rollout em %"><label class="sr" for="flag-min">Versão mínima</label><input type="text" id="flag-min" placeholder="versão mín."><label class="sr" for="flag-max">Versão máxima</label><input type="text" id="flag-max" placeholder="versão máx.">
      <label class="check"><input type="checkbox" id="flag-win"> Windows</label><label class="check"><input type="checkbox" id="flag-linux"> Linux</label><label class="sr" for="flag-note">Nota</label><input type="text" id="flag-note" placeholder="nota (opcional)"><button type="button" id="flag-save">Salvar</button></div></div>
  <div class="card wide"><h3>Rollout canário</h3><p class="muted small" id="canary-hint"></p>
    <ul class="list" id="canary-list"></ul>
    <div class="row" id="canary-form" hidden><label class="sr" for="canary-version">Versão</label><input type="text" id="canary-version" placeholder="versão nova (ex.: 0.11.17)"><button type="button" id="canary-start">Iniciar em 5%</button></div></div>
</section>
<section id="tab-auditoria" role="tabpanel" hidden>
  <div class="card wide"><h3>Auditoria <span class="muted small">(cada mudança feita no painel e pelo cron do canário · guardada por 1 ano)</span></h3>
    <div class="table-wrap"><table id="audit-list"><thead><tr><th>Quando</th><th>Quem</th><th>Ação</th><th>Alvo</th><th>Detalhe</th></tr></thead><tbody></tbody></table></div></div>
</section>
<footer class="foot muted small">Painel privado · dados anônimos de telemetria e relatórios de erro de quem aceitou mandar · nada aqui identifica PCs.</footer>
<script src="/painel/app.js"></script>
<script src="/painel/admin2.js"></script>
</body></html>`;
