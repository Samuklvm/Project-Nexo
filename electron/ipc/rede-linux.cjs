/*
 * Processo principal · a placa de rede no Linux (v0.11.21, item 24; regras em electron/linux/ajustes-rede.cjs). A pessoa
 * clica, digita a senha do sistema, e o Nexo mede: sem melhora, nada fica. A IA conhece os canais, mas não os usa.
 */
const { app } = require('electron');
const fs = require('fs');
const { createAjustesRede, itemDaRede } = require('../linux/ajustes-rede.cjs');
const { createMesa } = require('../linux/mesa.cjs');
const { fmtNumber, t } = require('../../src/i18n.js');

const CHAVE = 'rede.linux';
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
    const r = peca === 'fila' ? await ajustes.organizar() : await ajustes.responder();
    crumb('rede-linux', r.ficou ? 'ficou' : 'sem-ganho', r.item.peca);
    const ms = (n) => fmtNumber(n, { maximumFractionDigits: r.item.peca === 'fila' ? 0 : 2 });
    return { ...r, resumo: t(r.item.peca === 'fila' ? 'system.rede.linuxFilaMediu' : 'system.rede.linuxAvisosMediu', { antes: ms(r.antes), depois: ms(r.depois) }) };
  }));
  registerIpcHandler('rede-linux:desfazer', async (_event, item) => umaPorVez(async () => {
    if (!itemDaRede(item)) throw Object.assign(new Error(t('system.rede.linuxNaoDeu')), { daPessoa: true });
    return { ok: await ajustes.desfazer(item) };
  }));
};
