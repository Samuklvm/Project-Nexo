/*
 * A internet sob carga (v0.11.20, item 66): as contas, sem rede. Segue a medida "Responsiveness under Working Conditions" do
 * IETF (draft-ietf-ippm-responsiveness-09): RPM = quantas idas e voltas cabem num minuto com a internet cheia.
 *
 *   rpm(sondas)          → idas e voltas por minuto, ou null com sonda de menos
 *   estavel(valores)     → os últimos quatro mal mudam (5%): a medida assentou
 *   resumir(sentido)     → { mbps, ping, rpm, confianca } de um lado (download ou envio)
 *   subida(medida)       → quantos ms o ping sobe com a internet cheia, no pior dos dois sentidos
 *   nivel(medida)        → 'ok' | 'aviso' | 'problema', por essa subida, que é o que um jogo sente
 *   checagem(medida, t)  → a linha do diagnóstico de rede, com o que mudar no roteador
 */
'use strict';

const PASSOS = 4; // MAD: quantos passos de um segundo contam
const TOLERANCIA = 0.05; // SDT
const APARO = 0.95; // TMP: os 5% piores ficam fora
const POUCO_MS = 30; // a mais no ping: até aqui, um jogo online não sente
const MUITO_MS = 100;
const VALE_POR_MS = 7 * 86400000; // depois disso, o diagnóstico não repete uma medida que pode ter mudado

const finitos = (lista) => lista.filter((n) => Number.isFinite(n) && n >= 0);

/** Média sem os 5% maiores; null sem amostra. */
function aparada(lista) {
  const v = finitos(lista).sort((a, b) => a - b);
  if (!v.length) return null;
  const ficam = v.slice(0, Math.max(1, Math.ceil(v.length * APARO)));
  return ficam.reduce((soma, n) => soma + n, 0) / ficam.length;
}

const mediana = (lista) => { const v = finitos(lista).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };

/**
 * sondas: { novas: [{ tcp, tls, http }], mesmas: [ms] }. "novas" abrem uma conexão só delas; "mesmas" pedem no meio de uma
 * conexão que está cheia. As duas metades valem igual.
 */
function rpm({ novas = [], mesmas = [] } = {}) {
  const partes = ['tcp', 'tls', 'http'].map((parte) => aparada(novas.map((s) => s[parte]))).filter((ms) => ms !== null);
  const nova = partes.length ? partes.reduce((a, b) => a + b, 0) / partes.length : null;
  const mesma = aparada(mesmas);
  if (!(nova > 0) || !(mesma > 0)) return null;
  return Math.round((60000 / nova + 60000 / mesma) / 2);
}

function estavel(valores) {
  const v = finitos(valores).slice(-PASSOS);
  if (v.length < PASSOS) return false;
  const media = v.reduce((a, b) => a + b, 0) / v.length;
  return media > 0 && Math.sqrt(v.reduce((a, n) => a + (n - media) ** 2, 0) / v.length) <= media * TOLERANCIA;
}

/** passos: um por segundo, { bytes, ms, novas, mesmas }. Só os últimos quatro entram na conta. */
function resumir(passos) {
  const ultimos = passos.slice(-PASSOS);
  const juntas = { novas: ultimos.flatMap((p) => p.novas), mesmas: ultimos.flatMap((p) => p.mesmas) };
  const ms = ultimos.reduce((soma, p) => soma + p.ms, 0);
  const vazao = (p) => (p.ms > 0 ? p.bytes * 8 / p.ms / 1000 : 0);
  const cheia = estavel(passos.map(vazao));
  const calma = estavel(passos.map((p) => rpm(p) ?? NaN));
  let confianca = 'baixa';
  if (cheia) confianca = calma ? 'alta' : 'media';
  return {
    mbps: ms > 0 ? ultimos.reduce((soma, p) => soma + p.bytes, 0) * 8 / ms / 1000 : 0,
    ping: mediana(juntas.novas.map((s) => s.ping)), rpm: rpm(juntas), confianca
  };
}

const SENTIDOS = ['download', 'envio'];
/** Quanto o ping sobe no pior dos dois sentidos; null sem medida. */
function subida({ parada, ...lados } = {}) {
  const extras = finitos(SENTIDOS.map((s) => (lados[s]?.ping ?? NaN) - (parada?.ping ?? NaN)).map((n) => Math.max(0, n)));
  return extras.length ? Math.max(...extras) : null;
}

function nivel(medida) {
  const extra = subida(medida);
  if (extra === null) return null;
  if (extra > MUITO_MS) return 'problema';
  return extra > POUCO_MS ? 'aviso' : 'ok';
}

/** Os 90% que se põe no roteador: a fila passa a ficar nele, onde dá para organizar. */
const limite = (mbps) => Math.max(1, Math.floor(mbps * 0.9));

function checagem(medida, { t, fmtNumber, agora = Date.now() }) {
  const level = agora - (medida?.at ?? 0) <= VALE_POR_MS ? nivel(medida) : null;
  if (!level) return null;
  const ms = (n) => (Number.isFinite(n) ? `${Math.round(n)} ms` : t('system.rede.semResposta'));
  const medido = t('system.rede.cargaMedido', { parada: ms(medida.parada.ping), download: ms(medida.download?.ping), envio: ms(medida.envio?.ping) });
  if (level === 'ok') return { id: 'carga', level, title: t('system.rede.cargaBoa'), detail: medido };
  const conselho = t('system.rede.cargaConselho', { download: fmtNumber(limite(medida.download?.mbps ?? 0)), envio: fmtNumber(limite(medida.envio?.mbps ?? 0)) });
  return { id: 'carga', level, title: t('system.rede.cargaRuim'), detail: `${medido} ${conselho}` };
}

module.exports = { PASSOS, SENTIDOS, aparada, checagem, estavel, limite, mediana, nivel, resumir, rpm, subida };
