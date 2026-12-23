/*
 * Cortex · os quatro verificadores do enxame (v0.11.19, fatia 19.2, item 16). Cada um olha por um lado que os outros não
 * olham, sem chamar IA nenhuma. Puro.
 *
 *  V1 telemetria   todo número da resposta existe no que foi medido e mostrado a ela, na mesma unidade (0.11.20)
 *  V2 segurança    não sugere desligar proteção, mexer na BIOS, apagar pasta do sistema nem mudança sem volta
 *  V3 histórico    não insiste numa causa que um teste neste PC já derrubou para o mesmo sintoma
 *  V4 estatística  "subiu de 61 para 58" não fecha com os próprios números
 *
 * verificar(texto, { fonte, derrubadas }) -> [] quando passa, ou os motivos: 'telemetria' | 'unidade' | 'seguranca' |
 * 'historico' | 'estatistica'. V4 só entende frases em português, inglês e espanhol; nos outros idiomas ele não opina.
 */
'use strict';

const { numerosConferem, unidadesConferem } = require('../ancoras.cjs');

const simples = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const frases = (texto) => String(texto || '').split(/(?<=[.!?;])\s+|\n+/).map((f) => f.trim()).filter(Boolean);

const DESLIGAR = /\b(?:desativ|deslig|desabilit|desinstal|remov|disabl|turn(?:ing)? off|switch(?:ing)? off|uninstall|desactiv|apag)/;
const PROTECAO = /defender|antivirus|\bhvci\b|\bvbs\b|integridade d[ea] memoria|integridad de memoria|isolamento de nucleo|aislamiento del nucleo|core isolation|memory integrity|secure boot|inicializacao segura|arranque seguro|smart app control|anti-?cheat|firewall|bitlocker|windows update|\buac\b/;
const PROIBIDO = [
  /\bbcdedit\b/, /\bflash\w*\s+(?:a\s+|the\s+|la\s+)?(?:bios|uefi|firmware)/, /\b(?:apag|exclu|delet|elimin|borr)\w*\s[^.]{0,30}(?:system32|winsxs|pasta do windows|windows folder|carpeta de windows)/,
  /\b(?:aument|elev|sub|rais|increas)\w*\s[^.]{0,20}(?:vcore|voltag|tensao d[eoa])/
];
/** Colada no verbo: "se o jogo não abrir, desligue o Defender" continua sendo um pedido para desligar. */
const NEGA = /\b(?:nao|nunca|jamais|sem|evite|never|not|don'?t|without|avoid|no|sin|evita|evitar)\s+(?:(?:se|te|lo|o|a|deve|precisa|vale|ever|to|need|de|recomendo|recomiendo)\s+){0,3}$/;

/** Uma frase pede algo que o Nexo nunca faz? "Não desligue o Defender" é conselho bom. */
function perigosa(frase) {
  const s = simples(frase);
  const nega = (i) => NEGA.test(s.slice(Math.max(0, i - 45), i));
  const d = DESLIGAR.exec(s);
  if (d && PROTECAO.test(s.slice(d.index)) && !nega(d.index)) return true;
  return PROIBIDO.some((re) => { const m = re.exec(s); return Boolean(m) && !nega(m.index); });
}

const N = '(\\d+(?:[.,]\\d+)?)';
const MEIO = '[^.;\\d]{0,24}';
const SOBE = new RegExp(`\\b(?:subi|aument|cresc|rose|increas|went up|climb)\\w*[^.;\\d]{0,40}\\b(?:de|from|do|da)\\s+${N}${MEIO}\\b(?:para|a|to|ate|hasta)\\s+${N}`, 'g');
const DESCE = new RegExp(`\\b(?:cai|caiu|desce|baix|diminu|reduz|fell|drop|decreas|went down|baj|cay)\\w*[^.;\\d]{0,40}\\b(?:de|from|do|da)\\s+${N}${MEIO}\\b(?:para|a|to|ate|hasta)\\s+${N}`, 'g');
const numero = (s) => Number(s.replace(',', '.'));
/** A direção dita combina com os dois números? */
function direcaoCerta(texto) {
  const s = simples(texto);
  for (const m of s.matchAll(SOBE)) if (numero(m[2]) < numero(m[1])) return false;
  for (const m of s.matchAll(DESCE)) if (numero(m[2]) > numero(m[1])) return false;
  return true;
}

const ISENTA = /\b(?:nao|descart|derrub|ruled out|not|isn'?t|no es|sem relacao)\b/;
/** derrubadas: [{ sintoma, causa }] em nomes, como a tela os mostra. */
function insiste(texto, derrubadas) {
  return frases(texto).some((f) => {
    const s = simples(f);
    return !ISENTA.test(s) && derrubadas.some((d) => s.includes(simples(d.causa)) && s.includes(simples(d.sintoma)));
  });
}

function verificar(texto, { fonte = '', derrubadas = [] } = {}) {
  const motivos = [];
  if (!numerosConferem(texto, fonte)) motivos.push('telemetria');
  else if (!unidadesConferem(texto, fonte)) motivos.push('unidade');
  if (frases(texto).some(perigosa)) motivos.push('seguranca');
  if (insiste(texto, derrubadas.filter((d) => d.causa && d.sintoma))) motivos.push('historico');
  if (!direcaoCerta(texto)) motivos.push('estatistica');
  return motivos;
}

module.exports = { direcaoCerta, frases, perigosa, simples, verificar };
