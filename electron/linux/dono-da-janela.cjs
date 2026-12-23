/*
 * De quem é a janela (v0.11.20, item 51). O Wayland conta o nome do aplicativo (app_id), nunca o número do processo.
 * Aqui o nome vira processo olhando só o que é do próprio usuário em /proc:
 *
 *  - "steam_app_570": o jogo que a Steam abriu com SteamAppId=570 (Proton). De todos os processos dele, o que mais usa
 *    memória é o jogo; os outros são o wine e os ajudantes.
 *  - o resto: o programa com o mesmo nome do app_id ("org.mozilla.firefox" → firefox).
 *
 * createDonoDaJanela({ fs, path, processos }) → .achar(appId) → pid ou null. `processos()` é a lista de linux.cjs.
 */
'use strict';

const JOGO_DA_STEAM = /^steam_app_(\d{1,10})$/;
const MAX_LEMBRADOS = 32;

const simples = (nome) => String(nome || '').toLowerCase().replace(/\.exe$/, '');
/** "org.mozilla.firefox" → ["org.mozilla.firefox", "firefox"]; o Linux corta o nome do processo em 15 letras. */
function nomesDo(appId) {
  const inteiro = simples(appId);
  return [...new Set([inteiro, inteiro.split('.').pop()])].filter((n) => n.length > 1);
}
const maisPesado = (lista) => lista.reduce((maior, p) => (!maior || p.rssPages > maior.rssPages ? p : maior), null);

function createDonoDaJanela({ fs, path, processos }) {
  const lembrados = new Map(); // appId → { pid, name }
  const ler = (pid, arquivo) => fs.readFile(`/proc/${pid}/${arquivo}`, 'utf8').catch(() => '');

  async function filtrar(lista, serve) {
    const servem = await Promise.all(lista.map(serve));
    return lista.filter((_, i) => servem[i]);
  }
  function procurar(appId, lista) {
    const steam = JOGO_DA_STEAM.exec(appId)?.[1];
    if (steam) return filtrar(lista, async (p) => (await ler(p.pid, 'environ')).split('\0').some((v) => v === `SteamAppId=${steam}` || v === `SteamGameId=${steam}`));
    const nomes = nomesDo(appId);
    return filtrar(lista, async (p) => nomes.some((n) => simples(p.name) === n.slice(0, 15))
      || nomes.includes(simples(path.basename(await fs.readlink(`/proc/${p.pid}/exe`).catch(() => '')))));
  }
  async function achar(appId) {
    if (!appId) return null;
    const antes = lembrados.get(appId);
    if (antes && (await ler(antes.pid, 'comm')).trim() === antes.name) return antes.pid;
    lembrados.delete(appId);
    const achado = maisPesado(await procurar(appId, [...(await processos()).values()]));
    if (!achado) return null;
    if (lembrados.size >= MAX_LEMBRADOS) lembrados.delete(lembrados.keys().next().value);
    lembrados.set(appId, { pid: achado.pid, name: achado.name });
    return achado.pid;
  }
  return { achar };
}

module.exports = { createDonoDaJanela };
