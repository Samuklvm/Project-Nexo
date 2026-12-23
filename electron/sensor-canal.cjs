/*
 * O canal leve dos sensores (0.11.20, item 31), o lado do app (o outro é sensor-host/CanalBinario.cs). Um PC tem de 100 a
 * 300 sensores, e de uma leitura para a outra só os números mudam. A primeira resposta é o JSON inteiro, com um mapa; as
 * seguintes trazem só os números (12 bytes por sensor) e são encaixadas no JSON guardado. Mudou um sensor ou um aviso, o
 * coletor manda o JSON de novo. Um coletor antigo não conhece o mapa e segue respondendo JSON.
 *
 * createCanal({ ligado }) → { pedido(), receptor(aoLer) }
 *   pedido()         a linha para mandar ao coletor
 *   receptor(aoLer)  uma função que recebe os pedaços de UMA conexão e chama aoLer(leitura), ou aoLer(null) se a resposta
 *                    veio estragada
 */
'use strict';

const MARCA = 1; // nenhum JSON começa com este byte
const VERSAO = 1;
const CABECALHO = 16;
const POR_SENSOR = 12;
const QUEBRA = 10;
const MAIOR = 8 * 1024 * 1024;

/** O decimal mais curto que volta ao mesmo float32: o coletor mediu 45,3, não 45,29999923706055. */
function curto(v) {
  if (!Number.isFinite(v)) return null;
  for (let casas = 6; casas < 9; casas += 1) { const n = Number(v.toPrecision(casas)); if (Math.fround(n) === v) return n; }
  return Number(v.toPrecision(9));
}

/** Os números do quadro nos lugares do JSON guardado. */
function encaixar(guardada, quadro) {
  let em = CABECALHO;
  const numero = () => { const n = curto(quadro.readFloatLE(em)); em += 4; return n; };
  const devices = guardada.devices.map((d) => ({ ...d, sensors: d.sensors.map((s) => ({ ...s, value: numero(), min: numero(), max: numero() })) }));
  return { ...guardada, collectedAt: new Date(quadro.readDoubleLE(8)).toISOString(), devices };
}

function createCanal({ ligado = () => true } = {}) {
  let guardada = null; // a última leitura que veio em JSON com mapa

  function doJson(texto) {
    try {
      const leitura = JSON.parse(texto);
      guardada = Number.isInteger(leitura?.mapa) && leitura.mapa > 0 && Array.isArray(leitura.devices) ? leitura : null;
      return leitura;
    } catch { return null; }
  }
  function doQuadro(quadro) {
    if (!guardada || quadro.readUInt32LE(4) !== guardada.mapa || quadro.readUInt16LE(2) !== guardada.sensorCount) { guardada = null; return null; }
    return encaixar(guardada, quadro);
  }
  /** Quantos bytes tem a primeira resposta de `dados`: 0 = falta chegar, -1 = não é uma resposta. */
  function tamanho(dados) {
    if (dados[0] !== MARCA) return dados.indexOf(QUEBRA) + 1;
    if (dados.length < CABECALHO) return 0;
    if (dados[1] !== VERSAO) return -1;
    const todo = CABECALHO + dados.readUInt16LE(2) * POR_SENSOR;
    return dados.length >= todo ? todo : 0;
  }

  return {
    pedido: () => `{"command":"sample"${guardada && ligado() ? `,"mapa":${guardada.mapa}` : ''}}\n`,
    receptor(aoLer) {
      let dados = Buffer.alloc(0);
      return (pedaco) => {
        dados = Buffer.concat([dados, Buffer.isBuffer(pedaco) ? pedaco : Buffer.from(pedaco)]);
        while (dados.length) {
          const n = tamanho(dados);
          if (n < 0 || (n === 0 && dados.length > MAIOR)) { dados = Buffer.alloc(0); aoLer(null); return; }
          if (n === 0) return;
          const resposta = dados.subarray(0, n);
          dados = dados.subarray(n);
          aoLer(resposta[0] === MARCA ? doQuadro(resposta) : doJson(resposta.toString('utf8')));
        }
      };
    }
  };
}

module.exports = { createCanal, curto };
