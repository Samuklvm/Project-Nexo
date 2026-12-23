/*
 * Cortex · ciclo do enxame (v0.11.19, fatia 19.2): decide o esforço de cada pergunta (effort-controller.cjs), chama
 * várias IAs grátis de uma vez quando vale a pena e devolve uma resposta só, já conferida (bon-mav.cjs).
 *
 *  - esforcoDe(c, estado)      o nível desta pergunta agora
 *  - responderJunto(c, msgs, esforco, ...) -> { texto } ou { eleitas } e { chamadas }
 * O voto de cada IA pesa pelo que ela já acertou neste PC: as chances que deu às causas que o Laboratório depois
 * confirmou ou derrubou, e quantas respostas dela os verificadores cortaram. Isso fica no meta cortex.enxame.
 * Parte do orquestrador src/cortex/index.cjs.
 */
'use strict';

const { marca } = require('../agenda.cjs');
const { frasesDe } = require('../ancoras.cjs');
const Bon = require('../bon-mav.cjs');
const Calibragem = require('../enxame/calibragem.cjs');
const { comAmostra, nivelPara } = require('../effort-controller.cjs');
const Raciocinio = require('../raciocinio.js');
const Relations = require('../relations.js');
const { t: txt } = require('../../i18n.js');
const Lentes = require('../../../electron/ia/verify-adversarial.cjs');
const March = require('../../../electron/ia/verify-march.cjs');
const { DAY, MINE_DAYS, finite } = require('./comum.cjs');

const META = 'cortex.enxame';
const VOZES_MIN = 3; // com menos respostas boas que isso, o nível máximo pergunta de novo

