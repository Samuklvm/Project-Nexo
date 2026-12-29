/*
 * A tela do Nexo sem administrador (v0.11.18, item 59; decisão do Samuel, 21/12/2026: "Seguir o roteiro"). Com o serviço
 * de ajustes instalado e respondendo, o Nexo abre com a permissão comum: arrastar arquivos para a janela funciona, e só
 * o serviço mexe no sistema. Sem ele, o Nexo volta ao modo de antes (admin-relaunch.cjs), sem perguntar nada a mais.
 *
 * createSemAdmin({ broker, marca, … }) → servicoBasta({ grupos, timing }) → true quando dá para ficar sem administrador:
 *   1. o serviço responde (no início do Windows ele pode demorar alguns segundos) e conhece todos os verbos da lista;
 *   2. a conta já pode medir FPS sem administrador. Se não pode, o serviço dá esse acesso uma vez; ele só vale no próximo
 *      login do Windows, e até lá o modo de antes continua.
 * marca: { ler(), gravar(texto) } diz se esse acesso já foi dado uma vez ('' quando nunca). Quem o tirou pelo Diário não o
 * recebe de volta. Começa em 'novo'; quando a tela anota a mudança no Diário, vira 'anotado' (criarAviso).
 */
'use strict';

/** Sem um destes, alguma parte do Nexo voltaria a pedir administrador no meio do uso. */
const VERBOS_DA_TELA = ['registry-set', 'net-dns', 'net-flush', 'restore-point', 'health', 'crash-dumps', 'update-pause', 'update-resume', 'fps-access', 'solo-off', 'job-start', 'wake-timers', 'optimizer-set', 'audio-restart', 'usb-reset'];
const MEDIR_FPS = 'S-1-5-32-559'; // o grupo que lê eventos de desempenho do Windows (PresentMon)
/** Escondido ou antes da janela, ninguém está olhando: dá tempo de o serviço subir junto com o Windows. */
const PRAZO_MS = { nunca: 20000, antes: 20000, depois: 6000 };
const ENTRE_MS = 1000;

function createSemAdmin({ broker, marca, registrar = () => {}, now = Date.now, esperar = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }) }) {
  async function esperarServico(prazo) {
    for (const fim = now() + prazo; ;) {
      const status = await broker.status();
      if (status.ligado || status.ausente || now() >= fim) return status;
      await esperar(ENTRE_MS);
    }
  }

  async function darAcesso() {
    if (await marca.ler()) return 'a conta não mede FPS sem administrador';
    await broker.pedir('fps-access', { action: 'add' });
    await marca.gravar('novo');
    return 'medição de FPS liberada; vale no próximo login do Windows';
  }

  async function falta({ grupos, timing }) {
    const status = await esperarServico(PRAZO_MS[timing] ?? PRAZO_MS.depois);
    if (!status.ligado) return `serviço não respondeu: ${status.motivo}`;
    const desconhecidos = VERBOS_DA_TELA.filter((verbo) => !status.verbos.includes(verbo));
    if (desconhecidos.length) return `serviço antigo, sem ${desconhecidos.join(', ')}`;
    return String(grupos).toUpperCase().split(/\s+/).includes(MEDIR_FPS) ? null : darAcesso();
  }

  return async function servicoBasta(conta) {
    if (!broker) return false;
    const motivo = await falta(conta).catch((erro) => erro.message);
    registrar(motivo ? `modo de antes: ${String(motivo).slice(0, 160)}` : 'sem administrador, com o serviço');
    return !motivo;
  };
}

/** A marca num arquivo da pasta de dados. Sem conseguir gravar, o acesso pode ser dado outra vez: não faz mal. */
const marcaEmArquivo = ({ fs, file }) => ({
  ler: () => fs.readFile(file, 'utf8').catch(() => ''),
  gravar: (texto) => fs.writeFile(file, texto, 'utf8').catch(() => {})
});

/** aviso() → o serviço liberou a medição de FPS e isso ainda não está no Diário? aviso(true): a tela já anotou. */
const criarAviso = (marca) => async (anotado) => {
  const novo = (await marca.ler()) === 'novo';
  if (novo && anotado === true) await marca.gravar('anotado');
  return novo;
};

module.exports = { MEDIR_FPS, VERBOS_DA_TELA, createSemAdmin, criarAviso, marcaEmArquivo };
