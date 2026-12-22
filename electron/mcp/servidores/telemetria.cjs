/*
 * nexo-telemetry (v0.11.19, fatia 19.3, item 27): os números do PC, só leitura. O agora vem dos sensores; o passado, das
 * leituras por minuto e dos eventos que o Cortex guarda, em páginas de até 5 MiB (src/cortex/rlm/paginas.cjs).
 */
'use strict';

const { CAMPOS } = require('../../../src/cortex/rlm/rlm-repl.cjs');
const { TETO_BYTES } = require('./ligar.cjs');

const HORA = 3600000;
const LEITURA = Object.freeze({ readOnlyHint: true, destructiveHint: false, openWorldHint: false });
const COM_NOMES = Object.freeze({ ...LEITURA, openWorldHint: true }); // o evento traz nome de programa: texto de fora
const PERIODO = {
  horas: { type: 'integer', minimum: 1, maximum: 87600 }, terminouHa: { type: 'integer', minimum: 0, maximum: 87600 },
  cursor: { type: 'string', maxLength: 40 }, linhas: { type: 'integer', minimum: 1, maximum: 20000 }
};

/** agora(): o retrato dos sensores. paginaDaMemoria(pedido): minutos e eventos crus (o Cortex pode morar em outro processo). */
function criarTelemetria({ agora, paginaDaMemoria, relogio = Date.now }) {
  const periodo = ({ horas = 24, terminouHa = 0 }) => { const ate = relogio() - terminouHa * HORA; return { de: ate - horas * HORA, ate }; };
  // O redator pode aumentar um texto e o envelope também pesa: a página para um pouco antes do teto.
  const folga = (bytes) => Math.min(bytes, TETO_BYTES) * 0.8;
  return {
    nome: 'telemetria', titulo: 'Os números do PC',
    ferramentas: [
      { nome: 'agora', descricao: 'Uso de CPU, memória, placa de vídeo, disco e temperaturas neste momento.', params: { properties: {} }, anotacoes: LEITURA, palavras: 'uso atual sensores temperatura quente gpu processador memoria ram', rodar: () => agora() },
      {
        nome: 'minutos', descricao: `Leituras por minuto, cruas e em ordem, das últimas horas (campo: ${CAMPOS.join(', ')}; sem campo vêm todos). null = sem leitura.`,
        params: { properties: { campo: { type: 'string', enum: CAMPOS }, ...PERIODO } }, anotacoes: LEITURA, palavras: 'historico grafico serie tempo ontem semana temperatura uso',
        rodar: ({ campo, cursor, linhas, ...p }, { bytes }) => paginaDaMemoria({ o: 'minutos', ...periodo(p), campos: campo ? [campo] : undefined, cursor, linhas, bytes: folga(bytes) })
      },
      {
        nome: 'eventos', descricao: 'Eventos guardados, em ordem (tipo: sessao, incidente, lentidao, surpresa, diario, whea).',
        params: { properties: { tipo: { type: 'string', maxLength: 40 }, ...PERIODO } }, anotacoes: COM_NOMES, palavras: 'travada jogo sessao erro hardware mudanca pico',
        rodar: ({ tipo, cursor, linhas, ...p }, { bytes }) => paginaDaMemoria({ o: 'eventos', tipo, ...periodo(p), cursor, linhas, bytes: folga(bytes) })
      }
    ]
  };
}

module.exports = { criarTelemetria };