function instalarEnxame(cerebro) {
  const { deps, log, map, memory, mente, now, onBattery, rotulo, safe } = cerebro;

  function conferidas() {
    try { const r = JSON.parse(memory.getMeta(META) || 'null'); return r && typeof r === 'object' && r.modelos ? r.modelos : {}; } catch { return {}; }
  }
  function guardarConferidas(resultados) {
    if (!memory.setMeta(META, JSON.stringify({ modelos: Calibragem.anotarConferencia(conferidas(), resultados, now()) }))) log('enxame', 'a conferência das IAs não gravou', 'aviso');
  }
  const pesos = (assunto) => Calibragem.criarPesos(Calibragem.paresPorModelo(map.edges(), map.state), conferidas(), assunto);

  /** e: { folga }. A pergunta que não paga por mais vozes volta 'baixo' sem olhar mais nada. */
  function esforcoDe(c, { folga = null } = {}) {
    if (c.tipo !== 'forense' && typeof deps.pensarEmGrupo !== 'function') return nivelPara({});
    return safe('esforco', () => comAmostra(nivelPara({
      tipo: c.tipo, bits: c.bits, folga, bateria: onBattery(), patamar: cerebro.patamarSubiu(),
      brier: Raciocinio.brier(memory.list('previsao', { limit: 200 }).map((r) => r.data).filter(Boolean))
    }), { tipo: c.tipo, folga, sorteio: Number.parseInt(marca(`${c.chave}|${c.marca}`), 36) }), nivelPara({}));
  }

  const derrubadas = () => map.edges().filter((e) => e.type === 'causa' && map.state(e.id) === 'derrubada').map((e) => ({ id: e.from, causa: rotulo(e.from), sintoma: rotulo(e.to) }));

  async function responderJunto(c, mensagens, esforco, { motivo, cortado = () => false }) {
    let chamadas = 0;
    const grupo = async (msgs, opcoes) => {
      if (cortado()) throw new Error('enxame cortado');
      const r = await deps.pensarEmGrupo(msgs, { motivo, ...opcoes });
      chamadas += r.pedidos;
      return r.respostas;
    };
    const pesoDe = pesos(c.tipo === 'hipotese' ? Calibragem.assuntoDe(c.caso.sintoma) : null);
    const contexto = { caso: c.caso, mensagens, derrubadas: derrubadas(), pesoDe };
    if (c.tipo === 'hipotese') {
      const minutos = memory.minutes({ from: now() - MINE_DAYS * DAY, limit: MINE_DAYS * 1440 });
      contexto.derrubadas = contexto.derrubadas.filter((d) => d.sintoma === c.caso.nome);
      contexto.correlacao = (causa) => Relations.correlacaoEntre(minutos, causa, c.caso.sintoma);
    }
    const votar = c.tipo === 'hipotese' ? Bon.votarCausas : Bon.votarTexto;

    // 1) As vozes. No nível máximo, uma segunda rodada quando faltou resposta boa ou elas não se entenderam.
    let respostas = await grupo(mensagens, { fase: 'grupo', n: esforco.vozes });
    if (!respostas.length) throw new Error('nenhuma IA do enxame respondeu'); // a pergunta volta para a fila
    let voto = votar(respostas, contexto);
    const boas = () => voto.conferidas.filter((x) => !x.cortada).length;
    if (esforco.rodadas > 1 && (voto.disputa || boas() < VOZES_MIN)) {
      const mais = await grupo(mensagens, { fase: 'grupo', n: esforco.vozes }).catch((e) => { log('enxame', e, 'aviso'); return []; });
      respostas = [...respostas, ...mais];
      voto = votar(respostas, contexto);
    }
    if (voto.conferidas.length) guardarConferidas(voto.conferidas);
    if (voto.cortes.length) mente.contar({ estado: 'VERIFICANDO_CRITICOS', codigo: 'ia.cortou', cortes: voto.cortes.map((x) => x.texto || txt(`cortex.mente.corte.${x}`)).slice(0, 4) });

    // 2) O conselheiro só entra no empate do nível máximo, e só se a pessoa ligou a chave paga para isso.
    let resultado = c.tipo === 'hipotese' ? { eleitas: voto.eleitas } : { texto: voto.ordem[0]?.texto || '', nada: voto.nada };
    if (esforco.conselheiro && voto.disputa) resultado = await desempatar(resultado, voto, mensagens, motivo);

    // 3) Quem confere é de outra família e só vê os dados e as afirmações soltas.
    if (esforco.conferentes) resultado = await conferir(resultado, c, mensagens, { n: esforco.conferentes, evitar: respostas.map((r) => r.familia), grupo });
    return { ...resultado, chamadas, vozes: respostas.length };
  }

  async function desempatar(resultado, voto, mensagens, motivo) {
    if (typeof deps.desempatar !== 'function') return resultado;
    const opcoes = resultado.eleitas ? resultado.eleitas.map((h) => (h.motivo ? `${h.nome}: ${h.motivo}` : h.nome)) : voto.ordem.slice(0, 2).map((o) => o.texto);
    if (opcoes.length < 2) return resultado;
    const r = await deps.desempatar(Bon.pedidoDesempate(opcoes, mensagens), { motivo, fase: 'desempate' }).catch((e) => { log('enxame', e, 'aviso'); return null; });
    const i = r ? Bon.lerDesempate(r.texto, opcoes.length) : null;
    if (i === null) return resultado;
    if (i < 0) return resultado.eleitas ? { eleitas: [] } : { texto: '', nada: true };
    return resultado.eleitas ? { eleitas: [resultado.eleitas[i], ...resultado.eleitas.filter((_, k) => k !== i)] } : { texto: opcoes[i] };
  }

  /** O que ajuda a ver um dado vencido: que horas são e quando o driver de vídeo mudou. */
  function paraSituar() {
    const quando = (t) => new Date(t).toISOString().slice(0, 16).replace('T', ' ');
    const driver = safe('imunidade', () => deps.imunidade?.()?.driverMudouEm, null);
    return [`agora: ${quando(now())} (UTC)`, ...(finite(driver) ? [`o driver de vídeo mudou em ${quando(driver)} (UTC)`] : [])];
  }

  /** Um ou mais conferentes isolados; no nível máximo, as quatro lentes. Uma frase cai inteira quando uma parte dela cai. */
  async function conferir(resultado, c, mensagens, { n, evitar, grupo }) {
    const alegacoes = resultado.eleitas
      ? resultado.eleitas.map((h, frase) => ({ frase, texto: txt('cortex.hipotese.alegacao', { causa: h.nome, sintoma: c.caso.nome }) }))
      : March.propor(resultado.texto);
    if (!alegacoes.length) return resultado;
    const textos = alegacoes.map((a) => a.texto);
    const semQuemConfira = (e) => log('enxame', `sem conferente: ${e?.message || e}`, 'aviso');
    const familias = [...new Set(evitar)];
    let fora = new Set();
    if (n >= Object.keys(Lentes.LENTES).length) {
      const r = await Lentes.refutar(textos, mensagens, { grupo, evitar: familias, contexto: paraSituar(), aoFalhar: semQuemConfira });
      fora = r.fora;
      if (r.disputadas.length) mente.contar({ estado: 'VERIFICANDO_CRITICOS', codigo: 'ia.disputa', texto: textos[r.disputadas[0]].slice(0, 200) });
    } else fora = await March.conferir(textos, mensagens, { grupo, n, evitar: familias }).catch((e) => { semQuemConfira(e); return fora; });
    if (!fora.size) return resultado;
    mente.contar({ estado: 'VERIFICANDO_CRITICOS', codigo: 'ia.cortou', cortes: [...fora].map((i) => textos[i].slice(0, 200)) });
    const frases = new Set([...fora].map((i) => alegacoes[i].frase));
    if (resultado.eleitas) return { eleitas: resultado.eleitas.filter((_, i) => !frases.has(i)) };
    return { texto: frasesDe(resultado.texto).filter((_, i) => !frases.has(i)).join(' ') };
  }

  Object.assign(cerebro, { esforcoDe, responderJunto });
}

module.exports = { instalarEnxame };
