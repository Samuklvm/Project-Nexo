/*
 * Quedas nativas (v0.11.18, item 69): quando um processo do Nexo morre dentro do código nativo, nenhum JavaScript roda
 * para contar. O crashReporter do Electron grava um retrato (.dmp) neste PC e, no Windows 10 20H1 ou mais novo, o
 * electron_wer.dll cobre também os encerramentos que ele sozinho não vê (__fastfail). O electron-builder já renomeia a
 * DLL junto com o executável.
 *
 * O retrato tem pedaços da memória do app: ele NUNCA sai do PC (uploadToServer: false) e o Nexo guarda só os 3 mais
 * novos, por até 14 dias. O registro de erros recebe apenas quantas quedas houve desde a última abertura.
 */
'use strict';

const MANTER = 3;
const DIAS = 14;
const DIA_MS = 24 * 60 * 60 * 1000;

/** Liga o crashReporter. Tem de ser antes do app ficar pronto, para valer em todos os processos. */
function ligar(crashReporter) {
  try { crashReporter.start({ uploadToServer: false }); return true; } catch { return false; }
}

/** Todos os .dmp da pasta do Crashpad (ele separa em reports, completed, pending…). */
async function listar({ fs, path, dir }) {
  const achados = [];
  const ver = async (pasta, fundo) => {
    const itens = await fs.readdir(pasta, { withFileTypes: true }).catch(() => []);
    for (const item of itens) {
      const cheio = path.join(pasta, item.name);
      if (item.isDirectory() && fundo > 0) await ver(cheio, fundo - 1); // eslint-disable-line no-await-in-loop -- poucas pastas
      else if (item.isFile() && item.name.endsWith('.dmp')) {
        const info = await fs.stat(cheio).catch(() => null); // eslint-disable-line no-await-in-loop -- poucos arquivos
        if (info) achados.push({ arquivo: cheio, at: info.mtimeMs });
      }
    }
  };
  await ver(dir, 1);
  return achados.sort((a, b) => b.at - a.at);
}

/** Apaga os antigos e conta os novos desde `desde` (a última conferência). -> { novas, guardadas } */
async function conferir({ fs, path, dir, desde = 0, now = Date.now }) {
  const todos = await listar({ fs, path, dir });
  const velho = now() - DIAS * DIA_MS;
  const sobra = todos.filter((d, i) => i >= MANTER || d.at < velho);
  // o par .meta do Crashpad vai junto
  for (const { arquivo } of sobra) for (const alvo of [arquivo, arquivo.replace(/\.dmp$/, '.meta')]) await fs.rm(alvo, { force: true }).catch(() => {}); // eslint-disable-line no-await-in-loop -- poucos arquivos
  return { novas: todos.filter((d) => d.at > desde).length, guardadas: todos.length - sobra.length };
}

module.exports = { MANTER, DIAS, ligar, conferir };
