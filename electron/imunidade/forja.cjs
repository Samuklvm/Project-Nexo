/*
 * O selo "Forja Fria" (v0.11.20, item 38): depois de um driver de vídeo ou de um Proton novo, cada jogo refaz os shaders,
 * e as primeiras partidas engasgam mesmo num PC saudável. O selo diz isso e conta as partidas até passar; assim ninguém
 * desfaz um ajuste bom nem apaga o cache (o que faria a contagem recomeçar) por causa de um engasgo que já vai embora.
 *
 * createForja({ estado, salvar, sessoesDoJogo, now })
 *   estado: o objeto guardado da Imunidade ({ driver: { versao, desde }, proton: { appid: { versao, desde } } }).
 *   sessoesDoJogo(desde, { id, nome }) → quantas partidas gravadas deste jogo desde então, ou null.
 */
'use strict';

/** O roteiro fala de 3 a 5: um jogo sozinho pede 3; para liberar a limpeza de todos, o oráculo pede 5 (CARENCIA). */
const PARTIDAS = 3;
/** Quem não grava as partidas não fica com o selo para sempre. */
const VALE_MS = 30 * 86400000;
const MAX_JOGOS = 500;

function createForja({ estado, salvar, sessoesDoJogo, now = Date.now }) {
  return {
    /** Anota a versão do Proton de cada jogo; a primeira vista não conta como troca. */
    notarProtons(versoes) {
      const s = estado();
      const antes = s.proton || {};
      const entradas = Object.entries(versoes).map(([appid, versao]) => {
        const velho = antes[appid];
        return [appid, velho?.versao === versao ? velho : { versao, desde: velho ? now() : null }];
      });
      const novos = { ...antes, ...Object.fromEntries(entradas) };
      if (JSON.stringify(novos) === JSON.stringify(antes)) return;
      s.proton = Object.fromEntries(Object.entries(novos).slice(-MAX_JOGOS));
      salvar();
    },
    /** { motivo: 'driver' | 'proton', feitas, total } ou null (forja quente, ou não sei). */
    async selo({ id = '', nome = '' } = {}) {
      const s = estado();
      const driver = s.driver?.desde ?? 0;
      const proton = s.proton?.[/^steam-(\d+)$/.exec(id)?.[1]]?.desde ?? 0;
      const desde = Math.max(driver, proton);
      if (!desde || now() - desde > VALE_MS) return null;
      const feitas = await sessoesDoJogo(desde, { id, nome });
      if (!Number.isInteger(feitas) || feitas >= PARTIDAS) return null;
      return { motivo: proton > driver ? 'proton' : 'driver', feitas, total: PARTIDAS };
    }
  };
}

module.exports = { createForja, PARTIDAS };
