/*
 * Cortex · o voto do enxame (v0.11.19, fatia 19.2, itens 15 a 18). Várias IAs respondem à mesma pergunta; aqui os quatro
 * verificadores cortam as que não fecham e as que sobram votam, cada uma com o peso que ganhou acertando
 * (enxame/calibragem.cjs). Puro: quem chama as IAs é ciclos/enxame.cjs.
 *
 *  - votarCausas: a chance de cada causa é a média, em log-odds, do que cada IA disse. Quem não citou a causa também
 *    conta: ela não a achou provável. Os minutos medidos puxam um pouco para cima ou para baixo.
 *  - votarTexto: ganha a resposta que mais combina com as outras boas, e não a mais bonita. Se a maioria diz que não há
 *    nada a contar, não há.
 *  - pedidoConferencia: outra IA recebe os números e as afirmações soltas, sem saber quem as disse nem ver a resposta
 *    inteira, e tenta derrubar cada uma. Só a maioria corta; empate não corta.
 *  - pedidoDesempate: o conselheiro só escolhe entre as opções que já passaram.
 * Um consenso não prova nada: a causa entra no mapa como suspeita fraca, e só um experimento a confirma.
 */
'use strict';

const Mind = require('./mind.js');
const { SISTEMA } = require('./lembrancas.js');
const { frases, simples, verificar } = require('./enxame/verificadores.cjs');

const SILENCIO = 0.15; // a chance que uma IA dá, sem dizer, à causa que ela não citou
const SEM_CHANCE = 0.5; // citou sem dizer a chance
const MINIMA = 0.25; // causa com menos que isso não vale um teste
const EMPURRAO = 0.7; // o quanto os minutos medidos mexem, em log-odds
const PERTO = 0.9;
const DIFERENTES = 0.2;

const logit = (p) => Math.log(p / (1 - p));
const sigmoide = (x) => 1 / (1 + Math.exp(-x));
const ehNada = (texto) => /\[NADA\]/i.test(texto) || /^nada[.!]?$/i.test(String(texto).trim());
const fonteDe = (mensagens) => mensagens.filter((m) => m.role === 'user').map((m) => m.content).join('\n');
const pesoSempre1 = () => ({ peso: 1 });

/** As causas de uma resposta que passam nos verificadores. O motivo que não fecha sai; a causa fica, porque vai a teste. */
function causasDe(texto, caso, mensagens, contexto) {
  const motivos = new Set();
  const causas = [];
  for (const h of Mind.lerHipoteses(texto, caso, mensagens)) {
    const falhas = h.motivo ? verificar(h.motivo, contexto) : [];
    falhas.forEach((f) => motivos.add(f));
    const derrubada = contexto.derrubadas.some((d) => d.id === h.causa);
    if (derrubada) motivos.add('historico');
    if (derrubada || falhas.includes('seguranca')) continue;
    causas.push({ ...h, motivo: falhas.length ? null : h.motivo });
  }
  return { causas, motivos: [...motivos] };
}

/**
 * respostas: [{ texto, modelo }]; contexto: { derrubadas: [{ id, causa, sintoma }], correlacao(causa), pesoDe(modelo) -> { peso, chance(p) } }
 * -> { eleitas: [{ causa, nome, motivo, p, votos: [{ m, p }] }], disputa, conferidas: [{ m, cortada }], cortes }
 */
function votarCausas(respostas, { caso, mensagens, derrubadas = [], correlacao = () => null, pesoDe = pesoSempre1 }) {
  const contexto = { fonte: fonteDe(mensagens), derrubadas };
  const urnas = respostas.map((r) => {
    const { causas, motivos } = causasDe(r.texto, caso, mensagens, contexto);
    const { peso, chance = (p) => p } = pesoDe(r.modelo);
    return { m: r.modelo, peso, chance, causas, motivos, cortada: !causas.length && !ehNada(r.texto) };
  });
  const validas = urnas.filter((u) => !u.cortada);
  const total = validas.reduce((s, u) => s + u.peso, 0);
  const vistas = new Map();
  for (const u of validas) for (const h of u.causas) if (!vistas.has(h.causa) || (!vistas.get(h.causa).motivo && h.motivo)) vistas.set(h.causa, h);
  const citadas = [...vistas.values()].map((h) => {
    const votos = [];
    let soma = 0;
    for (const u of validas) {
      const v = u.causas.find((x) => x.causa === h.causa);
      const p = v ? v.p ?? SEM_CHANCE : SILENCIO;
      if (v) votos.push({ m: u.m, p }); // o voto guarda o que ela disse; na conta entra o que isso costuma valer
      soma += u.peso * logit(v ? u.chance(p) : p);
    }
    const medido = { [Mind.PESO.junto]: EMPURRAO, [Mind.PESO.separado]: -EMPURRAO }[Mind.pesoDe(correlacao(h.causa))] || 0;
    return { causa: h.causa, nome: h.nome, motivo: h.motivo, p: Math.round(sigmoide(soma / total + medido) * 1000) / 1000, votos };
  });
  const eleitas = citadas.filter((h) => h.p >= MINIMA).sort((a, b) => b.p - a.p || b.votos.length - a.votos.length).slice(0, Mind.MAX);
  return {
    eleitas,
    disputa: validas.length > 1 && citadas.length > 0 && !citadas.some((h) => h.votos.length > 1), // cada uma apontou para um lado
    conferidas: urnas.map((u) => ({ m: u.m, cortada: u.cortada || u.motivos.length > 0 })),
    cortes: urnas.flatMap((u) => u.motivos)
  };
}

