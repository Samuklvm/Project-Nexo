/*
 * Medição de FPS com o PresentMon (Intel, licença MIT), executado como processo filho SOMENTE quando o usuário pede.
 * O PresentMon lê eventos de apresentação do Windows (ETW) do programa escolhido; nada disso sai do computador.
 * Requisito do próprio PresentMon: usuário no grupo "Performance Log Users" ou administrador.
 */
const { spawn } = require('child_process');
const readline = require('readline');
const Fps = require('../src/fps.js');
const { createSismografo } = require('../src/cortex/motores/sismografo.js');
const { t } = require('../src/i18n.js');
const { monotonico } = require('./windows/pulso-100hz.cjs');

const SESSION = 'NexoFPS';
const ATRASO_MAX_MS = 60000;
const QUASE_NUNCA = 0.1; // o jogo costuma entregar direto à tela: um quadro que não foi é notícia
const accessHint = () => t('system.fps.windowsNegouAcessoAosEventos');

function createFpsRunner({ spawnFn = spawn, emit = () => {}, platform = process.platform, relogio = monotonico, now = Date.now, hz = () => null } = {}) {
  let child = null;
  let timer = null;
  // Acumulador sem limite: a sessão inteira entra no resumo (antes, só os primeiros 400 mil quadros).
  let frames = Fps.createAccumulator();
  let sismografo = createSismografo();
  let rolling = null;
  let parser = null;
  let startedAt = 0;
  let notes = [];
  let exePath = '';

  function fail(code, message) { emit('fps:error', { code, message }); }

  function terminateSession() {
    if (!exePath) return;
    try {
      const cleaner = spawnFn(exePath, ['--terminate_existing_session', '--session_name', SESSION], { windowsHide: true, stdio: 'ignore' });
      cleaner.on?.('error', () => {});
    } catch { /* a sessão ETW some sozinha quando o processo termina */ }
  }

  /** O pior quadro do último segundo: a hora em que ele acabou e quanto dele foi da placa e do jogo. */
  function piorQuadro() {
    const pior = rolling.pior();
    if (!pior) return {};
    const haMs = relogio() - pior.fim; // o PresentMon e o Node leem o mesmo contador do processador
    return {
      ...(haMs >= -50 && haMs < ATRASO_MAX_MS ? { worstEm: now() - Math.max(0, haMs) } : {}),
      ...(Number.isFinite(pior.gpuBusy) || Number.isFinite(pior.cpuBusy) ? { quadro: { cpu: pior.cpuBusy, gpu: pior.gpuBusy, desviou: pior.caminho === 'composto' && frames.composto() < QUASE_NUNCA } } : {})
    };
  }

  function start({ exe, pid }) {
    if (platform !== 'win32') throw new Error(t('system.fps.medicaoFpsSoExisteWindows'));
    if (child) throw new Error(t('system.fps.medicaoFpsJaEstaAndamento'));
    if (!exe) throw new Error(t('system.fps.componentePresentmonNaoFoiEncontrado'));
    if (!Number.isInteger(pid) || pid < 4 || pid > 4194304) throw new Error(t('system.fps.processoInvalidoMedirFps'));
    exePath = exe;
    parser = Fps.createFrameParser();
    rolling = Fps.createRolling(1000);
    frames = Fps.createAccumulator({ hz: hz() });
    sismografo = createSismografo();
    notes = [];
    startedAt = Date.now();
    const args = ['--process_id', String(pid), '--output_stdout', '--no_console_stats', '--stop_existing_session', '--session_name', SESSION, '--terminate_on_proc_exit', '--qpc_time_ms'];
    const spawned = spawnFn(exe, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    child = spawned;

    const onLine = (line) => {
      const frame = parser.push(line);
      if (frame) { frames.push(frame); rolling.push(frame); sismografo.quadro(frame.ms); return; }
      if (!parser.ready || /error|denied|failed|access|negad/i.test(line)) { notes.push(String(line).slice(0, 200)); if (notes.length > 8) notes.shift(); }
    };
    readline.createInterface({ input: spawned.stdout }).on('line', onLine);
    if (spawned.stderr) readline.createInterface({ input: spawned.stderr }).on('line', onLine);

    timer = setInterval(() => emit('fps:update', { ...rolling.snapshot(), ...piorQuadro(), frames: frames.count }), 1000);
    spawned.on('error', (error) => { clearInterval(timer); if (child === spawned) { child = null; } fail('falha-ao-iniciar', t('system.fps.naoFoiPossivelIniciarPresentmon', { message: error.message })); });
    spawned.on('exit', (code) => {
      clearInterval(timer);
      if (child === spawned) child = null;
      const early = Date.now() - startedAt < 8000 && frames.count === 0;
      if (code !== 0 && early) {
        const joined = notes.join(' ');
        if (/access|denied|negad|0x5\b|performance log/i.test(joined)) fail('acesso-negado', accessHint());
        else fail('falha-ao-iniciar', joined ? t('system.fps.presentmonEncerrouDisse', { joined }) : t('system.fps.presentmonEncerrouSemMedirNada'));
      } else emit('fps:ended', { frames: frames.count, code });
    });
    return { ok: true };
  }

  /** Encerra e devolve { summary, series, frames } (summary é null com poucos quadros). */
  async function stop() {
    clearInterval(timer);
    timer = null;
    const summary = frames.summary();
    const result = { summary: summary && { ...summary, ...sismografo.resumo() }, series: frames.series(), frames: frames.count };
    if (child) { try { child.kill(); } catch { /* já encerrado */ } child = null; terminateSession(); }
    frames = Fps.createAccumulator();
    return result;
  }

  return { start, stop, isRunning: () => child !== null, pid: () => child?.pid ?? null };
}

module.exports = { createFpsRunner, accessHint, SESSION };
