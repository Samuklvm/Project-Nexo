/*
 * A rede do jogo no Linux (v0.11.20, item 29): o jogo deu um pulo porque a conexão falhou, ou porque ele mesmo parou de
 * ler o que chegava? As filas de cada conexão respondem, e o Linux já as mostra em texto:
 *
 *   Recv-Q  chegou e o jogo ainda não leu. Cresce quando é o JOGO que está preso: a conexão estava entregando.
 *   Send-Q  o jogo mandou e a rede ainda não confirmou (só TCP). Cresce quando a conexão não dá vazão.
 *   drops   chegou, a fila do jogo estava cheia e o Linux jogou fora (UDP, o que quase todo jogo online usa).
 *   reenvios (RetransSegs)  o PC precisou mandar de novo: alguém no caminho perdeu o pacote. Conta o PC todo.
 *
 * Só lê /proc: não abre conexão nenhuma, não vê o conteúdo e não guarda endereço nenhum.
 * createRede({ fs, now }) → { ler(pid) → { reenvios, enviados, descartes, naoLidos, presos } | null, zerar() }
 */
'use strict';

const CONEXOES_CADA_MS = 15000; // olhar as conexões abertas custa mais que ler as filas
const MAX_ABERTOS = 4096;
const TABELAS = Object.freeze(['tcp', 'tcp6', 'udp', 'udp6']);
const hexa = (v) => Number.parseInt(v, 16) || 0;

/** /proc/net/snmp → os segmentos TCP mandados e reenviados desde que o PC ligou. */
function interpretarSnmp(texto) {
  const [nomes, valores] = String(texto).split('\n').filter((l) => l.startsWith('Tcp: ')).map((l) => l.split(' '));
  if (!valores) return null;
  const de = (nome) => Number(valores[nomes.indexOf(nome)]);
  const [enviados, reenvios] = [de('OutSegs'), de('RetransSegs')];
  return Number.isFinite(enviados) && Number.isFinite(reenvios) ? { enviados, reenvios } : null;
}

/** Uma tabela de /proc/net → as filas das conexões deste conjunto: [{ inode, envio, chegou, descartes }]. */
function interpretarTabela(texto, inodes, udp) {
  const linhas = [];
  for (const linha of String(texto).split('\n').slice(1)) {
    const campos = linha.trim().split(/ +/);
    if (campos.length < 10 || !inodes.has(campos[9])) continue;
    const [envio, chegou] = campos[4].split(':').map(hexa);
    linhas.push({ inode: campos[9], envio: udp ? 0 : envio, chegou, descartes: udp ? Number(campos[12]) || 0 : 0 });
  }
  return linhas;
}

function createRede({ fs, now = Date.now }) {
  let dono = null;
  let inodes = new Set();
  let olhadasEm = -Infinity;
  let antes = null;

  const texto = (arquivo) => fs.readFile(arquivo, 'utf8').catch(() => '');
  async function conexoes(pid) {
    const abertos = (await fs.readdir(`/proc/${pid}/fd`).catch(() => [])).slice(0, MAX_ABERTOS);
    const alvos = await Promise.all(abertos.map((fd) => fs.readlink(`/proc/${pid}/fd/${fd}`).catch(() => '')));
    return new Set(alvos.map((a) => /^socket:\[(\d+)\]$/.exec(a)?.[1]).filter(Boolean));
  }
  function zerar() { dono = null; antes = null; inodes = new Set(); olhadasEm = -Infinity; }

  /** O que mudou desde a leitura anterior deste jogo; null na primeira, e quando o Linux não deixa ver. */
  async function ler(pid) {
    if (!Number.isInteger(pid) || pid < 2) return null;
    if (pid !== dono) { zerar(); dono = pid; }
    if (now() - olhadasEm >= CONEXOES_CADA_MS) { olhadasEm = now(); inodes = await conexoes(pid); }
    const [snmp, ...tabelas] = await Promise.all(['snmp', ...TABELAS].map((nome) => texto(`/proc/${pid}/net/${nome}`)));
    const total = interpretarSnmp(snmp);
    if (!total || pid !== dono) return null;
    const filas = tabelas.flatMap((t, i) => interpretarTabela(t, inodes, TABELAS[i].startsWith('udp')));
    const de = antes;
    antes = { ...total, descartes: new Map(filas.map((f) => [f.inode, f.descartes])) };
    if (!de) return null;
    return {
      reenvios: Math.max(0, total.reenvios - de.reenvios), enviados: Math.max(0, total.enviados - de.enviados),
      descartes: filas.reduce((n, f) => n + Math.max(0, f.descartes - (de.descartes.get(f.inode) ?? f.descartes)), 0),
      naoLidos: filas.reduce((n, f) => Math.max(n, f.chegou), 0), presos: filas.reduce((n, f) => Math.max(n, f.envio), 0)
    };
  }
  return { ler, zerar };
}

module.exports = { createRede, interpretarSnmp, interpretarTabela };
