/*
 * Telemetria viva em milissegundos (item 34, fatia 17.5): a saúde de cada modelo, medida em cada resposta.
 *
 * Por "provedor|modelo", médias móveis exponenciais (EWMA, alfa 0,3: as últimas respostas pesam mais) de:
 *   ttft (ms até o primeiro pedaço), tps (tokens por segundo depois do primeiro pedaço), e das taxas de
 *   sucesso, 429, 5xx, finish_reason "error" (o 200 OK que falha no meio) e JSON quebrado (ferramenta mal formada),
 *   mais a última cota lida (quota-guard). Nada sai do PC: é o que o roteador usa para escolher.
 * snapshot()/carregar() guardam e devolvem o estado (no máximo MAX_CHAVES modelos, os mais recentes).
 */
const ALFA = 0.3;
const MAX_CHAVES = 120;
const TAXAS = ['sucesso', 'e429', 'e5xx', 'eFinish', 'eJson'];

const ewma = (velho, novo, alfa) => (Number.isFinite(velho) ? velho + alfa * (novo - velho) : novo);
const r1 = (n) => Math.round(n * 10) / 10;
const r3 = (n) => Math.round(n * 1000) / 1000;

function createHealthMeter({ now = Date.now, alfa = ALFA } = {}) {
  let dados = new Map();
  const chaveDe = (provedor, modelo) => `${provedor}|${modelo}`;

  /**
   * Uma resposta (ou tentativa): { ok, ttftMs?, tokens?, duracaoMs?, status?, finish?, jsonFalhou?, cota? }
   */
  function registrar(provedor, modelo, r = {}) {
    const k = chaveDe(provedor, modelo);
    const d = dados.get(k) || { n: 0 };
    d.n += 1;
    d.at = now();
    if (Number.isFinite(r.ttftMs) && r.ttftMs >= 0) d.ttft = r1(ewma(d.ttft, r.ttftMs, alfa));
    const gerando = Number(r.duracaoMs) - (Number(r.ttftMs) || 0);
    if (r.ok && Number(r.tokens) > 0 && gerando > 50) d.tps = r1(ewma(d.tps, (Number(r.tokens) * 1000) / gerando, alfa));
    const st = Number(r.status) || 0;
    const ev = {
      sucesso: r.ok ? 1 : 0,
      e429: st === 429 ? 1 : 0,
      e5xx: st >= 500 || (!r.ok && st === 0) ? 1 : 0,
      eFinish: r.finish === 'error' ? 1 : 0,
      eJson: r.jsonFalhou ? 1 : 0
    };
    for (const t of TAXAS) d[t] = r3(ewma(d[t], ev[t], alfa));
    if (Number.isFinite(r.cota)) d.cota = r3(r.cota);
    dados.delete(k); // reinserir deixa os mais recentes no fim (corte por idade)
    dados.set(k, d);
    while (dados.size > MAX_CHAVES) dados.delete(dados.keys().next().value);
    return d;
  }
  const ler = (provedor, modelo) => dados.get(chaveDe(provedor, modelo)) || null;
  const todos = () => [...dados.entries()].map(([k, d]) => ({ provedor: k.split('|')[0], modelo: k.slice(k.indexOf('|') + 1), ...d }));
  const snapshot = () => Object.fromEntries(dados);
  function carregar(obj) {
    if (!obj || typeof obj !== 'object') return;
    const lista = Object.entries(obj).filter(([k, d]) => typeof k === 'string' && k.includes('|') && d && typeof d === 'object');
    dados = new Map(lista.slice(-MAX_CHAVES).map(([k, d]) => [k, { ...d }]));
  }
  return { registrar, ler, todos, snapshot, carregar };
}

module.exports = { createHealthMeter, ALFA, MAX_CHAVES };
