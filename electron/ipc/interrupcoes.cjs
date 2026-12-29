/*
 * Processo principal · como a placa chama o processador (0.11.21, item 16; regras em electron/windows/irq-msix.cjs).
 *
 * A mudança só vale depois de reiniciar, então quem cuida da volta é o serviço de ajustes, que abre antes da tela: se
 * ninguém disser que o PC abriu bem, ele devolve tudo sozinho em até dois inícios. Quem diz é esta parte, e só com alguém
 * usando o PC: cinco minutos com o teclado ou o mouse mexendo. Uma tela preta não tem ninguém na frente dela.
 */
const { app, powerMonitor } = require('electron');
const Irq = require('../windows/irq-msix.cjs');

const VERBO = 'irq-guard';
const OLHAR_MS = 60000;
const PRESENTE_S = 60;
const MINUTOS = 5;

module.exports = function instalar(nx) {
  const { broker, crumb, optimizerSystem, runCode } = nx;
  const win = process.platform === 'win32';
  const temServico = async () => win && Boolean(broker) && (await broker.status()).verbos.includes(VERBO);
  const pedir = (action) => broker.pedir(VERBO, { action });
  const mesma = (record, { device, what }) => record.kind === 'irq' && record.ok && !record.undone && record.target?.what === what && String(record.target?.device).toLowerCase() === device.toLowerCase();

  /** O que dá para oferecer neste PC. Sem o serviço não há quem devolva sozinho, então não há oferta. */
  async function sugestoes() {
    if (!await temServico()) return [];
    const lido = await runCode(nx.coletor, ['--irq'], 15000).catch(() => null);
    return lido?.code === 0 ? Irq.sugestoes(Irq.doColetor(lido.stdout)) : [];
  }

  /** O serviço devolveu sozinho: sai do registro das otimizações, e o cartão conta. */
  async function voltaram(devolvidas) {
    const { runs } = await optimizerSystem.loadStore();
    for (const run of runs) {
      const records = run.records.filter((record) => devolvidas.some((d) => mesma(record, d)));
      if (!records.length) continue;
      for (const record of records) Object.assign(record, { undone: true, undoneAt: Date.now() });
      // eslint-disable-next-line no-await-in-loop -- o registro é um arquivo só
      await optimizerSystem.saveRun(run);
      nx.adiados.voltouSozinho(run.id, records);
    }
    crumb('interrupcoes', 'voltou-sozinha', String(devolvidas.length));
    await pedir('seen');
  }

  let presentes = 0;
  async function olhar({ esperando = null } = {}) {
    if (app.isQuitting) return;
    if (!esperando) {
      const estado = await pedir('status');
      if (estado.returned.length) await voltaram(estado.returned);
      if (!estado.waiting.length || !estado.boots) return; // nada mudou, ou o PC ainda não reiniciou
      const { runs } = await optimizerSystem.loadStore();
      // Uma mudança que o Nexo não tem anotada não pode ficar: sem confirmação, o serviço devolve.
      if (!estado.waiting.every((e) => runs.some((run) => run.records.some((record) => mesma(record, e))))) return;
    }
    if (powerMonitor.getSystemIdleTime() < PRESENTE_S) presentes += 1;
    if (presentes < MINUTOS) { setTimeout(() => { void seguro(olhar({ esperando: true })); }, OLHAR_MS).unref?.(); return; }
    await pedir('confirm');
    crumb('interrupcoes', 'confirmada', '');
  }
  const seguro = (promessa) => promessa.catch((erro) => crumb('interrupcoes', 'falhou', String(erro.message).slice(0, 80)));

  if (win) app.whenReady().then(() => { setTimeout(() => { void seguro(temServico().then((tem) => (tem ? olhar() : null))); }, OLHAR_MS).unref?.(); }).catch(() => {});
  nx.interrupcoes = { olhar, sugestoes };
};
