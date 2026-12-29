/*
 * Como a placa de vídeo, a rede e o som interno chamam o processador (v0.11.21, item 16). Funções puras em cima do que
 * "Nexo.SensorHost.exe --irq" leu; quem grava e quem devolve sozinho é o serviço de ajustes (privilege-host/Interrupcoes.cs).
 *
 *   doColetor(texto)          → { aparelhos: [{ id, nome, tipo, aceitaMensagem, porMensagem, politica, nucleos }], nucleos }
 *   sugestoes(lido)           → [{ device, what: 'msi' | 'nucleos', nome, tipo }]
 *   validarVolta(what, back)  → a volta que o serviço entregou, só com os campos conhecidos, ou lança
 *   noDiario(what, back)      → { previousRawValue, previousRegType } do valor que o Diário mostra
 *
 * Discos e controladores USB nunca aparecem aqui: um erro neles deixa o PC sem iniciar ou sem teclado. DevicePriority
 * também não: passar na frente de tudo atrasa o teclado, o mouse e o som.
 */
'use strict';

const APARELHO = /^PCI\\VEN_[0-9A-Fa-f]{4}&DEV_[0-9A-Fa-f]{4}[&A-Za-z0-9_]{0,60}\\[A-Za-z0-9&_.-]{1,80}$/;
const NOMES = { msi: ['MSISupported'], nucleos: ['DevicePolicy', 'AssignmentSetOverride'] };
const TIPOS = ['video', 'rede', 'som'];
const MASCARA = /^(?:[0-9A-F]{2}){8}$/;
const BYTES = /^(?:[0-9A-F]{2}){0,128}$/;
const REG = { 1: 'REG_SZ', 2: 'REG_EXPAND_SZ', 3: 'REG_BINARY', 4: 'REG_DWORD', 7: 'REG_MULTI_SZ', 11: 'REG_QWORD', 0: 'REG_NONE' };

function doColetor(texto) {
  let lido;
  try { lido = JSON.parse(String(texto).trim()); } catch { return { aparelhos: [], nucleos: null }; }
  const aparelhos = (Array.isArray(lido?.aparelhos) ? lido.aparelhos : []).filter((a) => APARELHO.test(a?.id) && TIPOS.includes(a.tipo)).slice(0, 32).map((a) => ({
    id: a.id, nome: String(a.nome || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 100), tipo: a.tipo, aceitaMensagem: a.aceitaMensagem === true,
    porMensagem: typeof a.porMensagem === 'boolean' ? a.porMensagem : null, politica: Number.isInteger(a.politica) ? a.politica : null, nucleos: typeof a.nucleos === 'string' ? a.nucleos : null
  }));
  return { aparelhos, nucleos: MASCARA.test(lido?.nucleos) ? lido.nucleos : null };
}

function sugestoes({ aparelhos, nucleos }) {
  const saida = [];
  for (const { id: device, nome, tipo, aceitaMensagem, porMensagem, politica, nucleos: escolhidos } of aparelhos) {
    if (!nome) continue;
    if (aceitaMensagem && porMensagem === false) saida.push({ device, what: 'msi', nome, tipo });
    // Quem já escolheu os núcleos (a pessoa ou o driver) fica com a escolha.
    if (tipo === 'video' && nucleos && !politica && !escolhidos) saida.push({ device, what: 'nucleos', nome, tipo });
  }
  return saida;
}

function validarVolta(what, back) {
  const nomes = Object.hasOwn(NOMES, what) ? NOMES[what] : null;
  const valores = back?.values;
  if (!nomes || ![0, 1, 2].includes(back?.keys) || !valores || Object.keys(valores).length !== nomes.length) throw new Error('irq-volta');
  const values = {};
  for (const nome of nomes) {
    const v = valores[nome];
    if (v === undefined || (v !== null && !(Number.isInteger(v.type) && v.type >= 0 && v.type <= 11 && BYTES.test(v.hex)))) throw new Error('irq-volta');
    values[nome] = v && { type: v.type, hex: v.hex };
  }
  return { keys: back.keys, values };
}

/** O último valor é o que diz mais: o MSISupported, ou os núcleos escolhidos. */
function noDiario(what, back) {
  const valor = back?.values?.[NOMES[what]?.at(-1)];
  if (valor === undefined) return { previousRawValue: null, previousRegType: null };
  return valor === null ? { previousRawValue: null, previousRegType: 'AUSENTE' } : { previousRawValue: valor.hex, previousRegType: REG[valor.type] || null };
}

module.exports = { APARELHO, NOMES, doColetor, noDiario, sugestoes, validarVolta };
