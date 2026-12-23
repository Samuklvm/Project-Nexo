/*
 * O que nenhuma limpeza do Nexo apaga (v0.11.21, item 29), numa lista só. Toda limpeza passa cada arquivo por protegido() antes.
 *
 *   PASTAS     caches de shader: apagar faz o jogo engasgar até a placa preparar tudo de novo. O único caminho que mexe neles é o
 *              conserto da Imunidade, a pedido, depois de a placa falhar.
 *   ARQUIVOS   projetos de vídeo e o cadeado que diz que alguém está com o projeto aberto
 */
'use strict';

const PASTAS = new Set([
  'd3dscache', 'dxcache', 'dxccache', 'vkcache', 'glcache', 'nv_cache', 'computecache', 'shadercache', 'gpucache', 'dxvk-cache',
  'mesa_shader_cache', 'mesa_shader_cache_db', 'mesa_shader_cache_sf', 'radv_builtin_shaders', 'deriveddatacache'
]);
const ARQUIVOS = /\.(prproj-lock|prproj|aep|drp|drt|dra|dxvk-cache|kdenlive|mlt|veg|blend)$/i;

/** 'shader' | 'projeto' | null. Vale para o Windows e o Linux: as duas barras separam pastas. */
function protegido(caminho) {
  const partes = String(caminho || '').split(/[\\/]+/);
  if (ARQUIVOS.test(partes.at(-1))) return 'projeto';
  return partes.some((parte) => PASTAS.has(parte.toLowerCase())) ? 'shader' : null;
}

module.exports = { protegido, PASTAS };
