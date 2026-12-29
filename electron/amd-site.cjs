'use strict';
/*
 * Driver da AMD com um clique, dentro da regra da AMD: o servidor dela só libera download que começa no amd.com.
 * O Nexo abre a página oficial de drivers numa janela escondida (sessão própria, sandbox), clica no botão oficial
 * "Download Windows Drivers" (o instalador de detecção automática da AMD, que acha a placa sozinho) e recebe o arquivo.
 * Nada de fingir referrer: o download sai da página da AMD de verdade. Se o botão não aparecer (a AMD mudou a página),
 * a janela aparece para a pessoa clicar. Chipset: a página do pacote, que é um só para AM4 e AM5. A janela é drivers/janela-amd.cjs.
 */
const Silent = require('./silent-install.cjs');
const { PAGINAS } = require('./drivers/amd.cjs');

const PAGE = 'https://www.amd.com/en/support/download/drivers.html';
/** Quanto a janela escondida espera o botão aparecer e o download começar antes de se mostrar. */
const HIDDEN_MS = 30000;
// A mesma regra de nome do motor de downloads (o que a página aceita, o motor também aceita).
const { SAFE_NAME } = require('./driver-download.cjs');

const CHIPSET = /^amd_chipset_software_[\d.]{5,30}\.exe$/i;
const hostOf = (url) => { try { const u = new URL(String(url)); return u.protocol === 'https:' ? u.hostname.toLowerCase() : null; } catch { return null; } };
/** Navegação permitida na janela: só https no amd.com e subdomínios. */
const allowedNav = (url) => { const h = hostOf(url); return Boolean(h) && (h === 'amd.com' || h.endsWith('.amd.com')); };
/**
 * Download aceito: só .exe de https://drivers.amd.com, com nome limpo (o Electron salva onde o Nexo mandar). No vídeo,
 * só o AMD Software, e no chipset só o pacote de chipset: se a AMD trocar a ordem da página, outro instalador não passa.
 */
const allowedDownload = (url, fileName, { video = false, chipset = false } = {}) => {
  const name = String(fileName || '');
  if (hostOf(url) !== 'drivers.amd.com' || !SAFE_NAME.test(name) || !name.toLowerCase().endsWith('.exe')) return false;
  if (chipset) return CHIPSET.test(name);
  const profile = Silent.amdProfileFor(name);
  return video ? profile === 'amd' : profile !== null;
};
/** A janela da AMD não ganha câmera, microfone, localização, notificação nem nada (iframes de terceiros inclusive). */
function lockSession(ses) {
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  ses.setDevicePermissionHandler(() => false);
}
/** Janela nova pedida pela página: amd.com fica na mesma janela; fora dela, só com a janela visível (a pessoa vendo). */
function popupAction(url, { visible = false } = {}) {
  if (allowedNav(url)) return 'stay';
  return visible && hostOf(url) ? 'external' : 'deny';
}
const profileFor = (fileName) => Silent.amdProfileFor(fileName);
/** Roda na página da AMD: acha o botão oficial de download do Windows e clica (o navegador manda o referrer de verdade). */
const pickScript = (qual) => `(() => {
  const a = [...document.querySelectorAll('a[href]')].find((x) => /^https:\\/\\/drivers\\.amd\\.com\\/drivers\\/[^?#]+\\.exe$/i.test(x.href) && /${qual}/i.test(x.href));
  if (!a) return null;
  a.click();
  return a.href;
})()`;
const PICK_SCRIPT = pickScript('adrenalin|minimalsetup');
/** O que fazer em cada cartão da AMD: a página, o botão e o que ela pode entregar. Outro cartão abre a página à vista. */
function receitaDe(id) {
  if (id === 'placa-chipset') return { page: PAGINAS.chipset, hidden: true, script: pickScript('amd_chipset_software'), aceita: { chipset: true } };
  if (String(id).startsWith('video-')) return { page: PAGE, hidden: true, script: PICK_SCRIPT, aceita: { video: true } };
  return { page: PAGE, hidden: false, script: null, aceita: {} };
}

module.exports = { PAGE, HIDDEN_MS, PICK_SCRIPT, allowedNav, allowedDownload, profileFor, receitaDe, lockSession, popupAction };
