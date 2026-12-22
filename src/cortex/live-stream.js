/*
 * Cortex · a Caixa de Vidro por dentro (v0.11.18, fatia 18.5d): a linha do tempo de 24 h do que o Cortex está fazendo,
 * só na RAM. Cada coisa que ele faz vira um CognitiveEvent num destes 8 estados, e quem está olhando recebe ao vivo.
 *
 * CognitiveEvent { n, at, estado, codigo, trace, inv, texto, cortes, dados }
 *   codigo  o que aconteceu, para a tela traduzir ('teste.medir', 'ia.coordenador'…); texto é a frase que o próprio
 *           Cortex escreveu, quando há; cortes são as alegações que uma conferência derrubou.
 *   trace   junta os eventos de um mesmo assunto; o raciocínio da IA (até 2 KB por trace) mora no trace, não no evento.
 *
 * Nada daqui vai para o disco nem para a rede: fechou o app, sumiu. Tetos: 3.600 eventos, 120 traces e o peso em bytes
 * (japonês e russo ocupam o dobro), para ficar abaixo de 3 MB em qualquer idioma (tests/mente-viva.test.cjs).
 *
 * createLiveStream({ now }) → { ver, pensar, fechar, conectar, contar, resumo, pagina, estado, ultimo }
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoLiveStream = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const ESTADOS = Object.freeze([
    'VIGILANCIA_LOCAL', 'SURPRESA_DETECTADA', 'RECUPERANDO_MEMORIA', 'RACIOCINANDO_LIVRE',
    'VERIFICANDO_CRITICOS', 'EXECUTANDO_FERRAMENTA', 'TESTANDO_HIPOTESE', 'CONSOLIDANDO_MEMORIA'
  ]);
  const REPOUSO = ESTADOS[0];
  const DIA = 24 * 3600 * 1000;
  const MAX = Object.freeze({ eventos: 3600, traces: 120, raciocinio: 2048, texto: 240, corte: 120, cortes: 3, dados: 4, dado: 60, pagina: 120, bytes: 1.85 * 1048576 });
  const COALESCE_MS = 33; // ~30 Hz: o olho não vê mais que isso, e a tela não redesenha a cada letra da IA

  const CODIGO = /^[a-z][a-z0-9.-]{0,39}$/;
  const TRACE = /^[\w:-]{1,40}$/;
  const corta = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const inteiro = (v) => (Number.isInteger(v) && v > 0 ? v : null);

  /** Quanto uma frase ocupa: 1 byte por letra, ou 2 quando ela tem alguma fora do alfabeto latino. */
  const bytes = (s) => (s ? s.length * (/[^\u0000-\u00ff]/.test(s) ? 2 : 1) + 16 : 0);
  const PESO_FIXO = 330; // o objeto do evento, com o dos dados e o trace
  const pesoDe = (e) => PESO_FIXO + bytes(e.texto) + (e.cortes || []).reduce((s, c) => s + bytes(c), 0);

  /** Só números, sim/não e frases curtas passam: o evento nunca carrega um objeto inteiro do app. */
  function limparDados(dados) {
    const out = {};
    for (const [k, v] of Object.entries(dados && typeof dados === 'object' ? dados : {}).slice(0, MAX.dados)) {
      if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) out[k] = v;
      else if (typeof v === 'string' && v) out[k] = corta(v, MAX.dado);
    }
    return Object.keys(out).length ? out : null;
  }

  function createLiveStream({ now = Date.now, agendar = setTimeout, desagendar = clearTimeout } = {}) {
    let eventos = []; // do mais antigo ao mais novo
    const traces = new Map(); // trace → { id, inv, inicio, fim, codigo, raciocinio }, o mexido por último no fim
    const ouvintes = new Set();
    let seq = 0;
    let peso = 0;
    let estado = { nome: REPOUSO, desde: now() };

    const avisar = (msg) => { for (const o of ouvintes) o(msg); };

    function podar() {
      const limite = now() - DIA;
      let fora = 0;
      while (fora < eventos.length && (eventos.length - fora > MAX.eventos || peso > MAX.bytes || eventos[fora].at < limite)) { peso -= pesoDe(eventos[fora]); fora += 1; }
      if (fora) eventos = eventos.slice(fora);
      for (const [id, t] of traces) {
        if (traces.size <= MAX.traces && (t.fim || t.inicio) >= limite) break;
        traces.delete(id);
      }
    }

    function traceDe(id, { inv = null, codigo = null } = {}) {
      const t = traces.get(id) || { id, inv: inteiro(inv), inicio: now(), fim: null, codigo, raciocinio: '' };
      traces.delete(id);
      traces.set(id, t);
      return t;
    }

    function mudarEstado(nome) {
      if (estado.nome === nome) return;
      estado = { nome, desde: now() };
      avisar({ tipo: 'estado', estado });
    }

    /** Um evento novo. Sem codigo, só o estado muda (o Cortex voltou a vigiar) e nada entra na linha do tempo. */
    function ver(evento) {
      const e = evento && typeof evento === 'object' ? evento : {};
      if (!ESTADOS.includes(e.estado)) return null;
      mudarEstado(e.estado);
      if (typeof e.codigo !== 'string' || !CODIGO.test(e.codigo)) return null;
      seq += 1;
      const inv = inteiro(e.inv);
      const trace = typeof e.trace === 'string' && TRACE.test(e.trace) ? e.trace : inv ? `inv-${inv}` : `e-${seq}`;
      const cortes = (Array.isArray(e.cortes) ? e.cortes : []).map((c) => corta(c, MAX.corte)).filter(Boolean).slice(0, MAX.cortes);
      const novo = { n: seq, at: now(), estado: e.estado, codigo: e.codigo, trace, inv, texto: corta(e.texto, MAX.texto) || null, cortes: cortes.length ? cortes : null, dados: limparDados(e.dados) };
      eventos.push(novo);
      peso += pesoDe(novo);
      podar();
      avisar({ tipo: 'evento', evento: novo });
      return novo;
    }

    /** O raciocínio da IA chegando. Guarda o fim dele: é onde está a conclusão, e é o que a pessoa vai questionar. */
    function pensar(id, pedaco, extra = {}) {
      if (typeof id !== 'string' || !TRACE.test(id) || typeof pedaco !== 'string' || !pedaco) return;
      const t = traceDe(id, extra);
      t.raciocinio = (t.raciocinio + pedaco).slice(-MAX.raciocinio);
      podar();
      avisar({ tipo: 'pensando', trace: id, pedaco: pedaco.slice(-MAX.raciocinio) });
    }

    /** O raciocínio terminou. O texto é refeito inteiro: um pedaço cortado seguraria na RAM a string de onde saiu. */
    function fechar(id) {
      const t = traces.get(id);
      if (!t) return;
      t.fim = now();
      t.raciocinio = t.raciocinio ? JSON.parse(JSON.stringify(t.raciocinio)) : '';
      avisar({ tipo: 'pensou', trace: id });
    }

    /** Uma página da linha do tempo, da mais nova para trás (antes = o n do evento mais antigo que a tela já tem). */
    function pagina(antes = Infinity) {
      podar();
      const lista = eventos.filter((e) => e.n < antes).slice(-MAX.pagina);
      const ids = new Set(lista.map((e) => e.trace));
      const pensados = [...traces.values()].filter((t) => ids.has(t.id) && t.raciocinio).map((t) => ({ trace: t.id, raciocinio: t.raciocinio, aberto: t.fim === null }));
      return { eventos: lista, raciocinios: pensados, mais: lista.length > 0 && eventos[0].n < lista[0].n };
    }

    /** "Enquanto você estava fora": o que aconteceu desde `desde`, contado por estado, e as conclusões. */
    function resumo(desde) {
      podar();
      const lista = eventos.filter((e) => e.at >= desde);
      const porEstado = {};
      for (const e of lista) porEstado[e.estado] = (porEstado[e.estado] || 0) + 1;
      const falas = lista.filter((e) => e.texto && ['CONSOLIDANDO_MEMORIA', 'SURPRESA_DETECTADA'].includes(e.estado)).slice(-3);
      return { desde, ate: now(), total: lista.length, porEstado, cortes: lista.reduce((s, e) => s + (e.cortes ? e.cortes.length : 0), 0), falas };
    }

    /** Um assunto inteiro em texto, para a Conversa ("Questionar no Chat"). null se ele já saiu da RAM. */
    function contar(id) {
      podar();
      const t = traces.get(id);
      const lista = eventos.filter((e) => e.trace === id).slice(-12);
      if (!t && !lista.length) return null;
      return { trace: id, inv: (t && t.inv) || (lista[0] && lista[0].inv) || null, eventos: lista, raciocinio: (t && t.raciocinio) || '' };
    }

    /**
     * Liga uma tela: ela recebe a página mais nova na hora e, daí em diante, um lote a cada COALESCE_MS no máximo (o
     * raciocínio que chega letra a letra vira um texto só por lote). Sem ninguém ligado, nenhum relógio roda.
     */
    function conectar(enviar) {
      let lote = null;
      let relogio = null;
      const novoLote = () => ({ tipo: 'lote', estado: null, eventos: [], pensando: {}, pensou: [] });
      const mandar = () => { relogio = null; const m = lote; lote = null; if (m) enviar(m); };
      const ouvir = (msg) => {
        lote = lote || novoLote();
        if (msg.tipo === 'estado') lote.estado = msg.estado;
        if (msg.tipo === 'evento') lote.eventos.push(msg.evento);
        if (msg.tipo === 'pensando') lote.pensando[msg.trace] = ((lote.pensando[msg.trace] || '') + msg.pedaco).slice(-MAX.raciocinio);
        if (msg.tipo === 'pensou') lote.pensou.push(msg.trace);
        if (relogio === null) { relogio = agendar(mandar, COALESCE_MS); relogio?.unref?.(); }
      };
      enviar({ tipo: 'inicio', estado, ...pagina() });
      ouvintes.add(ouvir);
      return () => { ouvintes.delete(ouvir); if (relogio !== null) desagendar(relogio); relogio = null; lote = null; };
    }

    return { ver, pensar, fechar, conectar, contar, resumo, pagina, estado: () => ({ ...estado }), ultimo: () => eventos.at(-1) || null };
  }

  return { COALESCE_MS, DIA, ESTADOS, MAX, REPOUSO, createLiveStream };
});
