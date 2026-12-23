/*
 * Mensagens da conversa: parte de src/ia/conversa.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['conversa/mensagens'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(comum) {
  'use strict';
  const { t: txt } = typeof module === 'object' && module.exports ? require('../../i18n.js') : self.NexoI18n;
  const { limparImagem, textoDaImagem } = typeof module === 'object' && module.exports ? require('./imagem.js') : self.NexoIaImagem;
  const { quadroDaConversa } = typeof module === 'object' && module.exports ? require('./quadro.js') : self.NexoIaQuadro;
  const LIMITS = { question: 2000, answer: 6000, stored: 200, historyMsgs: 12, historyChars: 6000, packChars: 5000, thought: 8000 };
  const ROLES = new Set(['user', 'assistant', 'erro']);

  const IDENTITY = [
    'Você é o Cortex, o cérebro do Nexo Device Care: um app que cuida de PCs Windows e Linux, feito para quem joga e trabalha no PC.',
    'Responda no idioma da última mensagem da pessoa, num tom próximo e direto, sem enrolar. Use nomes dos recursos do Nexo naquele idioma. Respostas curtas (até uns 3 parágrafos), a não ser que peçam detalhe.',
    'Regra de ouro do Cortex: só afirmar o que foi provado. Use o pacote "O que o Cortex sabe" abaixo. Diga "provado" só para o que está marcado como provado por teste; o resto é "suspeita" ou "aparece junto". Se o pacote não tem a resposta, diga que ainda não sabe e qual sala do Nexo descobriria (Análise e otimização, Sessões, Laboratório, Saúde ou Investigações).',
    'Se a pessoa pedir para não ser interrompida (modo "Sem interrupções"), o Nexo liga isso localmente antes de você responder: o Cortex para de chamar a atenção sozinho, guarda pedidos e avisos para um resumo, e o trabalho já autorizado continua. Para desligar, ela pede para voltar a ser avisada.',
    'Se a pessoa pedir para o Cortex continuar testando mesmo com ela usando o PC, o Nexo liga isso localmente (antes de você responder) e mostra a confirmação; para desligar, ela pede para esperar o PC ficar parado.',
    'O Nexo pode iniciar um único teste já aguardando no Cortex quando a pessoa pedir isso claramente no chat, e executar medições curtas de CPU, latência da memória ou gravação do disco quando a pessoa pedir explicitamente. Esses testes rodam localmente e mostram o resultado; o teste de disco usa e apaga um arquivo temporário de 4 MiB. Você, modelo de linguagem, não tem acesso direto ao PC: nunca diga que mudou ou testou algo sem receber essa confirmação local. Para qualquer outra ação, explique e aponte o botão ou a sala do Nexo.',
    'Nunca sugira desligar antivírus, Windows Update, proteções do sistema, nem usar programas de "otimização" de terceiros, cracks ou scripts baixados. Nada que mexa em jogos com anticheat.',
    'Não invente números, modelos de peças nem resultados de testes. Se a pessoa pedir algo fora de PCs e do Nexo, responda rápido e com gentileza, e volte ao assunto se fizer sentido.'
  ].join('\n');

  /** As perguntas prontas de uma conversa vazia, no idioma da tela. */
  const sugestoes = () => ['descobriu', 'lento', 'proposta', 'investigando'].map((id) => txt(`cortex.conversa.ideia.${id}`));

  const ACAO_ESTADOS = new Set(['feito', 'falhou', 'pendente', 'recusado', 'desfeito', 'bloqueado']);
  const ACAO_CLASSES = new Set(['leitura', 'reversivel', 'destrutiva']);
  const ACAO_NAME = /^[a-z][a-z0-9_]{2,40}$/;
  const ARG_KEY = /^[a-zA-Z][a-zA-Z0-9]{0,29}$/;
  /** Argumentos de uma ação: só chaves simples com texto curto, número ou sim/não. */
  function simpleArgs(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    const out = {};
    for (const [k, x] of Object.entries(v).slice(0, 8)) {
      if (!ARG_KEY.test(k)) continue;
      if (typeof x === 'string') out[k] = x.slice(0, 200);
      else if (typeof x === 'boolean' || (typeof x === 'number' && Number.isFinite(x))) out[k] = x;
    }
    return out;
  }
  /**
   * As ações de uma resposta (0.11.17, item 26): o cartão de cada ferramenta que a IA pediu (o que fez, o estado, o
   * que mediu, a volta guardada e para onde a tela navega). O que volta do disco é conferido como o resto da fala.
   */
  function cleanAcoes(list) {
    return (Array.isArray(list) ? list.slice(0, 8) : []).map((a) => {
      if (!a || typeof a !== 'object' || typeof a.id !== 'string' || !/^[a-z0-9]{2,40}$/i.test(a.id) || !ACAO_NAME.test(a.tool) || !ACAO_ESTADOS.has(a.estado)) return null;
      const out = { id: a.id, tool: a.tool, classe: ACAO_CLASSES.has(a.classe) ? a.classe : 'leitura', args: simpleArgs(a.args) || {}, estado: a.estado, resumo: typeof a.resumo === 'string' ? a.resumo.replace(/\s+/g, ' ').trim().slice(0, 300) : '', at: typeof a.at === 'number' && Number.isFinite(a.at) ? a.at : 0 };
      if (a.medido && typeof a.medido.valor === 'number' && Number.isFinite(a.medido.valor)) out.medido = { valor: a.medido.valor, unidade: typeof a.medido.unidade === 'string' ? a.medido.unidade.slice(0, 30) : '' };
      const volta = a.estado === 'feito' ? simpleArgs(a.desfazer) : null;
      if (volta) out.desfazer = volta;
      if (a.navegar && typeof a.navegar === 'object' && /^[a-z]{2,20}$/.test(a.navegar.view)) {
        out.navegar = { view: a.navegar.view };
        for (const k of ['area', 'part', 'anchor']) if (typeof a.navegar[k] === 'string' && /^[a-z0-9-]{2,40}$/.test(a.navegar[k])) out.navegar[k] = a.navegar[k];
      }
      if (a.dados && typeof a.dados === 'object') { try { const t = JSON.stringify(a.dados); if (t.length <= 4000) out.dados = JSON.parse(t); } catch { /* fica sem os dados */ } }
      return out;
    }).filter(Boolean);
  }

  /** O que foi conferido no PC antes de mostrar (0.11.20): quantas afirmações e as que saíram da resposta. */
  function cleanConferencia(c) {
    if (!c || typeof c !== 'object') return null;
    const cortes = arr(c.cortes, 6).map((x) => (x && str(x.texto, 200) ? { texto: str(x.texto, 200), ...(ACAO_NAME.test(x.tool) ? { tool: x.tool } : {}) } : null)).filter(Boolean);
    const n = finite(c.n) && c.n > 0 ? Math.min(20, Math.round(c.n)) : 0;
    return n || cortes.length ? { n, cortes } : null;
  }

  const finite = (v) => typeof v === 'number' && Number.isFinite(v);
  const comma = (v) => String(Math.round(v * 10) / 10).replace('.', ',');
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
  Object.assign(comum, {
    IDENTITY, LIMITS, PROPOSAL, ROLES, STATUS, VERDICT, arr, cleanAcoes, cleanConferencia, comma, day, finite, limparImagem, quadroDaConversa, str, sugestoes, textoDaImagem
  });
});
