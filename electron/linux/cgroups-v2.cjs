/*
 * Programas de fundo com menos processador enquanto o jogo está aberto, no Linux e sem senha (v0.11.21, item 3). Cada
 * programa da área de trabalho roda no próprio grupo (cgroup v2), dentro da parte que é da pessoa, e o systemd dela aceita
 * mudar o peso de um grupo. Nada do sistema nem de outro usuário é tocado.
 *
 *   CPUWeight=20      com o processador disputado, o programa fica com um quinto da vez de um comum; sobrando, usa tudo
 *   MemoryHigh=agora  só com menos de 10% de memória livre: o programa fica no tamanho em que está em vez de crescer
 *
 * A mudança é pelo systemctl, nunca escrevendo no arquivo do grupo: o dono dele é o systemd. Vale até o próximo reinício
 * (--runtime) e volta no fim do jogo. Um grupo em que a pessoa já pôs um peso fica como está.
 *
 * createCgroups({ fs, run, achar, uid, eu, anotar }) → { disponivel(), aliviar({ pid }) → total, devolver(anotados?) }
 *   anotar(lista) guarda quem está leve, para a próxima abertura devolver o que uma queda do Nexo deixou
 */
'use strict';

const { linuxTool } = require('../system-path.cjs');

const PESO = 20;
// Volta escrevendo o padrão do Linux: com o campo vazio, o systemd esquece o peso e o núcleo do sistema continua com o 20.
const COMUM = '100';
const POUCA_MEMORIA = 0.1;
const PRAZO_MS = 5000;
const FUNDURA = 3;
const UNIDADE = /^[\w@.:\\-]{1,250}\.(scope|service)$/;
/** Quem só abre o programa de verdade. */
const CASCAS = new Set(['bwrap', 'xdg-dbus-proxy', 'sh', 'bash', 'dash', 'flatpak', 'env']);
/** Nuvem de arquivos, busca de arquivos, lojas de programas e agenda. O Linux corta o nome em 15 letras. */
const FUNDO = new Set([
  'dropbox', 'nextcloud', 'insync', 'megasync', 'pcloud', 'syncthing', 'onedrive', 'rclone', 'celeste',
  'tracker-miner-f', 'tracker-extract', 'localsearch-3', 'localsearch', 'baloo_file', 'baloo_file_extr', 'recollindex',
  'gnome-software', 'plasma-discover', 'DiscoverNotifie', 'update-manager', 'update-notifier', 'mintUpdate',
  'evolution-sourc', 'evolution-calen', 'evolution-addre', 'evolution-alarm', 'akonadiserver', 'akonadi_control'
]);

/** "CPUWeight=[not set]\nMemoryHigh=infinity" → { CPUWeight, MemoryHigh }, null onde a pessoa não mexeu. */
function interpretar(texto) {
  const valores = Object.fromEntries(String(texto).split('\n').map((l) => l.split('=')).filter((p) => p.length === 2));
  const solto = (v) => v === undefined || v === '' || v === '[not set]' || v === 'infinity' || v === '18446744073709551615';
  return { peso: solto(valores.CPUWeight) || valores.CPUWeight === COMUM ? null : valores.CPUWeight, memoria: solto(valores.MemoryHigh) ? null : valores.MemoryHigh };
}

