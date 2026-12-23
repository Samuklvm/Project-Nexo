/*
 * Quem usa o som e o microfone no Linux (0.11.19, item 59), pelo "pw-dump" do PipeWire: um JSON com todos os nós.
 * interpretarSom(texto) → { som: [{ pid, nome }], microfone: [{ pid, nome }] }; sem resposta que preste, os dois null.
 */
'use strict';

const CLASSES = { 'Stream/Output/Audio': 'som', 'Stream/Input/Audio': 'microfone' };

function interpretarSom(texto) {
  let nos;
  try { nos = JSON.parse(texto); } catch { nos = null; }
  if (!Array.isArray(nos)) return { som: null, microfone: null };
  const achado = { som: [], microfone: [] };
  for (const no of nos) {
    const props = no?.info?.props || {};
    const lado = CLASSES[props['media.class']];
    if (!lado || no.info.state !== 'running') continue;
    // Um programa que grava a saída de som (um visualizador, a gravação de jogo) não está ouvindo o microfone.
    if (props['stream.capture.sink'] === true || props['stream.capture.sink'] === 'true') continue;
    const nome = String(props['application.name'] || props['node.name'] || '').slice(0, 60);
    achado[lado].push({ pid: Number(props['application.process.id']) || 0, nome });
  }
  return achado;
}

module.exports = { interpretarSom };
