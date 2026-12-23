/*
 * Cortex · as curiosidades do pensamento 24 horas (v0.11.19, fatia 19.1): o que ele se pergunta quando não há nada mais
 * urgente. Cada uma junta os números que a memória já tem e só vira pergunta quando há dado bastante para responder.
 * Puro: recebe os minutos e os registros e devolve os números. A pergunta escrita fica em locales (cortex.curiosidade.*).
 *
 * dados: { minutos, sessoes, conclusoes, relacoes, agora } -> [{ id, dados: [linhas com números], marca }]
 * marca: os números sem a precisão que muda a cada minuto; igual à da última vez, não há o que perguntar de novo.
 */
'use strict';

const HORA = 3600000;
const DIA = 24 * HORA;
const MINIMO = 120; // minutos com valor para uma conta por período valer
const finito = (v) => typeof v === 'number' && Number.isFinite(v);
const um = (v) => Math.round(v * 10) / 10;

function resumo(linhas, campo) {
  const vs = linhas.map((r) => r[campo]).filter(finito).sort((a, b) => a - b);
  if (!vs.length) return null;
  return { n: vs.length, media: um(vs.reduce((s, v) => s + v, 0) / vs.length), p95: um(vs[Math.min(vs.length - 1, Math.floor(vs.length * 0.95))]), max: um(vs[vs.length - 1]) };
}
/** Agrupa e resume um campo; só os grupos com minutos bastantes. -> [[grupo, resumo]] */
function porGrupo(linhas, grupoDe, campo, minimo = MINIMO) {
  const grupos = new Map();
  for (const r of linhas) {
    const g = grupoDe(r);
    if (!grupos.has(g)) grupos.set(g, []);
    grupos.get(g).push(r);
  }
  return [...grupos].map(([g, rs]) => [g, resumo(rs, campo)]).filter(([, s]) => s && s.n >= minimo);
}
const diaDe = (t) => { const d = new Date(t); return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`; };
const frase = ([g, s], un) => `${g}: média ${s.media}${un}, 95% abaixo de ${s.p95}${un}, máximo ${s.max}${un} (${s.n} min)`;
/** Os programas que mais aparecem num recorte. */
function culpados(linhas, minimo = 5) {
  const n = new Map();
  for (const r of linhas) if (r.culprit) n.set(r.culprit, (n.get(r.culprit) || 0) + 1);
  return [...n].filter(([, c]) => c >= minimo).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([nome, c]) => `${nome}: ${c} min`);
}
/** Os mesmos campos, nos 7 dias mais novos e nos 7 anteriores. */
function semanas({ minutos, agora }, campo) {
  const nova = resumo(minutos.filter((r) => r.t >= agora - 7 * DIA), campo);
  const velha = resumo(minutos.filter((r) => r.t < agora - 7 * DIA && r.t >= agora - 14 * DIA), campo);
  return nova && velha && nova.n >= MINIMO && velha.n >= MINIMO ? [frase(['últimos 7 dias', nova], ''), frase(['7 dias anteriores', velha], '')] : [];
}

const FAIXAS = ['madrugada (0h a 6h)', 'manhã (6h a 12h)', 'tarde (12h a 18h)', 'noite (18h a 24h)'];
/** Um evento 'sessao' em uma linha: quando, o jogo, quanto durou, os quadros e o que o Nexo notou. */
function linhaDaSessao({ at, data: d }) {
  const partes = [`${Math.round((d.to - d.from) / 60000)} min`];
  if (finito(d.fps?.avg)) partes.push(`${um(d.fps.avg)} FPS em média`);
  if (finito(d.fps?.p1Low)) partes.push(`${um(d.fps.p1Low)} FPS nos 1% piores`);
  if (d.verdict) partes.push(`gargalo: ${d.verdict}`);
  if (d.findings?.length) partes.push(`achados: ${d.findings.join(', ')}`);
  return `${diaDe(at)} ${d.game || 'jogo'}: ${partes.join(', ')}`;
}

const USO = { jogo: 'com um jogo aberto', uso: 'com o PC em uso', parado: 'com o PC parado', incerto: 'com o PC ligado (sem saber se havia jogo)' };
const UNIDADE = { cpu: '%', mem: '%', gpu: '%', vramShr: ' MB', dpc: '%', intr: '%', temp: ' °C', tempGpu: ' °C', cpuTemp: ' °C', clockRatio: ' da frequência normal (1 = normal)', dwmCpu: '%', dwmGpu: '%', nexoCpu: '%', nexoMem: ' MB' };
/** Um evento 'surpresa' do pulso e o que havia em volta: os minutos de perto e o que mudou no PC nas 24 horas antes. nome(campo): o nome da medida. */
function linhasDaSurpresa({ at, data: d }, { nome, minutos = [], diario = [] }) {
  const linhas = [`${diaDe(at)} às ${new Date(at).getHours()}h, ${USO[d.contexto] || USO.incerto}`];
  for (const m of d.medidas.filter((x) => UNIDADE[x.campo])) {
    const un = UNIDADE[m.campo];
    const casas = (v) => (Math.abs(v) < 10 ? Math.round(v * 100) / 100 : um(v));
    linhas.push(`${nome(m.campo)}: nesse uso costuma ficar em ${casas(m.antes)}${un}, foi para ${casas(m.agora)}${un} (${m.agora > m.antes ? 'quase nunca passa' : 'quase nunca desce'} de ${casas(m.raro)}${un})`);
  }
  if (d.rajada?.engasgos) linhas.push(`nos 2 minutos seguintes o PC engasgou ${d.rajada.engasgos} vezes, a pior de ${d.rajada.piorMs} ms`);
  if (d.rajada?.nucleoCheio >= 20) linhas.push(`um núcleo do processador ficou cheio em ${d.rajada.nucleoCheio}% desses 2 minutos`);
  linhas.push(...culpados(minutos, 2).map((c) => `programa mais pesado perto dali: ${c}`));
  linhas.push(...diario.slice(0, 5).map((t) => `mudou no PC nas 24 horas antes: ${String(t).slice(0, 100)}`));
  return linhas;
}

const CAMPOS = [['cpu', 'processador', '%'], ['mem', 'memória', '%'], ['gpu', 'placa de vídeo', '%'], ['disk', 'disco', '%'], ['cpuTemp', 'temperatura do processador', ' °C']];
/** A última hora ao lado da mesma conta nas 24 horas antes dela: o pulso do dia. */
function ultimaHora({ minutos, agora }) {
  const hora = minutos.filter((r) => r.t >= agora - HORA);
  const antes = minutos.filter((r) => r.t < agora - HORA && r.t >= agora - DIA - HORA);
  const linhas = [];
  for (const [campo, nome, un] of CAMPOS) {
    const h = resumo(hora, campo);
    const a = resumo(antes, campo);
    if (h && a && h.n >= 20 && a.n >= MINIMO) linhas.push(frase([`${nome} na última hora`, h], un), frase([`${nome} nas 24 horas antes`, a], un));
  }
  return linhas.length ? [...linhas, ...culpados(hora, 3)] : [];
}

const CURIOSIDADES = Object.freeze({
  ultimaHora,
  calorPorHora: ({ minutos }) => { const g = porGrupo(minutos, (r) => FAIXAS[Math.floor(new Date(r.t).getHours() / 6)], 'cpuTemp'); return g.length > 1 ? g.map((x) => frase(x, ' °C')) : []; },
  memoriaPorDia: ({ minutos }) => { const g = porGrupo(minutos, (r) => diaDe(r.t), 'mem'); return g.length > 2 ? g.slice(-7).map((x) => frase(x, '%')) : []; },
  calorNaSemana: (d) => semanas(d, 'cpuTemp'),
  processadorNaSemana: (d) => semanas(d, 'cpu'),
  memoriaNaSemana: (d) => semanas(d, 'mem'),
  placaNaSemana: (d) => semanas(d, 'gpu'),
  programasPesados: ({ minutos }) => culpados(minutos.filter((r) => finito(r.cpu) && r.cpu >= 60)),
  programasNaMemoria: ({ minutos }) => culpados(minutos.filter((r) => finito(r.mem) && r.mem >= 85)),
  clockBaixo: ({ minutos }) => {
    const baixo = minutos.filter((r) => finito(r.clockRatio) && r.clockRatio < 0.85 && finito(r.cpu) && r.cpu >= 50);
    const quente = resumo(baixo, 'cpuTemp');
    return baixo.length >= 10 ? [`${baixo.length} minutos com o processador ocupado e a frequência abaixo de 85% do normal`, ...(quente ? [frase(['temperatura nesses minutos', quente], ' °C')] : []), ...culpados(baixo, 3)] : [];
  },
  jogos: ({ sessoes }) => { const jogos = sessoes.filter((s) => s.data?.jogo); return jogos.length >= 3 ? jogos.slice(-8).map(linhaDaSessao) : []; },
  suspeitasDerrubadas: ({ conclusoes }) => { const c = conclusoes.filter((x) => x.derrubadas.length); return c.length >= 3 ? c.slice(-10).map((x) => `${x.sintoma}: não era ${x.derrubadas.join(', ')}`) : []; },
  relacoesSemCausa: ({ relacoes }) => (relacoes.length >= 2 ? relacoes.slice(-10).map((r) => `${r.de} e ${r.para} andam juntos (correlação ${Math.round(r.r * 100) / 100}${r.atraso ? `, ${r.atraso} min depois` : ''})`) : [])
});

const marcaDe = (linhas) => linhas.map((l) => l.replace(/\(?\d{1,9} min\)?/g, '').replace(/\d{1,20}\.\d{1,20}/g, (n) => String(Math.round(Number(n))))).join('|');

function curiosidades(dados) {
  return Object.entries(CURIOSIDADES).map(([id, contar]) => ({ id, dados: contar(dados) })).filter((c) => c.dados.length > 0)
    .map((c) => ({ ...c, marca: marcaDe(c.dados) }));
}

module.exports = { CURIOSIDADES, curiosidades, linhaDaSessao, linhasDaSurpresa };
