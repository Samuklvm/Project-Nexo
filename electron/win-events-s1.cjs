/*
 * Eventos do Windows na sessão da pessoa (0.11.18, item 51), sem PowerShell: um processo só do coletor do Nexo
 * (sensor-host, modo "--session"; SessaoAoVivo.cs), aberto enquanto alguém precisa dele. O Windows avisa quando a
 * janela da frente muda, e a sonda de sessão pede pela mesma conversa a leitura completa.
 *
 * createWinEvents({ exe, exists, spawnFn }) →
 *   .disponivel()                 → o coletor está instalado e abre neste PC (senão, sonda-fonte.cjs usa o PowerShell)
 *   .abrir({ sonda, anel, pulso, atual, espera, jogo, aoLer, aoSair }) → { fechar(), pid(), perguntar(pid), pedir(texto) }: aoLer recebe cada linha do tipo pedido (sonda: a
 *                                   leitura completa; anel: a resposta ao pedido da memória com esse nome, para
 *                                   shm-reader.cjs; pulso: o mesmo, para windows/pulso-100hz.cjs; atual: os avisos do Windows Update; espera: quem segura um programa parado, sozinho ou por perguntar(pid); jogo: as respostas a pedir(texto), para perf/jogo-aberto.cjs; senão, a janela da frente); aoSair(motivo) se o processo cair
 *   .primeiroPlano()              → { fg } de agora, numa chamada avulsa
 *   .pid()                        → o processo aberto agora, ou null
 */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const readline = require('node:readline');

const ESPERA_AVULSA_MS = 15000;
/** Quedas seguidas sem nenhuma leitura (um antivírus barrando, por exemplo) até desistir do coletor nesta abertura. */
const MAX_QUEDAS = 2;
const OPCOES = { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] };
const lerJson = (linha) => { try { return JSON.parse(linha); } catch { return null; } };

function createWinEvents({ exe, exists = fs.existsSync, spawnFn = spawn, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let processo = null;
  let quedas = 0;
  const ouvintes = new Set();

  const disponivel = () => Boolean(exe) && quedas < MAX_QUEDAS && exists(exe);
  const tem = (tipo) => [...ouvintes].some((ouvinte) => ouvinte.tipo === tipo);
  // O stdin pode fechar antes do aviso de saída: quem trata a queda é o encerrar().
  const mandar = (linha) => { try { processo?.stdin?.write(`${linha}\n`); } catch { /* o processo já saiu */ } };

  /** Uma vez por processo (o 'error' costuma vir seguido do 'exit'): quem ouvia é avisado e decide se abre de novo. */
  function encerrar(filho, motivo) {
    if (processo !== filho) return;
    processo = null;
    quedas += 1;
    const avisar = [...ouvintes];
    ouvintes.clear();
    for (const ouvinte of avisar) ouvinte.aoSair(motivo);
  }

  function ligar() {
    const filho = spawnFn(exe, ['--session'], OPCOES);
    processo = filho;
    filho.on('exit', (code) => encerrar(filho, `saiu (código ${code})`));
    filho.on('error', (erro) => encerrar(filho, erro?.code || erro?.message || 'erro'));
    if (!filho.stdout) return; // sem vaga para abrir outro processo (EMFILE): não há conversa, e o 'error' vem a seguir
    filho.stdin.on('error', () => {});
    readline.createInterface({ input: filho.stdout }).on('line', (linha) => {
      const lida = processo === filho ? lerJson(linha) : null;
      if (!lida) return;
      quedas = 0;
      for (const ouvinte of [...ouvintes]) if (ouvinte.tipo === lida.k) ouvinte.aoLer(lida);
    });
  }

  function abrir({ sonda = false, anel = '', pulso = '', atual = false, espera = false, jogo = false, aoLer, aoSair = () => {} }) {
    const ouvinte = { tipo: (anel && 'anel') || (pulso && 'pulso') || (sonda && 'sonda') || (atual && 'atual') || (espera && 'espera') || (jogo && 'jogo') || 'fg', aoLer, aoSair };
    if (!processo) ligar();
    else if (ouvinte.tipo === 'fg') mandar('fg'); // já aberto por outro: a janela da frente de agora, sem esperar ela mudar
    if (sonda && !tem('sonda')) mandar('sonda 1');
    if (atual && !tem('atual')) mandar('atual 1');
    if (anel) mandar(`anel ${anel}`);
    if (pulso) mandar(`pulso ${pulso}`);
    ouvintes.add(ouvinte);
    return {
      pid: () => processo?.pid || null,
      perguntar: (pid) => { if (ouvintes.has(ouvinte) && Number.isInteger(pid)) mandar(`espera ${pid}`); },
      pedir: (texto) => { if (ouvintes.has(ouvinte)) mandar(`jogo ${texto}`); },
      fechar() {
        if (!ouvintes.delete(ouvinte)) return;
        if (!ouvintes.size) {
          const filho = processo;
          processo = null;
          try { filho.kill(); } catch { /* já saiu */ }
        } else if (anel) mandar('anel 0');
        else if (pulso) mandar('pulso 0');
        else if (sonda && !tem('sonda')) mandar('sonda 0');
        else if (atual && !tem('atual')) mandar('atual 0');
      }
    };
  }

  function primeiroPlano() {
    return new Promise((resolve, reject) => {
      const filho = spawnFn(exe, ['--foreground'], OPCOES);
      let texto = '';
      const relogio = setTimer(() => { try { filho.kill(); } catch { /* já saiu */ } reject(new Error('a consulta do primeiro plano não respondeu')); }, ESPERA_AVULSA_MS);
      filho.stdout?.on('data', (parte) => { texto += parte; });
      filho.on('error', (erro) => { clearTimer(relogio); reject(erro); });
      filho.on('close', (code) => {
        clearTimer(relogio);
        const lida = code === 0 ? lerJson(texto.trim()) : null;
        if (lida) resolve(lida); else reject(new Error(`a consulta do primeiro plano falhou (código ${code})`));
      });
    });
  }

  return { abrir, disponivel, primeiroPlano, pid: () => processo?.pid || null };
}

module.exports = { createWinEvents };
