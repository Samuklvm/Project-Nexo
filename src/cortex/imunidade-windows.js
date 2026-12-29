/*
 * Imunidade · o Windows Update (dividido de imunidade.js na 0.11.21). Puro: sem DOM, sem disco, sem relógio.
 *
 *  - emboscadas(info, habito, agora): a manutenção do Windows que acorda no meio da partida, agora ou nas próximas 2 h.
 *  - horasDoWindows(eventos, habito): as horas da semana em que ele costuma trabalhar e que batem com as de jogo.
 *  - emCirculo(eventos, cbs, agora): a atualização que falha, volta a tentar e falha de novo, sem avisar ninguém.
 *  - saida(casos, ultimo): o próximo passo para sair do círculo, um de cada vez.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./imunidade-pecas.js'));
  else root.NexoImunidadeWindows = factory(root.NexoImunidadePecas);
}(typeof self !== 'undefined' ? self : this, (Pecas) => {
  const { t, tp, fmtDate } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const finite = (v) => typeof v === 'number' && Number.isFinite(v);
  const O = 'imunidade.orgao';
  const { pior } = Pecas;

  const DIA = 86400000;
  const HABITO = 40; // % da placa de vídeo: a partir daí, a hora é de jogo
  const faixa = (at) => { const d = new Date(at); return d.getDay() * 24 + d.getHours(); };
  const temHabito = (habito) => Array.isArray(habito) && habito.length === 168;

  /**
   * eventos: os do Windows Update (electron/imunidade/windows-update.cjs), sem as definições do antivírus, e as rodadas
   * de manutenção: [{ at }]. Uma hora só conta quando ele trabalhou nela em 2 semanas diferentes ou mais.
   */
  function horasDoWindows(eventos, habito) {
    if (!temHabito(habito)) return null;
    const semanas = Array.from({ length: 168 }, () => new Set());
    for (const { at } of Array.isArray(eventos) ? eventos : []) if (finite(at)) semanas[faixa(at)].add(Math.floor(at / (7 * DIA)));
    const [melhor] = semanas.map((s, i) => ({ faixa: i, vezes: s.size })).filter((x) => x.vezes >= 2 && habito[x.faixa] >= HABITO).sort((a, b) => b.vezes - a.vezes || habito[b.faixa] - habito[a.faixa]);
    return melhor ? { ...melhor, dia: Math.floor(melhor.faixa / 24), hora: melhor.faixa % 24 } : null;
  }

  /* ---------------- a atualização que falha em círculo ---------------- */
  const FALHAS_MIN = 3;
  /** O que cada código costuma ser (referência de erros do Windows Update, Microsoft Learn). */
  const CODIGOS = {
    '0x80070643': 'instalador', '0x800f0922': 'instalador', '0x80070070': 'espaco',
    '0x80073712': 'arquivos', '0x800f081f': 'arquivos', '0x800f0831': 'arquivos', '0x80070002': 'arquivos', '0x800f0900': 'arquivos',
    '0x80072ee2': 'rede', '0x80072efd': 'rede', '0x8024402c': 'rede', '0x80072ee7': 'rede'
  };
  /**
   * eventos: [{ at, tipo: 'instalou' | 'falhou', chave, nome, codigo }]; cbs: [{ at, codigo }], os erros do CBS.log.
   * Conta só as falhas de depois da última vez que a mesma atualização entrou. Um código genérico do Windows Update vira
   * o do CBS.log, quando há um conhecido na meia hora anterior à falha.
   */
  function emCirculo(eventos, cbs = [], agora = Date.now()) {
    const porChave = new Map();
    for (const e of (Array.isArray(eventos) ? eventos : []).filter((x) => x && finite(x.at) && x.chave && agora - x.at <= 30 * DIA).sort((a, b) => a.at - b.at)) {
      if (e.tipo === 'instalou') porChave.delete(e.chave);
      else if (e.tipo === 'falhou') porChave.set(e.chave, [...(porChave.get(e.chave) || []), e]);
    }
    const casos = [...porChave.values()].filter((xs) => xs.length >= FALHAS_MIN).map((xs) => {
      const ultima = xs[xs.length - 1];
      const doCbs = CODIGOS[ultima.codigo] === 'arquivos' ? null : cbs.findLast((c) => CODIGOS[c.codigo] && c.at <= ultima.at + 60000 && ultima.at - c.at <= 30 * 60000);
      const codigo = doCbs?.codigo || ultima.codigo || null;
      return { nome: ultima.nome, vezes: xs.length, codigo, tipo: CODIGOS[codigo] || 'outro', desde: xs[0].at, ultima: ultima.at };
    }).sort((a, b) => b.vezes - a.vezes);
    const itens = casos.slice(0, 2).map((c) => ({ nivel: 'atencao', texto: `${tp(`${O}.circulo.falhou`, c.vezes, { nome: c.nome, codigo: c.codigo || '?' })} ${t(`${O}.circulo.${c.tipo}`)}` }));
    return { estado: pior(itens), itens, casos };
  }

  /**
   * ultimo: o último conserto feito por aqui (electron/heal/os-integrity.cjs), { modo, resultado, at }, ou null.
   *   'espaco' | 'reparar'  o conserto que combina com o código da falha
   *   'tentar'              o conserto acabou e a atualização ainda não foi tentada de novo
   *   'recuperar'           falhou de novo depois do conserto: resta reinstalar o Windows por cima, pela tela dele
   */
  function saida(casos, ultimo) {
    const caso = (casos || []).find((c) => c.tipo !== 'rede');
    if (!caso) return null;
    const modo = caso.tipo === 'espaco' ? 'espaco' : 'reparar';
    if (ultimo?.modo !== modo || !finite(ultimo.at) || ultimo.at < caso.desde) return modo;
    if (ultimo.at < caso.ultima) return 'recuperar';
    return ['falhou', 'sobrou'].includes(ultimo.resultado) ? 'recuperar' : 'tentar';
  }

  /* ---------------- escudo contra emboscadas ---------------- */
  /**
   * info: { tarefas: [{ nome, proxima }] (UpdateOrchestrator, manutenção), servicing: { reinicioPendente, trabalhando,
   *         instalando }, waketimers: n, pausadoAte, trabalhos: [{ at }] (as vezes em que ele trabalhou), acordam: n
   *         (tarefas de manutenção que pedem para acordar o PC) }.
   * habito: 168 faixas (domingo 0h = 0) com a média de uso da placa de vídeo, ou null. Devolve o aviso para agora, se
   * houver: uma tarefa que acorda nas próximas 2 h numa hora em que você costuma jogar, ou serviço do Windows
   * trabalhando agora.
   */
  function emboscadas(info = {}, habito = null, agora = Date.now(), { jogoAberto = false } = {}) {
    const itens = [];
    const pausado = finite(info.pausadoAte) && info.pausadoAte > agora;
    const costumaJogar = (t) => {
      if (!temHabito(habito)) return null;
      const v = habito[faixa(t)];
      return finite(v) ? v >= HABITO : null;
    };
    const proximas = (info.tarefas || []).filter((t) => t && finite(t.proxima) && t.proxima > agora && t.proxima - agora <= 2 * 3600000).sort((a, b) => a.proxima - b.proxima);
    let aviso = null;
    const sv = info.servicing || {};
    if (sv.trabalhando || sv.instalando) {
      aviso = { tipo: 'agora', texto: t(`${O}.emboscada.agora`) };
    } else if (proximas.length && !pausado) {
      const proxima = proximas[0];
      const min = Math.max(1, Math.round((proxima.proxima - agora) / 60000));
      const joga = costumaJogar(proxima.proxima);
      if (joga !== false) aviso = { tipo: 'em-breve', minutos: min, tarefa: proxima.nome, texto: tp(joga ? `${O}.emboscada.emBreveNoSeuHorario` : `${O}.emboscada.emBreve`, min) };
    }
    if (sv.reinicioPendente) itens.push({ nivel: 'info', texto: t(`${O}.emboscada.reinicio`) });
    if (finite(info.waketimers) && info.waketimers > 0) itens.push({ nivel: 'info', texto: tp(`${O}.emboscada.despertadores`, info.waketimers) });
    if (info.acordam > 0) itens.push({ nivel: 'info', texto: tp(`${O}.emboscada.acordam`, info.acordam) });
    const costume = horasDoWindows(info.trabalhos, habito);
    // 2 de janeiro de 2022 foi um domingo: dá o nome do dia no idioma da tela.
    if (costume) itens.push({ nivel: 'info', texto: tp(`${O}.emboscada.costume`, costume.vezes, { dia: fmtDate(new Date(2022, 0, 2 + costume.dia).getTime(), { weekday: 'long' }), hora: fmtDate(new Date(2022, 0, 2, costume.hora).getTime(), { hour: '2-digit', minute: '2-digit' }) }) });
    if (pausado) itens.push({ nivel: 'ok', texto: t(`${O}.emboscada.adiadas`, { hora: fmtDate(info.pausadoAte, { hour: '2-digit', minute: '2-digit' }) }) });
    if (aviso) itens.unshift({ nivel: jogoAberto ? 'atencao' : 'info', texto: aviso.texto });
    return { estado: pior(itens), itens, aviso, costume, pausado, proximas: proximas.map((t) => ({ nome: t.nome, proxima: t.proxima })) };
  }

  return { emboscadas, emCirculo, horasDoWindows, saida };
}));
