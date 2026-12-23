/*
 * Cortex · de onde vem o que ele usa (v0.11.20, fatia 20.3; as regras são de ../ppmf.cjs).
 *
 *  - caiu(r)             a lembrança se apoiava numa conclusão que foi corrigida: não volta a ser usada
 *  - serve(r)            ainda pode ser lembrada (não caiu e não passou do prazo)
 *  - derrubarDerivadas   o que cai junto com uma conclusão corrigida, com o recibo de cada uma
 *  - ajusteLiberado      um ajuste sugerido pela internet pode ser testado sozinho agora?
 * Parte do orquestrador src/cortex/index.cjs.
 */
'use strict';

const Ppmf = require('../ppmf.cjs');

const DERIVADAS = ['reflexao', 'lembranca'];
const RECIBOS = 20;
const FRACA = Ppmf.CLASSES.LLM_INFERENCE.forca;

function instalarProcedencia(cerebro) {
  const { config, memory, now } = cerebro;

  let lidas = { ultima: 0, ids: new Set() };
  function caidas() {
    const ultima = memory.latest('retificacao')?.id || 0;
    if (ultima !== lidas.ultima) lidas = { ultima, ids: new Set(memory.list('retificacao', { limit: 5000 }).flatMap((r) => r.data?.caidas || [])) };
    return lidas.ids;
  }
  const caiu = (r) => caidas().has(r.id);
  /** Medição e teste contam o passado para sempre; dedução da IA e dica da internet vencem. */
  function serve(r) {
    if (caiu(r)) return false;
    const classe = Ppmf.classeDe(r);
    return Ppmf.forca(classe) > FRACA || Ppmf.valendo({ classe, at: r.at }, now());
  }

  /** original: a conclusão corrigida. -> { caidas: [ids], recibos: [hashes] } */
  function derrubarDerivadas(original) {
    const usa = (r) => (r.data?.folhas || []).find((nome) => nome === `registro:${original.id}` || (nome.startsWith('registro:') && memory.registro(Number(nome.slice(9)))?.inv === original.inv));
    const achadas = DERIVADAS.flatMap((kind) => memory.list(kind, { since: original.at, limit: 5000 })).filter((r) => !caiu(r)).map((r) => ({ r, fonte: usa(r) })).filter((x) => x.fonte);
    return {
      caidas: achadas.map((x) => x.r.id),
      recibos: achadas.slice(0, RECIBOS).map((x) => memory.procedencia?.provar(x.r, x.fonte)).filter(Boolean)
    };
  }

  /** Tudo o que este PC sabe a favor de testar o ajuste, além da ideia da internet. */
  function fontesDoAjuste(knob, ideia) {
    const alvo = `ajuste:${knob}`;
    const corrigidas = new Set(memory.list('retificacao', { limit: 5000 }).map((r) => r.ref));
    const doPc = [
      ...memory.list('conclusao', { limit: 1000 }).filter((r) => r.data?.verdict?.winner === alvo && !corrigidas.has(r.id)),
      ...memory.list('proposta', { limit: 2000 }).filter((r) => r.data?.knob === knob && r.data.verdict === 'melhorou')
    ].map((r) => ({ classe: Ppmf.classeDe(r), at: r.at, raiz: `registro:${r.id}` }));
    // Quem escolheu "pedir antes" ainda vai responder um cartão sobre este ajuste: a autorização é dela.
    const daPessoa = config().permission === 'pedir' ? [{ classe: 'USER_CONFIRMED', at: now(), raiz: 'pessoa' }] : [];
    return [{ classe: 'EXTERNAL_WEB', at: Number(ideia.visto || ideia.at) || 0, raiz: String(ideia.fonte || 'internet') }, ...doPc, ...daPessoa];
  }
  const ajusteLiberado = (knob, risco, ideia) => Ppmf.autoriza({ risco, fontes: fontesDoAjuste(knob, ideia), agora: now() });

  Object.assign(cerebro, { ajusteLiberado, caiu, derrubarDerivadas, serve });
}

module.exports = { instalarProcedencia };
