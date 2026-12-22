/*
 * De onde a sonda e o observador de jogos leem (0.11.18, item 51): o coletor do Nexo (win-events-s1.cjs) ou, se ele não
 * está instalado ou não abre neste PC, o PowerShell de antes.
 *
 * abrirFonte({ eventos, spawnFn, script, sonda, aoLer, aoSair }) → { fechar(), pid() }
 *   aoLer(leitura) recebe cada linha JSON; aoSair(motivo) vem se a fonte cair sozinha (e depois dele nada mais é lido).
 */
const readline = require('node:readline');
const { systemTool } = require('./system-path.cjs');

function abrirPowerShell({ spawnFn, script, aoLer, aoSair }) {
  const filho = spawnFn(systemTool('powershell.exe'), ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  let aberta = true;
  const leitor = readline.createInterface({ input: filho.stdout });
  leitor.on('line', (linha) => {
    if (!aberta) return;
    let lida;
    try { lida = JSON.parse(linha); } catch { return; /* linha inválida */ }
    aoLer(lida);
  });
  const sair = (motivo) => { if (!aberta) return; aberta = false; leitor.close(); aoSair(motivo); };
  filho.on('exit', (code) => sair(`saiu (código ${code})`));
  filho.on('error', (erro) => sair(erro?.code || erro?.message || 'erro'));
  return {
    pid: () => filho.pid || null,
    fechar() { aberta = false; leitor.close(); try { filho.kill(); } catch { /* já saiu */ } }
  };
}

function abrirFonte({ eventos = null, spawnFn, script, sonda = false, aoLer, aoSair }) {
  if (!eventos?.disponivel()) return abrirPowerShell({ spawnFn, script, aoLer, aoSair });
  // O observador lê direto a janela da frente; sem janela (área de trabalho bloqueada), nada para ler.
  return eventos.abrir({ sonda, aoSair, aoLer: sonda ? aoLer : (lida) => { if (lida.fg) aoLer(lida.fg); } });
}

module.exports = { abrirFonte };
