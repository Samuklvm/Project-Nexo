/*
 * As regras fixas do Nexo nos hooks (v0.11.19, fatia 19.3, item 34). Registradas uma vez, na abertura, e seladas.
 *
 *   medir-em-jogo   medição e leitura comprida não começam com um jogo nem uma chamada na frente
 *   nada-escapa     um endereço aberto a pedido da IA não pode levar chave, senha nem e-mail
 *   redator         o que a IA lê de uma ferramenta passa pelo redator (electron/scrubber.cjs)
 *   soltar-em-jogo  um jogo abriu: quem lê registro em segundo plano para na hora
 */
'use strict';

const { t } = require('../../src/i18n.js');
const { limparDados } = require('../mcp/servidores/ligar.cjs');

const PESADAS = new Set(['lab_medir', 'cortex_testar_agora', 'mcp_digerir']);
const SAEM_DO_PC = new Set(['pc_abrir_site']);
const OCULTO = /<(?:oculto|chave oculta|jwt oculto|e-mail|mac)>/; // o que o redator põe no lugar de um segredo (IP e nome não contam)

/** emJogo(): o que a sonda já sabe (true, false ou null), sem ler nada novo. tipoNaFrente(): 'chamada', 'criacao' ou null. soltar(): para o subagente. */
function registrarNativos(hooks, { redigir, emJogo = () => null, tipoNaFrente = () => null, soltar = () => {} }) {
  hooks.registrar('PreToolUse', 'medir-em-jogo', ({ ferramenta }) => {
    if (!PESADAS.has(ferramenta)) return null;
    if (emJogo() === true) return t('system.ia.hook.jogo');
    return tipoNaFrente() === 'chamada' ? t('system.ia.hook.chamada') : null;
  });
  hooks.registrar('PreToolUse', 'nada-escapa', ({ ferramenta, args }) => {
    if (!SAEM_DO_PC.has(ferramenta)) return null;
    // decodeURI: um segredo escrito com %xx também conta.
    const textos = Object.values(args || {}).filter((v) => typeof v === 'string').flatMap((v) => { try { return [v, decodeURIComponent(v)]; } catch { return [v]; } });
    return textos.some((v) => OCULTO.test(redigir(v))) ? t('system.ia.hook.segredo') : null;
  });
  hooks.registrar('PostToolUse', 'redator', ({ dados }) => (dados && typeof dados === 'object' ? limparDados(dados, redigir) : undefined));
  hooks.registrar('OnGameFocus', 'soltar-em-jogo', () => soltar());
  hooks.selar();
  return hooks;
}

module.exports = { registrarNativos };
