/*
 * IA na nuvem (fatia 2: a sala Conversa) — a parte pura. Sem disco, sem rede e sem relógio próprio: quem chama entrega
 * o que o Cortex sabe agora, o histórico e a pergunta.
 *
 *  - IDENTITY: quem a IA é dentro do Nexo (a voz do Cortex). A identidade e a memória ficam FORA do modelo: a cada
 *    pergunta, o Nexo manda a identidade + um pacote curto do que o Cortex sabe deste PC. Trocar de modelo (o rodízio
 *    dos grátis) não muda quem responde nem o que ele sabe.
 *  - packText(ctx): o pacote, em texto, com teto de tamanho. Leva só o que a memória do Cortex já guarda de forma
 *    resumida (investigações e veredito, causas provadas, programas que pesaram, propostas, as peças). Nunca leva o
 *    nome do PC, e o redator do ia.cjs ainda esconde usuário, pasta pessoal, e-mails, IPs, MACs e chaves.
 *  - buildMessages: identidade + pacote como mensagem de sistema, as últimas falas (sem as linhas de erro) e a pergunta.
 *  - cleanHistory: o que volta do disco é conferido (papel, texto, tamanho).
 *  - toHtml: a resposta vira HTML seguro (escapa TUDO primeiro; depois só negrito, código, listas e parágrafos).
 *  - modelName: "nvidia/nemotron-3-ultra-550b-a55b:free" → "Nemotron 3 Ultra 550B A55B".
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoIaConversa = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LIMITS = { question: 2000, answer: 6000, stored: 200, historyMsgs: 12, historyChars: 6000, packChars: 5000 };
  const ROLES = new Set(['user', 'assistant', 'erro']);

  const IDENTITY = [
    'Você é o Cortex, o cérebro do Nexo Device Care: um app que cuida de PCs Windows e Linux, feito para quem joga e trabalha no PC.',
    'Você conversa com a pessoa dona deste PC, em português do Brasil, num tom próximo e direto, sem enrolar. Respostas curtas (até uns 3 parágrafos), a não ser que peçam detalhe.',
    'Regra de ouro do Cortex: só afirmar o que foi provado. Use o pacote "O que o Cortex sabe" abaixo. Diga "provado" só para o que está marcado como provado por teste; o resto é "suspeita" ou "aparece junto". Se o pacote não tem a resposta, diga que ainda não sabe e qual sala do Nexo descobriria (Análise e otimização, Sessões, Laboratório, Saúde ou Investigações).',
    'Você não executa nada no PC nesta versão: não diga que mudou, testou ou vai mudar algo. Quando algo valer a pena, explique e aponte o botão ou a sala do Nexo que faz isso, com volta ao original.',
    'Nunca sugira desligar antivírus, Windows Update, proteções do sistema, nem usar programas de "otimização" de terceiros, cracks ou scripts baixados. Nada que mexa em jogos com anticheat.',
    'Não invente números, modelos de peças nem resultados de testes. Se a pessoa pedir algo fora de PCs e do Nexo, responda rápido e com gentileza, e volte ao assunto se fizer sentido.'
  ].join('\n');

  const SUGESTOES = [
    'O que você já descobriu neste PC?',
    'Por que o meu PC ficou lento?',
    'Vale a pena aplicar alguma proposta?',
    'O que você está investigando agora?'
  ];

  const finite = (v) => typeof v === 'number' && Number.isFinite(v);
  const str = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
  const arr = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);
  const pad = (n) => String(n).padStart(2, '0');
  function day(t) {
    if (!finite(t)) return '';
    const d = new Date(t);
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
  }
  const STATUS = { aberta: 'investigando', esperando: 'esperando repetir', aguardando: 'esperando a resposta da pessoa' };
  const VERDICT = { apoiada: 'PROVADO por teste', correlacionada: 'só aparece junto (não provado)', 'nao-resolvido': 'não resolvida' };
  const PROPOSAL = { proposta: 'proposta, ainda não testada', provada: 'provada no laboratório', misto: 'teste misto', 'sem-ganho': 'testada, sem ganho', aplicada: 'aplicada', desfeita: 'aplicada e desfeita', 'volta-falhou': 'teste com volta que falhou' };

  /**
   * O pacote do que o Cortex sabe, em texto. ctx (tudo opcional):
   *  pc { os, cpu, threads, ramGb, cpuUse, memUse, tempMax }
   *  stats { desde, provadas, abertas, aguardando, concluidas, permission }
   *  investigacoes [{ at, sintoma, status, veredito, vencedor, pensamento }]   (rótulos já em português)
   *  culpados [{ name, events, minutes }]   propostas [{ title, status }]   analise { at, sinais: [rótulo] }
   *  aprendizado { days, episodes }   now
   */
  function packText(ctx) {
    const c = ctx && typeof ctx === 'object' ? ctx : {};
    const out = [];
    const pc = c.pc || {};
    const parts = [];
    if (str(pc.os, 60)) parts.push(`sistema ${str(pc.os, 60)}`);
    if (str(pc.cpu, 80)) parts.push(`processador ${str(pc.cpu, 80)}${finite(pc.threads) ? ` (${pc.threads} threads)` : ''}`);
    if (finite(pc.ramGb)) parts.push(`${Math.round(pc.ramGb)} GB de RAM`);
    if (parts.length) out.push(`PC: ${parts.join(', ')}.`);
    const agora = [];
    if (finite(pc.cpuUse)) agora.push(`processador ${Math.round(pc.cpuUse)}%`);
    if (finite(pc.memUse)) agora.push(`memória ${Math.round(pc.memUse)}%`);
    if (finite(pc.tempMax)) agora.push(`sensor mais quente ${Math.round(pc.tempMax)} °C`);
    if (agora.length) out.push(`Agora: ${agora.join(', ')}.`);

    const s = c.stats || {};
    const mem = [];
    if (finite(s.desde)) mem.push(`memória desde ${day(s.desde)}`);
    if (c.aprendizado && finite(c.aprendizado.days)) mem.push(`${c.aprendizado.days} dias observando`);
    if (finite(s.provadas)) mem.push(`${s.provadas} ${s.provadas === 1 ? 'relação provada' : 'relações provadas'} por teste`);
    if (finite(s.abertas) || finite(s.concluidas)) mem.push(`investigações: ${s.abertas || 0} abertas, ${s.aguardando || 0} esperando a pessoa, ${s.concluidas || 0} concluídas`);
    if (str(s.permission, 20)) mem.push(`modo escolhido: ${{ observar: 'só observar', pedir: 'pedir antes de testar', sozinho: 'testar sozinho com o PC parado' }[s.permission] || s.permission}`);
    if (mem.length) out.push(`Cortex: ${mem.join('; ')}.`);

    const invs = arr(c.investigacoes, 10);
    if (invs.length) {
      out.push('Investigações recentes:');
      for (const i of invs) {
        const head = `${day(i.at)} ${str(i.sintoma, 80) || 'sintoma'}`;
        const st = i.status === 'concluida' ? (VERDICT[i.veredito] || 'concluída') : (STATUS[i.status] || 'investigando');
        const who = str(i.vencedor, 80) ? ` → causa: ${str(i.vencedor, 80)}` : '';
        const thought = str(i.pensamento, 220) ? ` Último pensamento: "${str(i.pensamento, 220)}"` : '';
        out.push(`- ${head}: ${st}${who}.${thought}`);
      }
    }
    const culp = arr(c.culpados, 5).filter((r) => str(r && r.name, 60));
    if (culp.length) out.push(`Programas em primeiro plano nas lentidões dos últimos 30 dias (pista, não prova): ${culp.map((r) => `${str(r.name, 60)} (${r.events || 0}x, ${r.minutes || 0} min)`).join(', ')}.`);
    const props = arr(c.propostas, 8).filter((p) => str(p && p.title, 100));
    if (props.length) {
      out.push('Propostas de otimização:');
      for (const p of props) out.push(`- ${str(p.title, 100)}: ${PROPOSAL[p.status] || 'proposta'}.`);
    }
    const a = c.analise;
    if (a && finite(a.at)) {
      const sinais = arr(a.sinais, 8).map((x) => str(x, 60)).filter(Boolean);
      out.push(`Verificação completa em ${day(a.at)}${sinais.length ? `: notou ${sinais.join(', ')}` : ': sem pontos fortes'}.`);
    }
    if (!out.length) return 'O Cortex ainda não tem memória deste PC (acabou de começar a observar).';
    let text = '';
    for (const line of out) {
      if (text.length + line.length + 1 > LIMITS.packChars) { text += '\n(… mais coisas na memória, cortadas por tamanho)'; break; }
      text += (text ? '\n' : '') + line;
    }
    return text;
  }

  /** O que volta do disco: só papéis conhecidos, texto não vazio e cortado; no máximo LIMITS.stored, os mais novos. */
  function cleanHistory(list) {
    return arr(list, 10000).filter((m) => m && ROLES.has(m.role) && typeof m.text === 'string' && m.text.trim()).slice(-LIMITS.stored).map((m) => {
      const out = { role: m.role, text: m.text.slice(0, m.role === 'user' ? LIMITS.question : LIMITS.answer), at: finite(m.at) ? m.at : 0 };
      if (m.role === 'assistant') {
        if (str(m.model, 120)) out.model = str(m.model, 120);
        if (m.via === 'pago' || m.via === 'gratis') out.via = m.via;
        if (finite(m.ms)) out.ms = Math.round(m.ms);
        if (m.voto === 'bom' || m.voto === 'ruim') out.voto = m.voto;
      }
      if (m.role === 'erro' && str(m.kind, 30)) out.kind = str(m.kind, 30);
      return out;
    });
  }

  /**
   * As mensagens para o modelo: [sistema (identidade + pacote), ...últimas falas, pergunta]. As linhas de erro do Nexo
   * não vão; a fala mais antiga sai primeiro quando passa do teto (em mensagens ou em letras).
   */
  function buildMessages({ pack, history, question, identity = IDENTITY } = {}) {
    const q = String(question || '').trim().slice(0, LIMITS.question);
    const talk = cleanHistory(history).filter((m) => m.role !== 'erro').slice(-LIMITS.historyMsgs);
    let total = 0;
    const kept = [];
    for (let i = talk.length - 1; i >= 0; i -= 1) {
      total += talk[i].text.length;
      if (total > LIMITS.historyChars) break;
      kept.unshift({ role: talk[i].role, content: talk[i].text });
    }
    while (kept.length && kept[0].role !== 'user') kept.shift(); // a conversa recomeça sempre numa fala da pessoa
    const system = `${identity}\n\nO que o Cortex sabe deste PC agora:\n${String(pack || '').slice(0, LIMITS.packChars + 80)}`;
    return [{ role: 'system', content: system }, ...kept, { role: 'user', content: q }];
  }

  /** "vendor/nome-do-modelo:free" → nome de gente. */
  function modelName(id) {
    const raw = String(id || '').split('/').pop().replace(/:free$/, '');
    if (!raw) return 'o modelo';
    const NOISE = new Set(['it', 'instruct', 'chat', 'preview', 'latest']); // sufixos técnicos, sem sentido para gente
    const words = raw.split(/[-_]/).filter((w) => w && !NOISE.has(w.toLowerCase()));
    if (!words.length) return 'o modelo';
    return words.map((w) => (/^\d+(\.\d+)?[bmk]$/i.test(w) || /^a\d+b$/i.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
  }

  /** Negrito e código dentro de uma linha JÁ escapada. */
  function inline(line) {
    return line.replace(/\*\*([^*\n]{1,400})\*\*/g, '<strong>$1</strong>').replace(/`([^`\n]{1,200})`/g, '<code>$1</code>');
  }
  /**
   * A resposta da IA em HTML seguro. escape(texto) é o escapeHtml do app: TUDO passa por ele antes; as marcas que
   * sobram são só as que este código cria (strong, code, p, ul/ol/li, br).
   */
  function toHtml(text, escape) {
    const esc = typeof escape === 'function' ? escape : (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
    const lines = String(text || '').slice(0, LIMITS.answer).replace(/\r\n?/g, '\n').split('\n');
    const html = [];
    let list = null; // 'ul' | 'ol'
    let para = [];
    const flushPara = () => { if (para.length) { html.push(`<p>${para.join('<br>')}</p>`); para = []; } };
    const closeList = () => { if (list) { html.push(`</${list}>`); list = null; } };
    for (const rawLine of lines) {
      const line = rawLine.trim();
      const bullet = /^[-*•]\s+(.*)$/.exec(line);
      const number = /^\d{1,2}[.)]\s+(.*)$/.exec(line);
      if (bullet || number) {
        flushPara();
        const kind = bullet ? 'ul' : 'ol';
        if (list !== kind) { closeList(); html.push(`<${kind}>`); list = kind; }
        html.push(`<li>${inline(esc((bullet || number)[1]))}</li>`);
      } else if (!line) { flushPara(); closeList(); } else {
        closeList();
        para.push(inline(esc(line.replace(/^#{1,6}\s+/, ''))));
      }
    }
    flushPara(); closeList();
    return html.join('');
  }

  return { LIMITS, IDENTITY, SUGESTOES, packText, cleanHistory, buildMessages, modelName, toHtml };
}));
