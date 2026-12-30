/*
 * A lista compartilhada de drivers, do lado deste PC (v0.11.21, fatia 21.5).
 *  - Recebe: as versões que deram problema em vários PCs com a mesma peça (drivers.json, na CDN, igual para todo mundo). O cartão
 *    da peça deixa de sugerir essa versão, mas a pessoa ainda pode instalar. Nada do PC sai para ler a lista.
 *  - Manda, só com a telemetria ligada: o modelo do chip, a versão e como a instalação feita pelo Nexo se saiu. Sem número de série,
 *    sem marca do PC, sem conta. O que foi instalado com a telemetria desligada nunca sai.
 *
 * createMalha({ ler, gravar, telemetria, enviar, doc, videoParou, now })
 *   ler()/gravar(v): os relatos deste PC; telemetria(): async → boolean; enviar(relatos): async; doc(): a drivers.json guardada
 *   videoParou(): as horas em que o driver de vídeo parou de responder, ou null sem leitura
 *   .instalou({ cartao, pecas, versao, guid, video })     .deuErrado({ cartao, como, ... })     .rodar() → manda o que está pronto
 *   .problemas(aparelhos) → { 'nome da peça': [{ versao, pcs, ruins }] }                        .dicas(peca) → guids do Catálogo
 */
'use strict';
const { searchTerms } = require('../ms-catalog.cjs');

const DIA = 24 * 3600 * 1000;
const ESPERA = 7 * DIA; // uma semana sem problema: deu certo
const GUARDA = 90 * DIA;
const MAX_RELATOS = 20;
const MAX_ENTRADAS = 200;
/** As mesmas regras de server/src/routes/drivers-mesh.js. */
const PECA = /^(?:ACPI\\[A-Z]{3,4}[0-9A-F]{4}|[A-Z]{2,10}\\[A-Z]{2,6}_[0-9A-Z]{2,4}(?:&[A-Z]{2,6}_[0-9A-Z]{2,4}){0,4})$/;
const VERSAO = /^\d[\w.,-]{0,39}$/;
const GUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const lista = (valor) => (Array.isArray(valor) ? valor : []);
/** O modelo do chip de uma peça ("PCI\VEN_10EC&DEV_8125"), ou null. */
function chipDe(hwids) {
  const curto = searchTerms(lista(hwids)).at(-1);
  return PECA.test(String(curto)) ? curto : null;
}
const inteiro = (n) => Number.isInteger(n) && n > 0;
/** O formato da drivers.json: o que não bate derruba a lista inteira, e vale a cópia anterior. */
const formato = (doc) => doc?.v === 1 && Array.isArray(doc.ruins) && Array.isArray(doc.catalogo)
  && doc.ruins.every((r) => PECA.test(r?.peca) && VERSAO.test(r.versao) && inteiro(r.pcs) && inteiro(r.ruins) && r.ruins <= r.pcs)
  && doc.catalogo.every((c) => PECA.test(c?.peca) && Array.isArray(c.guids) && c.guids.every((g) => GUID.test(g)));

function createMalha({ ler, gravar, telemetria, enviar, doc = () => null, videoParou = () => null, now = () => Date.now() }) {
  const guardados = () => lista(ler()).filter((e) => e && PECA.test(e.peca) && now() - e.at < GUARDA);
  const entradas = ({ cartao, pecas, versao, guid = null, video = false }, resultado) => (VERSAO.test(String(versao)) ? [...new Set(lista(pecas).map((hwids) => chipDe(hwids)).filter(Boolean))] : [])
    .map((peca) => ({ cartao, peca, versao, guid: GUID.test(String(guid)) ? guid : null, video, at: now(), resultado, enviado: false }));

  /** Instalou uma versão nova: começa a semana de espera. A versão anterior do mesmo cartão, se ainda esperava, sai. */
  async function instalou(oque) {
    if (!(await telemetria())) return;
    const novas = entradas(oque, null);
    const repetida = (e) => novas.some((n) => n.peca === e.peca && n.versao === e.versao);
    gravar([...guardados().filter((e) => !repetida(e) && (e.cartao !== oque.cartao || e.resultado)), ...novas].slice(-MAX_ENTRADAS));
  }
  /** `como`: 'voltou' | 'tela' | 'parou'. Sem a versão (peça que não ligou depois de reiniciar), vale a última instalada no cartão. */
  async function deuErrado({ cartao, como, versao = null, ...resto }) {
    if (!(await telemetria())) return;
    const todos = guardados();
    const doCartao = todos.filter((e) => e.cartao === cartao);
    const alvo = versao ?? doCartao.at(-1)?.versao;
    const conhecidos = doCartao.filter((e) => e.versao === alvo);
    const ruins = conhecidos.length ? conhecidos : entradas({ ...resto, cartao, versao: alvo }, null);
    gravar([...todos.filter((e) => !conhecidos.includes(e)), ...ruins.map((e) => ({ ...e, resultado: como, enviado: false }))].slice(-MAX_ENTRADAS));
  }

  /** O driver de vídeo parou de responder na semana depois da instalação, e na semana de antes não parava. */
  function travou(e, paradas) {
    const entre = (de, ate) => paradas.some((hora) => hora >= de && hora < ate);
    return e.video && entre(e.at, e.at + ESPERA) && !entre(e.at - ESPERA, e.at);
  }
  function decidir(e, paradas) {
    if (e.resultado) return e;
    if (paradas && travou(e, paradas)) return { ...e, resultado: 'travou' };
    // Vídeo sem a leitura dos eventos espera por ela: dizer "deu certo" sem ter olhado seria chute.
    return now() - e.at >= ESPERA && (paradas || !e.video) ? { ...e, resultado: 'bom' } : e;
  }
  async function rodar() {
    if (!(await telemetria())) { if (lista(ler()).length) gravar([]); return 0; }
    const paradas = videoParou();
    const todos = guardados().map((e) => decidir(e, paradas));
    const prontos = todos.filter((e) => e.resultado && !e.enviado).slice(0, MAX_RELATOS);
    gravar(todos);
    if (!prontos.length) return 0;
    await enviar(prontos.map(({ peca, versao, resultado, guid }) => ({ peca, versao, resultado, guid })));
    // Relê: enquanto o envio corria, uma peça pode ter dado problema. Só o que saiu igual conta como enviado.
    gravar(guardados().map((e) => (prontos.some((p) => p.peca === e.peca && p.versao === e.versao && p.resultado === e.resultado) ? { ...e, enviado: true } : e)));
    return prontos.length;
  }

  function problemas(aparelhos) {
    const ruins = new Map();
    for (const { peca, versao, pcs, ruins: quantos } of doc()?.ruins ?? []) ruins.set(peca, [...(ruins.get(peca) ?? []), { versao, pcs, ruins: quantos }]);
    if (!ruins.size) return {};
    return Object.fromEntries(lista(aparelhos).map((a) => [a.name, ruins.get(chipDe(a.hwids))]).filter(([, achados]) => achados));
  }
  const dicas = (hwids) => { const peca = chipDe(hwids); return (peca && doc()?.catalogo.find((c) => c.peca === peca)?.guids) || []; };

  return { instalou, deuErrado, rodar, problemas, dicas };
}

module.exports = { chipDe, createMalha, formato };