const PALAVRA = /[\p{L}\d]{4,}|\d+(?:[.,]\d+)?/gu;
function parecidas(a, b) {
  const x = new Set(simples(a).match(PALAVRA) || []);
  const y = new Set(simples(b).match(PALAVRA) || []);
  const juntas = [...x].filter((w) => y.has(w)).length;
  const todas = x.size + y.size - juntas;
  return todas ? juntas / todas : 0;
}

/** -> { ordem: [{ texto, modelo, nota }] da melhor para a pior, nada, disputa, conferidas, cortes: [{ texto, motivos }] } */
function votarTexto(respostas, { mensagens, derrubadas = [], pesoDe = pesoSempre1 }) {
  const contexto = { fonte: fonteDe(mensagens), derrubadas };
  const lidas = respostas.map((r) => {
    const texto = String(r.texto || '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
    const nada = ehNada(texto);
    const motivos = nada ? [] : verificar(texto, contexto);
    if (!nada && texto.length < 12) motivos.push('vazia');
    return { texto, modelo: r.modelo, peso: pesoDe(r.modelo).peso, nada, motivos };
  });
  const boas = lidas.filter((r) => !r.nada && !r.motivos.length);
  const soma = (xs) => xs.reduce((s, r) => s + r.peso, 0);
  const nada = soma(lidas.filter((r) => r.nada)) > soma(boas);
  const ordem = boas.map((r) => {
    const outras = boas.filter((o) => o !== r);
    const consenso = outras.length ? outras.reduce((s, o) => s + o.peso * parecidas(r.texto, o.texto), 0) / soma(outras) : 0;
    return { texto: r.texto, modelo: r.modelo, nota: r.peso * (0.5 + 0.5 * consenso) };
  }).sort((a, b) => b.nota - a.nota);
  const [um, dois] = ordem;
  return {
    ordem: nada ? [] : ordem, nada,
    disputa: !nada && Boolean(dois) && dois.nota >= PERTO * um.nota && parecidas(um.texto, dois.texto) < DIFERENTES,
    conferidas: lidas.map((r) => ({ m: r.modelo, cortada: r.motivos.length > 0 })),
    cortes: lidas.filter((r) => r.motivos.length).map((r) => ({ texto: r.texto.slice(0, 200), motivos: r.motivos }))
  };
}

// ---------- os conferentes e o conselheiro ----------

const ALEGACOES_MAX = 4;
const alegacoesDoTexto = (texto) => frases(texto).slice(0, ALEGACOES_MAX);

function pedidoConferencia(alegacoes, mensagens) {
  return [
    { role: 'system', content: SISTEMA },
    {
      role: 'user',
      content: `Dados medidos neste PC:\n${fonteDe(mensagens).slice(0, 6000)}\n\nTente derrubar cada afirmação abaixo usando só os dados acima:\n${alegacoes.map((a, i) => `${i + 1}. ${a}`).join('\n')}\n\n`
        + 'Pense em poucas frases e termine com uma linha por afirmação, neste formato, em qualquer idioma:\n1 | X | o dado que a contradiz\n2 | OK\nUse X só quando um dado acima contradiz a afirmação. Falta de prova não derruba.'
    }
  ];
}
/** -> [true (derrubada) | false (de pé) | null (não disse)] */
function lerConferencia(texto, n) {
  const out = Array.from({ length: n }, () => null);
  for (const linha of String(texto || '').replace(/[*`]/g, '').split('\n')) {
    const m = /^\s*(\d{1,2})\s*\|\s*(x|ok)\b/i.exec(linha);
    const i = m ? Number(m[1]) - 1 : -1;
    if (i >= 0 && i < n) out[i] = m[2].toLowerCase() === 'x';
  }
  return out;
}
/** pareceres: o lerConferencia de cada conferente -> os índices derrubados pela maioria de quem opinou. */
function derrubadasPor(pareceres, n) {
  return Array.from({ length: n }, (_, i) => i).filter((i) => {
    const ditos = pareceres.map((p) => p[i]).filter((v) => v !== null);
    return ditos.length > 0 && ditos.filter(Boolean).length * 2 > ditos.length;
  });
}

function pedidoDesempate(opcoes, mensagens) {
  return [
    { role: 'system', content: SISTEMA },
    { role: 'user', content: `${fonteDe(mensagens).slice(0, 6000)}\n\nEstas respostas empataram:\n${opcoes.map((o, i) => `${i + 1}. ${o}`).join('\n')}\n\nQual delas os dados acima sustentam melhor? Termine com uma linha só, com o número dela: >>> 2. Se nenhuma serve: >>> 0` }
  ];
}
/** -> o índice escolhido, -1 (nenhuma serve) ou null (não respondeu) */
function lerDesempate(texto, n) {
  const m = [...String(texto || '').matchAll(/>>>[\s*]*(\d{1,2})/g)].at(-1);
  const v = m ? Number(m[1]) : Number.NaN;
  return v >= 0 && v <= n ? v - 1 : null;
}

module.exports = { alegacoesDoTexto, derrubadasPor, lerConferencia, lerDesempate, parecidas, pedidoConferencia, pedidoDesempate, votarCausas, votarTexto };
