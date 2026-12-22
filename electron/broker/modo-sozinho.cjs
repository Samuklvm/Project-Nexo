/*
 * A permissão única do "Testar sozinho" (pedido do Samuel, 21/12/2026): ao ligar o modo, com a pessoa ali, o Nexo pede o
 * administrador uma vez. Ela vale enquanto o modo estiver ligado, também depois de reiniciar, e acaba quando ele é
 * desligado. Quem grava a permissão é a janela do Windows; o serviço de ajustes só confere.
 *
 * createModoSozinho({ broker, elevate }) →
 *   estado()                 → { servico, liberado } (guardado por um minuto)
 *   liberado()               → a permissão está valendo agora?
 *   liberar()                → pede a permissão, se faltar → { servico, liberado, recusou }
 *   mudar(patch, gravar)     → grava uma escolha da pessoa no Cortex; pede ao ligar o modo, tira ao desligar
 */
'use strict';

const GUARDAR_MS = 60000;

function createModoSozinho({ broker, elevate, now = Date.now }) {
  let lido = null;
  let pedindo = null;

  async function ler() {
    const s = broker ? await broker.status() : { ligado: false, verbos: [] };
    const valor = { servico: s.ligado && s.verbos.includes('job-start'), liberado: s.sozinho === true, conta: s.conta };
    lido = { at: now(), valor };
    return valor;
  }
  const atual = async () => (lido && now() - lido.at < GUARDAR_MS ? lido.valor : ler());
  const publico = ({ servico, liberado }) => ({ servico, liberado: servico && liberado });

  async function pedir() {
    const antes = await ler();
    if (!antes.servico || antes.liberado) return { ...publico(antes), recusou: false };
    const r = await elevate('solo-mode', { sid: antes.conta });
    return { ...publico(await ler()), recusou: r.declined === true };
  }
  /** Dois pedidos juntos (dois cliques, a tela e a conversa) abrem uma janela de permissão só. */
  function liberar() {
    pedindo ||= pedir().finally(() => { pedindo = null; });
    return pedindo;
  }

  async function tirar() {
    if ((await ler()).liberado) await broker.pedir('solo-off');
    lido = null;
  }

  async function acompanhar(permission) {
    try {
      if (permission === 'sozinho') await liberar(); else await tirar();
    } catch { lido = null; /* sem a permissão, o Cortex pede num cartão, com a pessoa ali */ }
  }
  async function mudar(patch, gravar) {
    const saida = await gravar(patch);
    if (saida?.ok === true && patch?.permission) await acompanhar(saida.settings?.permission);
    return saida;
  }

  return { estado: async () => publico(await atual()), liberado: async () => publico(await atual()).liberado, liberar, mudar };
}

module.exports = { createModoSozinho };
