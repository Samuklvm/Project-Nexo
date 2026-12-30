/*
 * Processo principal · único caminho para abrir algo fora do app (regra #15 do Electron: nunca passar ao
 * shell.openExternal um endereço que não foi conferido). Todo endereço passa pela API de URL (não só regex):
 * https sem usuário, senha nem porta, e o host precisa estar na regra pedida. Esquemas que não são web
 * (Configurações do Windows, launchers de jogos) só passam por uma expressão exata da própria regra.
 *
 * conferir(valor, regra) -> endereço normalizado ou null
 * criarAbridor({ shell, log }) -> abrir(valor, regra) (lança LINK_RECUSADO quando não passa)
 */
'use strict';

const { t } = require('../src/i18n.js');
const { FONTES } = require('../src/cortex/fontes-descoberta.js');

const MAX = 2048;

/* Hosts exatos de cada uso. Uma regra pode ter hosts (iguais), dominios (o domínio e os subdomínios dele),
 * qualquerHttps (link comum, já mostrado à pessoa) ou esquema (expressão exata para endereços que não são web). */
const REGRAS = Object.freeze({
  // Documentação oficial da Microsoft citada nas explicações.
  docs: { hosts: ['learn.microsoft.com', 'support.microsoft.com'] },
  // Páginas da loja e da comunidade Steam de um jogo.
  loja: { hosts: ['store.steampowered.com', 'steamcommunity.com', 'steamstore-a.akamaihd.net'] },
  // Links fixos do app (repositório, páginas de chave dos provedores de IA, privacidade).
  fixos: {
    hosts: ['github.com', 'steamcommunity.com', 'openrouter.ai', 'console.groq.com', 'build.nvidia.com', 'aistudio.google.com',
      'console.mistral.ai', 'z.ai', 'dash.cloudflare.com', 'platform.openai.com', 'platform.claude.com']
  },
  // Página de apoio ao projeto (barra do topo e rodapé de Conexões).
  apoio: { hosts: ['www.patreon.com'] },
  // Fonte de uma descoberta do Cortex: os sites da lista fechada (o caminho também é conferido por fonteDe).
  descobertas: { hosts: FONTES.map((f) => f.host) },
  // Logins que abrem no navegador (Google, Microsoft/Xbox, OpenRouter). O servidor do Nexo entra pela regra comHosts.
  oauth: { hosts: ['accounts.google.com', 'login.microsoftonline.com', 'login.live.com', 'openrouter.ai'] },
  // Link de uma resposta da IA ou de uma página aberta pelo app: https comum, a pessoa já viu o endereço.
  link: { qualquerHttps: true },
  // Páginas das Configurações do Windows, da Segurança do Windows e a lista de atualizações da Microsoft Store.
  configuracoes: { esquema: /^(ms-settings:[a-z][a-z-]{1,60}|windowsdefender:\/\/coreisolation|ms-windows-store:\/\/downloadsandupdates)$/ },
  // Launchers de jogos: só os formatos que a biblioteca gera.
  lancador: { esquema: /^(steam:\/\/(rungameid|install)\/\d+|com\.epicgames\.launcher:\/\/apps\/[\w%.-]+\?action=launch&silent=true|uplay:\/\/launch\/\d+\/0)$/ }
});

/** Uma regra de hosts com mais alguns (o servidor do Nexo, domínios de fabricantes). */
function comHosts(base, { hosts = [], dominios = [] } = {}) {
  return { ...base, hosts: [...(base.hosts || []), ...hosts], dominios: [...(base.dominios || []), ...dominios] };
}

/** Só o host de um endereço do servidor (para comHosts), ou null. */
function hostDe(valor) {
  try { const url = new URL(String(valor)); return url.protocol === 'https:' ? url.hostname.toLowerCase() : null; } catch { return null; }
}

function hostPermitido(host, regra) {
  if (regra.qualquerHttps) return true;
  if ((regra.hosts || []).includes(host)) return true;
  return (regra.dominios || []).some((dominio) => host === dominio || host.endsWith(`.${dominio}`));
}

/** Confere um endereço contra uma regra. Devolve o endereço normalizado que vai ao sistema, ou null. */
function conferir(valor, regra) {
  if (typeof valor !== 'string' || !valor || valor.length > MAX || !regra || typeof regra !== 'object') return null;
  if (regra.esquema) return regra.esquema.test(valor) ? valor : null;
  let url;
  try { url = new URL(valor); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  return hostPermitido(url.hostname.toLowerCase(), regra) ? url.href : null;
}

function recusa() {
  const erro = new Error(t('biblioteca.main.linkNaoPermitido'));
  erro.code = 'LINK_RECUSADO';
  return erro;
}

/** O abridor do app: confere e só então chama o sistema. log(motivo, host) registra as recusas, sem o endereço inteiro. */
function criarAbridor({ shell, log = () => {} }) {
  if (typeof shell?.openExternal !== 'function') throw new TypeError('shell.openExternal é obrigatório.');
  return async function abrir(valor, regra) {
    const seguro = conferir(valor, regra);
    if (!seguro) {
      log('recusado', hostDe(valor) || String(valor).split(':')[0].slice(0, 30));
      throw recusa();
    }
    await shell.openExternal(seguro); // NOSONAR: endereço já conferido pela regra; o app não faz o pedido, só entrega ao navegador
    return seguro;
  };
}

module.exports = { REGRAS, comHosts, conferir, criarAbridor, hostDe };
