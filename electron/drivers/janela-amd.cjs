/*
 * A janela da página da AMD: o servidor dela só entrega arquivo para quem veio do amd.com, então o Nexo abre a página de verdade,
 * aperta o botão oficial e recebe o arquivo (as regras do que pode entrar são electron/amd-site.cjs). Uma página por vez: o
 * cartão seguinte espera a anterior terminar.
 *
 * createJanelaAmd({ BrowserWindow, session, downloads, guarda, dir, titulo, medidas, pai, abrirForaDoApp }) → { abrir(id, plano, auto) }
 *   downloads: o motor (electron/driver-download.cjs); guarda: quem pausa o download em jogo ou internet medida;
 *   session: () => a sessão só da AMD; medidas: () => tamanho da janela; pai: () => a janela do Nexo.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const AmdSite = require('../amd-site.cjs');

const PROCURAR_MS = 1500;
const TENTATIVAS = 20;

function createJanelaAmd({ BrowserWindow, session, downloads, guarda, dir, titulo, medidas, pai, abrirForaDoApp }) {
  let atual = null; // o pedido com a página aberta
  let contador = 0;
  const fila = [];

  function proximo() {
    if (atual || !fila.length) return;
    const pedido = fila.shift();
    atual = pedido.token;
    mostrar(pedido);
  }
  function abrir(id, plano, auto) {
    contador += 1;
    const token = `amd-${contador}`;
    // O pedido entra no motor ANTES da janela: se esse cartão já tem página aberta, nada de janela nova.
    const snap = downloads.external(id, plano, { auto, token });
    if (snap?.created) {
      const pedido = { id, token };
      downloads.setCancel(id, () => { const i = fila.indexOf(pedido); if (i >= 0) fila.splice(i, 1); }, token);
      fila.push(pedido);
      proximo();
    }
    return snap;
  }

  function mostrar({ id, token }) {
    const receita = AmdSite.receitaDe(id);
    const ses = session();
    AmdSite.lockSession(ses);
    const win = new BrowserWindow({
      show: !receita.hidden, parent: pai() || undefined, ...medidas(), backgroundColor: '#0b1020', autoHideMenuBar: true, title: titulo(),
      webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: false, spellcheck: false }
    });
    const wc = win.webContents;
    let started = false;
    let dlItem = null;
    let timer = null;
    let poll = null;
    const stopTimers = () => { clearTimeout(timer); clearInterval(poll); };
    const detach = () => {
      stopTimers();
      ses.removeListener('will-download', onDownload);
      if (atual === token) { atual = null; proximo(); }
    };
    const close = () => { try { dlItem?.cancel(); } catch { /* já terminou */ } if (!win.isDestroyed()) win.destroy(); detach(); };
    const reveal = () => { stopTimers(); if (!win.isDestroyed() && !started) { win.show(); win.focus(); } };

    function onDownload(_event, item, contents) {
      if (contents !== wc) return;
      const url = item.getURL();
      const name = item.getFilename();
      if (started || !AmdSite.allowedDownload(url, name, receita.aceita)) { item.cancel(); if (!started) reveal(); return; }
      started = true;
      stopTimers();
      dlItem = item;
      const target = path.join(dir(), name);
      fs.mkdirSync(dir(), { recursive: true });
      item.setSavePath(target);
      if (!win.isDestroyed()) win.hide();
      item.on('updated', () => { if (!item.isPaused()) downloads.progress(id, item.getReceivedBytes(), item.getTotalBytes(), token); });
      let acabou = false;
      void guarda.vigiar(id, { parou: () => acabou, pausar: (motivo) => { item.pause(); downloads.esperando(id, motivo, token); }, continuar: () => item.resume() });
      item.once('done', (_e, state) => {
        acabou = true;
        guarda.largar(id);
        dlItem = null;
        if (state === 'completed') downloads.arrived(id, { file: target, url, profile: AmdSite.profileFor(name), token }).catch(() => {});
        else downloads.failed(id, state === 'cancelled' ? 'canceled' : 'offline', token);
        close();
      });
    }
    ses.on('will-download', onDownload);
    wc.setWindowOpenHandler(({ url }) => {
      const action = AmdSite.popupAction(url, { visible: !win.isDestroyed() && win.isVisible() });
      if (action === 'stay') win.loadURL(url).catch(() => {});
      else if (action === 'external') abrirForaDoApp(url);
      return { action: 'deny' };
    });
    wc.on('will-navigate', (event, url) => { if (!AmdSite.allowedNav(url)) event.preventDefault(); });
    wc.on('will-redirect', (event, url) => { if (!AmdSite.allowedNav(url)) event.preventDefault(); });
    // A página não abriu (sem internet, AMD fora do ar): o cartão volta com o aviso, sem janela de erro do navegador.
    wc.on('did-fail-load', (_e, code, _desc, _url, isMainFrame) => {
      if (!isMainFrame || code === -3 || started) return;
      downloads.failed(id, 'site', token);
      close();
    });
    win.on('closed', () => { if (!started) downloads.failed(id, 'canceled', token); detach(); });
    function procurarBotao() {
      if (poll || started) return;
      let tries = 0;
      poll = setInterval(() => {
        tries += 1;
        if (started || win.isDestroyed()) { clearInterval(poll); return; }
        wc.executeJavaScript(receita.script, true).then((href) => { if (href) clearInterval(poll); }).catch(() => {});
        if (tries >= TENTATIVAS) clearInterval(poll);
      }, PROCURAR_MS);
    }
    if (receita.hidden) {
      timer = setTimeout(reveal, AmdSite.HIDDEN_MS);
      wc.on('did-finish-load', procurarBotao);
    }
    downloads.setCancel(id, close, token);
    win.loadURL(receita.page).catch(() => {});
  }
  return { abrir };
}

module.exports = { createJanelaAmd };
