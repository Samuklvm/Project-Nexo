/*
 * Cliente da Biblioteca Global de Métodos de Teste (0.11.17, itens 30 e 31). Uma vez por dia:
 *  - baixa os métodos mais bem colocados para a classe de hardware deste PC e tira da biblioteca local os revogados;
 *    cada método baixado é conferido de novo aqui (mesma validação do criador e o hash BLAKE3 tem de bater), então
 *    nada da internet roda direto: o que entra é dado declarativo que passou pelas regras deste app;
 *  - só com a telemetria ligada (escolha da pessoa), publica os métodos da IA que decidiram um caso e vota no que viu
 *    (execuções e quantas decidiram). Nada da pessoa vai junto: nem conta, nem nome do PC, nem o código cru dele.
 * A lista vem da CDN (0.11.18, item 57), igual para todo mundo, e o placar para a classe deste PC é calculado aqui; sem a
 * CDN, o servidor manda a lista pronta.
 * deps: { lista() → biblioteca.json ou null, cloud: { testLibrary(method, route, body), testLibraryVoter() }, cortex: { metodos, adotarMetodo,
 * ajustarMetodos }, composer (electron/forge/test-composer.cjs), hw() → 'win32|amd|c16', telemetria() → boolean }
 */
'use strict';

const TC = require('./test-composer.cjs');

const MAX_ADOTAR = 5;
const MAX_ENVIOS = 5;

/** Classe de hardware sem nada que identifique o PC: sistema, fabricante do processador e faixa de núcleos. */
function hwClass({ platform = process.platform, cpuModel = '', cores = 0 } = {}) {
  const m = String(cpuModel).toLowerCase();
  const vendor = /amd|ryzen|epyc|athlon/.test(m) ? 'amd' : /intel|core|xeon|pentium|celeron/.test(m) ? 'intel' : /apple|arm|snapdragon|qualcomm/.test(m) ? 'arm' : 'outro';
  const n = Number(cores) || 0;
  const faixa = n >= 16 ? 'c16' : n >= 8 ? 'c8' : n >= 4 ? 'c4' : 'c2';
  return `${String(platform).replace(/[^a-z0-9]/g, '').slice(0, 10) || 'outro'}|${vendor}|${faixa}`;
}

const PESO_GLOBAL = 5; // PRIOR_K de server/src/routes/test-library.js

/** Os métodos da CDN em ordem para uma classe de hardware: o mesmo placar bayesiano do servidor. */
function ordenar(itens, classe) {
  return itens.filter((item) => item?.hw && typeof item.hw === 'object').map((item) => {
    let [runs, decisive, pcs] = [0, 0, 0];
    for (const [r, d, p] of Object.values(item.hw)) { runs += r; decisive += d; pcs += p; }
    const [aqui, decidiu] = item.hw[classe] || [0, 0];
    const media = (decisive + 1) / (runs + 2);
    return { hash: item.hash, protocolo: item.protocolo, pcs, score: Math.round(((decidiu + PESO_GLOBAL * media) / (aqui + PESO_GLOBAL)) * 1000) / 1000 };
  }).sort((a, b) => b.score - a.score || b.pcs - a.pcs || (a.hash < b.hash ? -1 : 1));
}

function createTestLibraryClient({ lista = async () => null, cloud, cortex, composer, hw, telemetria = () => false }) {
  const metodos = async () => (await cortex.metodos()) || { catalogo: [], itens: [] }; // o Cortex pode morar noutro processo

  /** Baixa e adota (validando aqui) os melhores para este hardware; remove os revogados. */
  async function sincronizar() {
    const classe = hw();
    const daCdn = await lista().catch(() => null);
    const data = daCdn ? { itens: ordenar(daCdn.itens, classe), revogados: daCdn.revogados } : await cloud.testLibrary('GET', `/v1/test-library?hw=${encodeURIComponent(classe)}`);
    const revogados = Array.isArray(data?.revogados) ? data.revogados.filter((h) => typeof h === 'string') : [];
    const { itens, catalogo } = await metodos();
    const locais = new Set(itens.map((m) => m.hash));
    const remover = revogados.filter((h) => locais.has(h));
    if (remover.length) await cortex.ajustarMetodos({ remover });
    let adotados = 0;
    let recusados = 0;
    for (const item of (Array.isArray(data?.itens) ? data.itens : []).slice(0, MAX_ADOTAR * 2)) {
      if (adotados >= MAX_ADOTAR) break;
      if (!item || typeof item.hash !== 'string' || revogados.includes(item.hash) || locais.has(item.hash)) continue;
      const v = composer.validar(item.protocolo, { benches: catalogo || [] });
      // O hash tem de bater com o protocolo como ESTE app o normaliza: qualquer diferença é recusa.
      if (!v.ok || v.hash !== item.hash || TC.hashDe(item.protocolo) !== item.hash) { recusados += 1; continue; }
      if (await cortex.adotarMetodo({ hash: v.hash, protocolo: v.protocolo })) adotados += 1;
    }
    return { ok: true, adotados, recusados, revogados: remover.length };
  }

  /** Publica e vota (só com a telemetria ligada). */
  async function publicar() {
    if (!telemetria()) return { ok: true, skipped: true };
    const voter = await cloud.testLibraryVoter();
    const classe = hw();
    const marcar = {};
    let enviados = 0;
    for (const m of (await metodos()).itens) {
      if (enviados >= MAX_ENVIOS) break;
      const runs = Math.min(50, Number(m.execucoes) || 0);
      const decisive = Math.min(runs, Number(m.decisivas) || 0);
      if (!runs || runs === m.votado) continue;
      const novo = m.origem === 'ia' && !m.publicado;
      if (novo && decisive < 1) continue; // só entra na Global o método que já decidiu um caso
      try {
        if (novo) await cloud.testLibrary('POST', '/v1/test-library', { protocolo: m.protocolo, hash: m.hash, hw: classe, voter, runs, decisive });
        else await cloud.testLibrary('POST', '/v1/test-library/vote', { hash: m.hash, hw: classe, voter, runs, decisive });
        marcar[m.hash] = { publicado: true, votado: runs };
        enviados += 1;
      } catch (e) {
        // Revogado (410) ou desconhecido (404) lá: não tenta mais com este número de execuções.
        if (e && (e.status === 410 || e.status === 404)) marcar[m.hash] = { votado: runs };
        else if (e && e.offline) break;
      }
    }
    if (Object.keys(marcar).length) await cortex.ajustarMetodos({ marcar });
    return { ok: true, enviados };
  }

  async function rodar() {
    const baixou = await sincronizar().catch((e) => ({ ok: false, erro: e?.message || String(e) }));
    const subiu = await publicar().catch((e) => ({ ok: false, erro: e?.message || String(e) }));
    return { baixou, subiu };
  }

  return { publicar, rodar, sincronizar };
}

module.exports = { createTestLibraryClient, hwClass, ordenar };
