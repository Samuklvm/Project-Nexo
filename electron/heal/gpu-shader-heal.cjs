/*
 * Consertos · o que sobrou da limpeza do cache de shader (0.11.21, A8). Um arquivo que o driver segura aberto não pode ser
 * apagado na hora. O Windows sabe apagar no próximo início (MoveFileEx), mas isso pede administrador e roda como o sistema:
 * numa pasta que qualquer programa da pessoa pode trocar por um atalho, apagaria outra coisa. Aqui quem termina é o próprio
 * Nexo, com a permissão da pessoa, quando ele abre de novo: só os arquivos de antes do pedido, com o oráculo liberando e sem
 * jogo aberto. O que nasceu depois é cache novo e fica.
 *
 * createShaderHeal({ apagar, guardado, guardar }) → {
 *   limpar(id, pode)   → a resposta de apagar(); guarda { [id]: quando } se sobrou arquivo preso
 *   terminar(pode)     → { apagados, faltam }: faltam é quantos caches continuam com arquivo preso
 * }
 * apagar(id, { pode, ate }) é o limparShader de electron/imunidade/windows.cjs.
 */
'use strict';

const VALE_MS = 14 * 86400000; // depois disso, o que continua preso está em uso de verdade

function createShaderHeal({ apagar, guardado, guardar, now = Date.now }) {
  return {
    async limpar(id, pode) {
      const at = now();
      const feito = await apagar(id, { pode });
      const { [id]: antes, ...outros } = guardado() || {};
      if (feito.ok && (feito.presos || antes)) guardar(feito.presos ? { ...outros, [id]: at } : outros);
      return feito;
    },
    async terminar(pode) {
      const faltam = {};
      let apagados = 0;
      for (const [id, at] of Object.entries(guardado() || {})) {
        if (now() - at > VALE_MS) continue;
        const feito = await apagar(id, { pode, ate: at });
        apagados += feito.apagados || 0;
        if (!feito.ok || feito.presos) faltam[id] = at;
      }
      guardar(faltam);
      return { apagados, faltam: Object.keys(faltam).length };
    }
  };
}

module.exports = { createShaderHeal };
