/*
 * Hooks do Nexo (v0.11.19, fatia 19.3, item 34): três momentos em que uma regra fixa do app entra no caminho da IA.
 *
 *   PreToolUse    antes de uma ferramenta rodar. Devolver um texto barra a ferramenta e o texto é o motivo.
 *   PostToolUse   depois. Devolver um objeto troca os dados que a IA vai ler.
 *   OnGameFocus   um jogo veio para a frente.
 *
 * São determinísticos: função do próprio Nexo, registrada na abertura. Nenhum hook vem de fora, nunca: nem de arquivo,
 * de texto, de um SKILL.md, de um servidor MCP ou das configurações. Depois de selar() a lista não muda mais, e tentar
 * mexer nela é erro.
 *
 * Um hook que falha fecha a porta: o PreToolUse com erro barra a ferramenta; o PostToolUse com erro descarta os dados.
 */
'use strict';

const EVENTOS = Object.freeze(['PreToolUse', 'PostToolUse', 'OnGameFocus']);
const PRAZO_MS = 3000;

class HookExterno extends Error {
  constructor(message) { super(message); this.name = 'HookExterno'; this.code = 'HOOK_EXTERNO'; }
}

function criarHooks({ log = () => {}, motivoDoErro = () => 'Uma regra do Nexo falhou, então isto não rodou.' } = {}) {
  const listas = Object.fromEntries(EVENTOS.map((e) => [e, []]));
  let selado = false;

  function registrar(evento, nome, fn) {
    if (selado) throw new HookExterno('A lista de hooks já foi fechada na abertura do app.');
    if (!EVENTOS.includes(evento)) throw new HookExterno(`Evento desconhecido: ${String(evento).slice(0, 40)}.`);
    if (typeof fn !== 'function') throw new HookExterno('Hook externo bloqueado: só uma função do próprio Nexo pode ser registrada.');
    listas[evento].push(Object.freeze({ nome: String(nome).slice(0, 40), fn }));
  }
  function selar() { selado = true; for (const e of EVENTOS) Object.freeze(listas[e]); Object.freeze(listas); }

  function comPrazo(fn, contexto) {
    let relogio;
    const corte = new Promise((_resolve, reject) => { relogio = setTimeout(() => reject(new Error('demorou demais')), PRAZO_MS); relogio.unref?.(); });
    return Promise.race([Promise.resolve().then(() => fn(contexto)), corte]).finally(() => clearTimeout(relogio));
  }

  /** null = pode rodar; texto = o motivo de não rodar. O primeiro que barra decide. */
  async function antes(contexto) {
    for (const { nome, fn } of listas.PreToolUse) {
      try {
        // eslint-disable-next-line no-await-in-loop -- na ordem em que foram registrados
        const motivo = await comPrazo(fn, Object.freeze({ ...contexto }));
        if (motivo) return String(motivo).slice(0, 300);
      } catch (e) { log('hook', `${nome} (antes) falhou: ${String(e?.message || e).slice(0, 200)}`); return motivoDoErro(); }
    }
    return null;
  }
  /** Os dados que a IA lê, depois de passar por todos. */
  async function depois(contexto) {
    let { dados } = contexto;
    for (const { nome, fn } of listas.PostToolUse) {
      try {
        // eslint-disable-next-line no-await-in-loop -- cada um recebe o que o anterior deixou
        const novo = await comPrazo(fn, Object.freeze({ ...contexto, dados }));
        if (novo !== undefined) dados = novo;
      } catch (e) { log('hook', `${nome} (depois) falhou: ${String(e?.message || e).slice(0, 200)}`); return undefined; }
    }
    return dados;
  }
  function jogoNaFrente(contexto = {}) {
    for (const { nome, fn } of listas.OnGameFocus) {
      Promise.resolve().then(() => fn(contexto)).catch((e) => log('hook', `${nome} (jogo) falhou: ${String(e?.message || e).slice(0, 200)}`));
    }
  }
  return Object.freeze({ antes, depois, jogoNaFrente, nomes: () => Object.fromEntries(EVENTOS.map((e) => [e, listas[e].map((h) => h.nome)])), registrar, selado: () => selado, selar });
}

module.exports = { EVENTOS, HookExterno, criarHooks };
