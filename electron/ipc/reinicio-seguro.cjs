/*
 * Processo principal · reiniciar o PC sem perder nada (0.11.19, itens 58, 59 e 65). Junta as leituras deste PC e
 * entrega para as regras: o que espera um reinício (electron/system/pending-reboot.cjs), se é uma boa hora
 * (safe-reboot-guard.cjs) e o reinício que não força programa a fechar (reiniciar.cjs).
 *
 * Quem reinicia é sempre a pessoa: "system:restart" vem de um botão. Se algo se perderia, a resposta é o motivo, e só
 * um segundo clique ("mesmoAssim") segue.
 */
const { app, powerMonitor } = require('electron');
const { createPendingReboot } = require('../system/pending-reboot.cjs');
const { avaliar, lerColetor } = require('../system/safe-reboot-guard.cjs');
const { createReiniciar } = require('../system/reiniciar.cjs');
const { createInhibit } = require('../linux/inhibit.cjs');
const { interpretarSom } = require('../linux/som.cjs');
const { linuxTool } = require('../system-path.cjs');
const { t } = require('../../src/i18n.js');

const COLETOR_MS = 12000;
const VAZIO = { estado: null, som: null, microfone: null, janelas: null };

module.exports = function instalar(nx) {
  const { crumb, elevate, noteInterruption, registerIpcHandler, runCode, runPowerShellCode, sendToWindow } = nx;
  const win = process.platform === 'win32';
  const linux = process.platform === 'linux';
  const pendente = createPendingReboot({ runPowerShell: runPowerShellCode });
  const inibidores = linux ? createInhibit({ run: runCode }) : null;
  const contagem = createReiniciar({ run: runCode });

  async function doWindows() {
    const [coletor, pedidos] = await Promise.all([
      runCode(nx.coletor, ['--reboot-check'], COLETOR_MS).catch(() => null),
      nx.leituras.pedidos()
    ]);
    return { ...(coletor?.code === 0 ? lerColetor(coletor.stdout) : VAZIO), pedidos };
  }
  async function doLinux() {
    const pwDump = linuxTool('pw-dump');
    const [som, lista] = await Promise.all([pwDump ? runCode(pwDump, [], 8000) : null, inibidores.listar()]);
    return { ...VAZIO, ...(som?.code === 0 ? interpretarSom(som.stdout) : {}), inibidores: lista };
  }

  /** O que o Nexo está fazendo agora e não pode ser cortado (as ações longas seguram o PC acordado: electron/ipc/vida.cjs). */
  const trabalhos = () => nx.energia.status().motivos.filter((canal) => !canal.startsWith('reboot:'));

  async function conferir(opcoes) {
    const lido = win ? await doWindows() : linux ? await doLinux() : VAZIO;
    return avaliar({
      ...lido, ociosoS: powerMonitor?.getSystemIdleTime?.(), testes: trabalhos(),
      ignorar: [process.pid, ...app.getAppMetrics().map((m) => m.pid)]
    }, opcoes);
  }

  /** Um clique da pessoa: confere e só segue se nada se perde, ou se ela já viu o motivo e confirmou. */
  async function comClique(options, seguir) {
    if (options?.mesmoAssim !== true) {
      const hora = await conferir({ clique: true });
      if (!hora.livre) return { bloqueado: true, ...hora };
    }
    // Um teste do Cortex em andamento devolve os valores de antes primeiro: reiniciar no meio deixaria o PC com eles.
    await nx.yieldCortex?.();
    return seguir();
  }

  async function reiniciarNaBios() {
    nx.pontoDeRetomada('reiniciar');
    const answer = await elevate('restart-firmware', {});
    if (answer.declined) return { declined: true };
    if (!answer.result?.ok) throw new Error(answer.result?.note || t('system.otimizador.estePcNaoAceitouReiniciar'));
    return { ok: true };
  }
  async function reiniciarPeloSistema() {
    // No Linux quem reinicia é a área de trabalho: ela pergunta a cada programa aberto.
    nx.pontoDeRetomada('reiniciar');
    if (linux && await inibidores.reiniciar()) return { ok: true, peloSistema: true };
    throw new Error(t('system.otimizador.reiniciePeloMenuSistema'));
  }

  registerIpcHandler('system:reboot-info', async () => {
    const [espera, hora] = await Promise.all([pendente.ler(), conferir({ clique: true })]);
    return { ...espera, ...hora, at: contagem.quando() };
  });
  registerIpcHandler('system:restart', async (_event, options) => {
    if (!win) return reiniciarPeloSistema();
    return comClique(options, () => (options?.firmware === true ? reiniciarNaBios() : contagem.pedir({
      antes: () => nx.pontoDeRetomada('reiniciar'),
      falhou: (motivo) => {
        noteInterruption('reiniciar', motivo, { motivo });
        sendToWindow('system:restart-failed', { message: t(motivo === 'outra-conta' ? 'system.reinicio.outraContaAberta' : 'system.otimizador.windowsNaoAceitouReiniciarAgora') });
      }
    })));
  });
  registerIpcHandler('system:restart-abort', async () => {
    if (contagem.cancelarPedido()) crumb('reinicio', 'cancelado');
    return { ok: true };
  });

  nx.reinicioSeguro = { comClique, conferir, contagem, inibidores, pendente: pendente.ler };
};
