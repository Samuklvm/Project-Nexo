/*
 * O que só o serviço de ajustes consegue ler com a tela do Nexo sem administrador (v0.11.18, item 59): a saúde dos
 * discos, o BitLocker e as telas azuis. E o adiamento do Windows Update, que grava em HKLM.
 *
 * createLeituras({ broker }) → { saude, bitlocker, telasAzuis, pedidos, temporizadores, inicioDoWindows, adiarUpdate,
 * desfazerUpdate }: cada uma devolve null
 * quando o serviço não existe ou não respondeu, e quem chama segue pelo caminho antigo.
 * comSaude(discos, saude, { wmi }) → a lista de discos completada pelo número de cada um; o que já foi lido fica.
 */
'use strict';

const texto = (valor, limite) => (typeof valor === 'string' ? valor.slice(0, limite) : null);
const inteiro = (valor, max) => (Number.isSafeInteger(valor) && valor >= 0 && valor <= max ? valor : null);
const lista = (valor) => (Array.isArray(valor) ? valor.filter((item) => item && typeof item === 'object') : []);
const DRIVER = /^[\w.\- ]{1,76}\.(sys|dll|exe)$/i;

function limparTelaAzul(d) {
  const arquivo = texto(d.arquivo, 80);
  if (!arquivo || !/^[\w.\- ()]+$/.test(arquivo) || inteiro(d.bugcheck, 0xffffffff) === null || !inteiro(d.at, 8.64e15)) return null;
  return {
    arquivo, at: d.at, quando: inteiro(d.quando, 8.64e15), bugcheck: d.bugcheck,
    params: (Array.isArray(d.params) ? d.params : []).filter((p) => /^0x[0-9a-f]{1,16}$/.test(p)).slice(0, 4),
    modulos: lista(d.modulos).filter((m) => DRIVER.test(m.nome) && inteiro(m.hits, 1e6)).slice(0, 8).map(({ nome, hits }) => ({ nome, hits }))
  };
}

function createLeituras({ broker }) {
  const pedir = async (verb, args) => {
    if (!broker) return null;
    try { const r = await broker.pedir(verb, args, { timeout: 45000 }); return r.ok === true ? r : null; } catch { return null; }
  };
  // Imunidade, análise profunda e guarda do reinício pedem quase juntas: uma leitura serve às três por um minuto.
  let guardada = null;
  async function saude() {
    if (!guardada || Date.now() - guardada.at > 60000) {
      const atual = { at: Date.now(), valor: pedir('health') };
      guardada = atual;
      if (!(await atual.valor) && guardada === atual) guardada = null;
      return atual.valor;
    }
    return guardada.valor;
  }
  return {
    saude,
    bitlocker: async () => (await saude())?.bitlocker || null,
    telasAzuis: async () => { const r = await pedir('crash-dumps'); return r && lista(r.despejos).map(limparTelaAzul).filter(Boolean).slice(0, 12); },
    adiarUpdate: async (hours) => { const r = await pedir('update-pause', { hours }); return r && Number.isFinite(Date.parse(r.until)) ? { ate: Date.parse(r.until) } : null; },
    /** Quem pediu para o PC ficar acordado; null sem o serviço (powercfg /requests só responde a administradores). */
    pedidos: async () => { const r = await pedir('power-requests'); return r && (Array.isArray(r.names) ? r.names : []).filter((nome) => /^[\w.+() -]{1,80}$/.test(nome)).slice(0, 12); },
    temporizadores: async () => inteiro((await pedir('wake-timers'))?.count, 100),
    /** Os eventos de início do Windows (100 a 103), como vieram; null sem o serviço. */
    inicioDoWindows: async () => { const r = await pedir('boot-events'); return r && Array.isArray(r.eventos) ? r.eventos : null; },
    desfazerUpdate: async () => Boolean(await pedir('update-resume'))
  };
}

function comSaude(discos, saude, completar) {
  const porNumero = new Map(lista(saude?.discos).map((disco) => [Number(disco.n), disco]));
  return (Array.isArray(discos) ? discos : discos ? [discos] : []).map((disco) => {
    const lido = disco && Number.isInteger(Number(disco.n)) ? porNumero.get(Number(disco.n)) : null;
    return lido ? { ...disco, ...completar(lido, disco) } : disco;
  });
}

module.exports = { comSaude, createLeituras, limparTelaAzul };
