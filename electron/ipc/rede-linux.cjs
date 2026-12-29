/*
 * Processo principal · a placa de rede no Linux (v0.11.21, itens 24 e 71; regras em electron/linux/ajustes-rede.cjs). A pessoa
 * clica, digita a senha do sistema, e o Nexo mede: sem melhora, nada fica. A IA conhece os canais, mas não os usa.
 */
const { app } = require('electron');
const fs = require('fs');
const { createAjustesRede, itemDaRede } = require('../linux/ajustes-rede.cjs');
const { createMesa } = require('../linux/mesa.cjs');
const { fmtNumber, t } = require('../../src/i18n.js');

const CHAVE = 'rede.linux';
const PECAS = Object.freeze({
  fila: { testar: 'organizar', mediu: 'system.rede.linuxFilaMediu', casas: 0 },
  envio: { testar: 'enviar', mediu: 'system.rede.linuxEnvioMediu', casas: 0 },
  avisos: { testar: 'responder', mediu: 'system.rede.linuxAvisosMediu', casas: 2 }
});
const MOTIVOS = Object.freeze({
  recusado: 'system.rede.linuxSenhaFechada', ocupada: 'system.rede.linuxMesaOcupada', 'sem-permissao': 'system.rede.linuxSemPermissao',
  mudou: 'system.rede.linuxMudou', alguem: 'system.rede.linuxAlguem', recusou: 'system.rede.linuxRecusou', 'sem-resposta': 'system.rede.linuxSemEco'
});

module.exports = function instalar(nx) {
  const { IS_LINUX, abrirEstado, crumb, labState, registerIpcHandler, runCode } = nx;
  let ajustes = null;
  let andando = false;
  if (IS_LINUX) {
    const mesa = createMesa();
    app.on('will-quit', () => { void mesa.fechar(); });
    ajustes = createAjustesRede({
      fs: fs.promises, run: runCode, mesa, medir: nx.redeCarga.medir, ultima: nx.redeCarga.ultima,
      guardado: () => abrirEstado().load(CHAVE)?.value || null, guardar: (tudo) => abrirEstado().save(CHAVE, tudo)
    });
  }

  function motivo(erro) {
    if (erro.daPessoa) return erro.message;
    const chave = MOTIVOS[erro.motivo || erro.message];
    if (chave) return t(chave);
    return erro.motivo ? t('system.rede.linuxNaoDeu') : nx.redeCarga.frase(erro.message);
  }
  async function umaPorVez(tarefa) {
    if (!ajustes) throw new Error(t('system.rede.linuxNaoDeu'));
    if (andando) throw new Error(t('system.rede.diagnosticoRedeJaEstaRodando'));
    if (labState.running) throw new Error(t('system.rede.laboratorioEstaMedindoAgoraEspere'));
    andando = true;
    try { return await tarefa(); } catch (erro) {
      if (erro.message === 'parado') return { parado: true };
      crumb('rede-linux', 'falhou', String(erro.motivo || erro.message).slice(0, 80));
      throw new Error(motivo(erro));
    } finally { andando = false; }
  }

  registerIpcHandler('rede-linux:ver', async () => (ajustes ? ajustes.ver() : null));
  registerIpcHandler('rede-linux:testar', async (_event, peca) => umaPorVez(async () => {
    if (!Object.hasOwn(PECAS, peca)) throw Object.assign(new Error(t('system.rede.linuxNaoDeu')), { daPessoa: true });
    const { testar, mediu, casas } = PECAS[peca];
    const r = await ajustes[testar]();
    crumb('rede-linux', r.ficou ? 'ficou' : 'sem-ganho', r.item.peca);
    const ms = (n) => fmtNumber(n, { maximumFractionDigits: casas });
    return { ...r, resumo: t(mediu, { antes: ms(r.antes), depois: ms(r.depois) }) };
  }));
  registerIpcHandler('rede-linux:desfazer', async (_event, item) => umaPorVez(async () => {
    if (!itemDaRede(item)) throw Object.assign(new Error(t('system.rede.linuxNaoDeu')), { daPessoa: true });
    return { ok: await ajustes.desfazer(item) };
  }));
};