function createCgroups({ fs, run, achar = linuxTool, uid = process.getuid?.(), eu = process.pid, anotar = () => {} }) {
  const raiz = `/sys/fs/cgroup/user.slice/user-${uid}.slice/user@${uid}.service`;
  const leves = new Map(); // unidade → as propriedades mudadas
  const vistos = new Set(); // quem já foi perguntado e não serve: grupo com peso próprio ou que recusou
  const ler = (arquivo) => fs.readFile(arquivo, 'utf8').catch(() => '');
  const pedir = async (...args) => { const systemctl = achar('systemctl'); return systemctl ? run(systemctl, ['--user', ...args], PRAZO_MS) : { code: -1, stdout: '' }; };

  const disponivel = async () => Number.isInteger(uid) && Boolean(achar('systemctl')) && (await ler(`${raiz}/app.slice/cgroup.controllers`)).split(/\s+/).includes('cpu');

  /** Os grupos de programas abaixo de uma pasta: [{ unidade, pasta, pids }]. */
  async function grupos(pasta, fundura = 0) {
    const nomes = await fs.readdir(pasta).catch(() => []);
    const partes = await Promise.all(nomes.map(async (nome) => {
      const dentro = `${pasta}/${nome}`;
      if (UNIDADE.test(nome)) return [{ unidade: nome, pasta: dentro, pids: (await ler(`${dentro}/cgroup.procs`)).split('\n').filter(Boolean).map(Number) }];
      return nome.endsWith('.slice') && fundura < FUNDURA ? grupos(dentro, fundura + 1) : [];
    }));
    return partes.flat();
  }
  async function programa(pids) {
    for (const pid of [...pids].sort((a, b) => a - b).slice(0, 6)) {
      // eslint-disable-next-line no-await-in-loop -- para no primeiro que não é casca
      const nome = (await ler(`/proc/${pid}/comm`)).trim();
      if (nome && !CASCAS.has(nome)) return nome;
    }
    return '';
  }
  async function memoriaCurta() {
    const texto = await ler('/proc/meminfo');
    const valor = (chave) => Number(new RegExp(String.raw`^${chave}:\s+(\d+)`, 'm').exec(texto)?.[1]);
    return valor('MemAvailable') / valor('MemTotal') < POUCA_MEMORIA;
  }

  async function aliviarUm({ unidade, pasta }, curta) {
    const { code, stdout } = await pedir('show', '-p', 'CPUWeight', '-p', 'MemoryHigh', unidade);
    const antes = code === 0 ? interpretar(stdout) : null;
    if (!antes || antes.peso !== null) return false;
    const agora = curta && antes.memoria === null ? Number(await ler(`${pasta}/memory.current`)) : 0;
    const mudar = [`CPUWeight=${PESO}`, ...(agora > 0 ? [`MemoryHigh=${agora}`] : [])];
    if ((await pedir('set-property', '--runtime', unidade, ...mudar)).code !== 0) return false;
    leves.set(unidade, mudar.map((m) => m.split('=')[0]));
    return true;
  }

  /** Pode ser chamado de novo durante o jogo: só entra quem abriu depois. O próprio Nexo também fica leve. */
  async function aliviar({ pid } = {}) {
    if (!await disponivel()) return 0;
    const todos = (await Promise.all([grupos(`${raiz}/app.slice`), grupos(`${raiz}/background.slice`)])).flat();
    const abertos = new Set(todos.map((g) => g.unidade));
    for (const unidade of leves.keys()) if (!abertos.has(unidade)) leves.delete(unidade);
    const curta = await memoriaCurta();
    for (const grupo of todos) {
      // Um jogo aberto pelo Nexo ou por um desses programas divide o grupo com ele: aí ninguém é tocado.
      if (leves.has(grupo.unidade) || vistos.has(grupo.unidade) || !grupo.pids.length || grupo.pids.includes(pid)) continue;
      // eslint-disable-next-line no-await-in-loop -- um pedido por vez ao systemd
      if (!grupo.pids.includes(eu) && !FUNDO.has(await programa(grupo.pids))) continue;
      // eslint-disable-next-line no-await-in-loop -- idem
      if (!await aliviarUm(grupo, curta)) vistos.add(grupo.unidade);
    }
    anotar([...leves]);
    return leves.size;
  }

  /** `anotados`: o que uma queda deixou, no formato que anotar() recebeu. */
  async function devolver(anotados = []) {
    const quem = new Map([...(Array.isArray(anotados) ? anotados : []).filter((a) => Array.isArray(a) && UNIDADE.test(a[0]) && Array.isArray(a[1])), ...leves]);
    leves.clear();
    vistos.clear();
    for (const [unidade, propriedades] of quem) {
      const voltar = [...(propriedades.includes('CPUWeight') ? [`CPUWeight=${COMUM}`] : []), ...(propriedades.includes('MemoryHigh') ? ['MemoryHigh=infinity'] : [])];
      // eslint-disable-next-line no-await-in-loop -- um pedido por vez; um grupo que já fechou só devolve erro
      if (voltar.length) await pedir('set-property', '--runtime', unidade, ...voltar);
    }
    if (quem.size) anotar([]);
    return quem.size;
  }

  return { disponivel, aliviar, devolver };
}

module.exports = { createCgroups, interpretar, FUNDO };
