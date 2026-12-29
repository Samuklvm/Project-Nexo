/* Núcleo: utilitários globais, barramento de eventos, estado compartilhado e atividades. */
const desktopBridge = window.nexoDesktop;

/*
 * Detecção de erros da interface (vão para o registro local; com "relatórios de erro" ligados, os erros e os avisos
 * vão para o criador). Os avisos levam o nome do vigia (context.vigia); os vigias de "funcionando estranho" ficam em
 * src/watchers.js. Pega mais que erro não tratado:
 *  - erros e promessas rejeitadas sem tratamento (com o stack);
 *  - console.error / console.warn do próprio app (ex.: um cartão de recurso que quebrou);
 *  - imagem, script ou folha de estilo do app que não carregou;
 *  - violação da política de segurança (CSP) — sinal de bug ou de algo tentando injetar conteúdo;
 *  - tela travada (tarefa longa de 2 s ou mais) e memória da tela perto do limite.
 * Mesma mensagem não repete na mesma abertura; no máximo 60 relatos por abertura. Nada digitado pela pessoa vai junto.
 */
(function watchErrors() {
  let sent = 0;
  const seen = new Set();
  const report = (message, stack, level = 'erro', extra = {}) => {
    if (sent >= 60 || !message) return;
    const key = `${level}|${String(message).slice(0, 160)}|${String(stack || '').split('\n')[1] || ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    sent += 1;
    try { desktopBridge?.reportError?.({ level, message: String(message).slice(0, 600), stack: String(stack || '').slice(0, 4000), context: { tela: window.Nexo?.state?.view || null, ...extra } }); } catch { /* o registro nunca derruba a tela */ }
  };
  window.addEventListener('error', (event) => {
    // Recurso que não carregou (img/script/link): o alvo é o elemento, não a janela.
    const { target } = event;
    if (target && target !== window && target.tagName) {
      const url = String(target.src || target.href || '');
      if (/^(blob:|data:|https?:)/.test(url) && target.tagName === 'IMG') return; // capas e fotos da internet: falha comum, não é bug
      // Só o tipo e a extensão: o nome de uma capa é o nome do jogo (e às vezes o caminho do .exe, com o usuário).
      const tag = target.tagName.toLowerCase();
      const ext = (/\.([a-z0-9]{1,5})$/i.exec(url.split(/[?#]/)[0]) || [])[0] || '(sem extensão)';
      report(`Arquivo do app não carregou: <${tag}> ${ext}`, '', 'aviso', { recurso: tag, vigia: 'arquivo-nao-carregou' });
      return;
    }
    report(event.message || event.error?.message, event.error?.stack || (event.filename ? `${event.filename}:${event.lineno}:${event.colno}` : ''));
  }, true);
  window.addEventListener('unhandledrejection', (event) => report(event.reason?.message || String(event.reason), event.reason?.stack));
  document.addEventListener('securitypolicyviolation', (event) => report(`Bloqueado pela política de segurança: ${event.violatedDirective} (${String(event.blockedURI || 'inline').slice(0, 80)})`, '', 'erro', { diretiva: event.violatedDirective }));
  for (const [method, level] of [['error', 'erro'], ['warn', 'aviso']]) {
    const original = console[method].bind(console);
    console[method] = (...args) => {
      original(...args);
      try {
        const error = args.find((arg) => arg instanceof Error);
        const text = args.map((arg) => (arg instanceof Error ? `${arg.name}: ${arg.message}` : typeof arg === 'string' ? arg : '')).filter(Boolean).join(' ').slice(0, 600);
        report(text || error?.message, error?.stack, level, { via: `console.${method}`, ...(level === 'aviso' ? { vigia: 'console-aviso' } : {}) });
      } catch { /* nunca quebra o console */ }
    };
  }
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) if (entry.duration >= 2000) report(`A tela travou por ${(entry.duration / 1000).toFixed(1)} s`, '', 'aviso', { ms: Math.round(entry.duration), vigia: 'tela-travada' });
    }).observe({ type: 'longtask', buffered: false });
  } catch { /* sem longtask */ }
  setInterval(() => {
    const { memory } = performance;
    if (memory?.jsHeapSizeLimit && memory.usedJSHeapSize / memory.jsHeapSizeLimit >= 0.85) report('A memória da tela passou de 85% do limite', '', 'aviso', { usadoMB: Math.round(memory.usedJSHeapSize / 1048576), vigia: 'memoria-da-tela' });
  }, 5 * 60000);
  // Trilha: cada troca de tela vai para o processo principal (só o nome da tela).
  setTimeout(() => window.Nexo?.on?.('view', (name) => { try { desktopBridge?.crumb?.('tela', name); } catch { /* sem ponte */ } }), 0);
})();
/*
 * Estilos dinâmicos sem 'unsafe-inline' na política de segurança: o HTML gerado pelo app usa data-css="prop: valor; …"
 * e isto aplica pelo CSSOM (que a política permite), logo que o elemento entra na página — antes de a tela ser pintada.
 */
(function dynamicStyles() {
  const apply = (element) => {
    const text = element.getAttribute('data-css');
    if (text === null) return;
    element.removeAttribute('data-css');
    for (const part of text.split(';')) {
      const colon = part.indexOf(':');
      if (colon > 0) element.style.setProperty(part.slice(0, colon).trim(), part.slice(colon + 1).trim());
    }
  };
  const scan = (node) => { if (node.nodeType !== 1) { return; } apply(node); node.querySelectorAll('[data-css]').forEach(apply); };
  new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'attributes') apply(record.target);
      else record.addedNodes.forEach(scan);
    }
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-css'] });
  scan(document.documentElement);
})();
const Nexo = (window.Nexo = {
  state: { snapshot: null, sensors: null, processes: null, cleanup: null, power: null, view: 'home' },
  keys: {
    activity: 'nexo-activity',
    autoClean: 'nexo-auto-clean',
    autoCleanLastRun: 'nexo-auto-clean-last-run',
    history: 'nexo-performance-history',
    feedback: 'nexo-recommendation-feedback',
    brain: 'nexo-brain-v1',
    effects: 'nexo-effects',
    journal: 'nexo-journal-v1',
    journalArquivo: 'nexo-journal-arquivo-v1',
    profile: 'nexo-profile',
    sessions: 'nexo-sessions-v1',
    lab: 'nexo-lab-v1',
    cortexImported: 'nexo-cortex-imported-v1'
  },
  listeners: {},
  on(event, handler) {
    this.listeners[event] ??= [];
    this.listeners[event].push(handler);
  },
  emit(event, payload) { for (const handler of this.listeners[event] || []) { try { handler(payload); } catch (error) { console.error(error); } } }
});

/* Plataforma: Windows ou Linux. O agente do Electron diz qual; a prévia de desenvolvimento pode forçar. */
Nexo.platform = window.__nexoPlatform || (/Linux/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent) ? 'linux' : 'win32');
document.body.dataset.platform = Nexo.platform;
if (Nexo.platform === 'linux') window.NexoI18n?.apply(); // os textos que têm a versão do Linux

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

function readJSON(key, fallback) {
  try { const value = JSON.parse(localStorage.getItem(key)); return value ?? fallback; } catch { return fallback; }
}
function writeJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

function setText(id, value) {
  const element = document.getElementById(id);
  if (element) element.textContent = value;
}

/** Texto no plural certo do idioma: as chaves terminam em _one, _other (e _few, _many no russo). */
function plural(key, count, vars) {
  return window.NexoI18n?.tp(key, count, vars) ?? key;
}
/** Número com casas fixas, no formato do idioma: "4,2", "4.2". */
function numeroFixo(value, digits = 1) {
  return window.NexoI18n.fmtNumber(value, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
/** Diferença com sinal, no formato do idioma: "+4,2%", "-1.0%". */
function pctComSinal(value, digits = 1) {
  if (!Number.isFinite(value)) return '--';
  return `${value > 0 ? '+' : ''}${numeroFixo(value, digits)}%`;
}
/** "risco baixo", no idioma da tela (nivel: baixo, moderado, alto). */
function textoRisco(nivel) {
  return window.NexoI18n?.t(`common.risco.${nivel}`, String(nivel ?? '')) ?? nivel;
}
/**
 * A frase do consentimento do jeito que o motor confere: a tela mostra a frase no idioma da pessoa e ela digita essa (a
 * original, em português, também vale). Digitou outra coisa: vai como está, e o motor recusa.
 */
function fraseDoRisco(digitado) {
  const limpa = (texto) => String(texto ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toUpperCase();
  return limpa(digitado) === limpa(window.NexoI18n?.t('common.fraseRisco')) ? window.NexoLab.CONSENT_PHRASE : limpa(digitado);
}
/** "alta", "média"…: a confiança guardada nas medições (os nomes em português são os ids do motor). */
function textoConfianca(nivel) {
  const id = { alta: 'alta', 'média': 'media', baixa: 'baixa', nenhuma: 'nenhuma' }[nivel];
  return id ? window.NexoI18n.t(`common.confianca.${id}`) : String(nivel ?? '');
}
/**
 * Tabela de textos montada na abertura (listas de etapas, nomes de estado): refeita sozinha quando o idioma muda, para
 * quem guardou a tabela nunca mostrar o idioma antigo.
 */
function porIdioma(montar, molde) {
  return window.NexoI18n.porIdioma(montar, molde);
}

function setAppStatus(message) { setText('app-status-label', message); }

function setButtonBusy(button, busy, label) {
  if (!button) return;
  if (!button.dataset.idleText) button.dataset.idleText = button.textContent;
  button.disabled = busy;
  const key = button.dataset.i18n;
  // Botão com ícone: só o rótulo muda (trocar o texto do botão inteiro apagava o ícone para sempre).
  const target = button.querySelector?.(':scope > svg') && button.querySelector(':scope > span');
  if (target) { target.textContent = busy ? label : (target.dataset.i18n && window.NexoI18n?.t(target.dataset.i18n)) || button.dataset.idleText.trim(); return; }
  button.textContent = busy ? label : (key && window.NexoI18n?.t(key)) || button.dataset.idleText;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
}

function formatBytes(bytes) { return window.NexoI18n.fmtBytes(bytes); }

function formatUptime(seconds) {
  const totalMinutes = Math.max(0, Math.floor((Number(seconds) || 0) / 60));
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  const parte = (n, unit) => window.NexoI18n.fmtNumber(n, { style: 'unit', unit, unitDisplay: 'short' });
  if (days) return `${parte(days, 'day')} ${parte(hours, 'hour')}`;
  if (hours) return `${parte(hours, 'hour')} ${parte(minutes, 'minute')}`;
  return parte(minutes, 'minute');
}

function formatRelative(timestamp, now = Date.now()) {
  const minutes = Math.max(0, Math.round((now - timestamp) / 60000));
  return window.NexoI18n.fmtRelative(-minutes * 60000, 'short');
}

let toastTimer;
/** Mostra uma mensagem rápida. `action` ({ label, run }) adiciona um botão, como "Desfazer". */
function showToast(message, action = null) {
  const toast = document.getElementById('toast');
  if (!toast) return;
  toast.replaceChildren();
  const text = document.createElement('span');
  text.textContent = message;
  toast.append(text);
  if (action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'toast-action';
    button.textContent = action.label;
    button.addEventListener('click', () => { toast.classList.remove('visible'); action.run(); });
    toast.append(button);
  }
  toast.classList.toggle('interactive', Boolean(action));
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), action ? 9000 : 3600);
}

function iconUse(id) { return `<svg aria-hidden="true"><use href="#${id}"/></svg>`; }

/* ---------- Atividades (as últimas 20 ações, só neste PC) ---------- */
/** Cada atividade guarda o tipo (nome fixo, o mesmo da telemetria); o título sai no idioma da tela. Registro antigo só tem o título. */
const tipoDeAtividade = (entry) => entry.tipo || String(entry.title).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const tituloDeAtividade = (entry) => window.NexoI18n.t(`common.atividade.tipo.${tipoDeAtividade(entry)}`, String(entry.title));
/** As atividades guardadas, com o tipo e o título no idioma da tela. */
Nexo.atividades = () => { const list = readJSON(Nexo.keys.activity, []); return (Array.isArray(list) ? list : []).filter((a) => a && typeof a.title === 'string').map((a) => ({ ...a, tipo: tipoDeAtividade(a), title: tituloDeAtividade(a) })); };
/** tipo: um dos nomes de common.atividade.tipo.* (o teste confere). */
function recordActivity(tipo, detail) {
  const title = tituloDeAtividade({ tipo, title: tipo });
  const entries = readJSON(Nexo.keys.activity, []);
  const list = Array.isArray(entries) ? entries : [];
  const [last] = list;
  // Repetições seguidas (ex.: a mesma análise sem achados) viram uma linha só, com contador.
  if (last && tipoDeAtividade(last) === tipo && last.detail === String(detail) && Date.now() - last.timestamp < 12 * 3600e3) { last.timestamp = Date.now(); last.count = (Number(last.count) || 1) + 1; }
  else list.unshift({ tipo, title, detail: String(detail), timestamp: Date.now() });
  if (!writeJSON(Nexo.keys.activity, list.slice(0, 20))) showToast(window.NexoI18n.t('common.atividade.soNestaSessao'));
  renderActivity(list.slice(0, 20));
}

/** Desenha a lista de atividades recentes, juntando repetições seguidas numa linha só. */
function renderActivity(entries = readJSON(Nexo.keys.activity, [])) {
  const list = document.getElementById('activity-list');
  if (!list) return;
  const valid = (Array.isArray(entries) ? entries : []).filter((entry) => entry && typeof entry.title === 'string' && Number.isFinite(entry.timestamp))
    .reduce((acc, entry) => { const prev = acc[acc.length - 1]; if (prev && prev.title === entry.title && prev.detail === entry.detail) { prev.count = (prev.count || 1) + (Number(entry.count) || 1); } else { acc.push({ ...entry }); } return acc; }, []).slice(0, 20);
  const others = document.getElementById('activity-others');
  if (others) others.hidden = !valid.length; // sem nada para listar, um painel vazio a menos na tela
  list.replaceChildren(...valid.map((entry) => {
    const item = document.createElement('li');
    const label = document.createElement('strong');
    const meta = document.createElement('span');
    label.textContent = tituloDeAtividade(entry);
    const when = window.NexoI18n.fmtDate(entry.timestamp, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const repeated = entry.count > 1 ? ` · ${plural('common.atividade.vezes', entry.count)}` : '';
    meta.textContent = `${when} · ${entry.detail || ''}${repeated}`;
    item.append(label, meta);
    return item;
  }));
}

/* ---------- Diário de alterações (módulo puro em src/journal.js) ---------- */
Nexo.journal = NexoJournal.create({
  get: () => readJSON(Nexo.keys.journal, []),
  set: (entries) => { if (!writeJSON(Nexo.keys.journal, entries)) showToast(window.NexoI18n.t('common.atividade.diarioNaoSalvo')); },
  getArquivo: () => readJSON(Nexo.keys.journalArquivo, null),
  setArquivo: (total) => writeJSON(Nexo.keys.journalArquivo, total)
});
/* O Cortex pesa os ajustes que o Diário mostra mexidos: cada registro (e cada reversão) vai também para a memória dele.
   Mandou e esqueceu: sem ponte, ou com erro nela, o Diário continua igual. */
{
  const text = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');
  const toCortex = (entry, status) => {
    if (!entry) return;
    try {
      const before = entry.before && typeof entry.before === 'object' ? entry.before : {};
      const after = entry.after && typeof entry.after === 'object' ? entry.after : {};
      const sent = desktopBridge?.cortexEvent?.({ kind: 'diario', at: Date.now(), data: {
        actionId: text(entry.actionId, 40), title: text(entry.title, 160), detail: text(entry.detail, 400), status,
        id: text(before.id, 60) || null, titles: Array.isArray(after.titles) ? after.titles.slice(0, 40).map((t) => text(t, 120)) : []
      } });
      if (sent && typeof sent.catch === 'function') sent.catch(() => {});
    } catch { /* a ponte do Cortex nunca atrapalha o Diário */ }
  };
  const { record, markReverted } = Nexo.journal;
  Nexo.journal.record = (input) => { const entry = record(input); toCortex(entry, entry && entry.status); return entry; };
  Nexo.journal.markReverted = (id, note, now) => { const entry = markReverted(id, note, now); toCortex(entry, 'reverted'); return entry; };
}
