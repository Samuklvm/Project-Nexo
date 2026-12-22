/*
 * Retomada no meio da resposta 2.0 (0.11.19, item 24). A 1.0 (src/ia/stream.js) já emenda a frase quando um modelo cai;
 * aqui entram as três coisas que faltavam:
 *
 *  - criarVigia: percebe o modelo PARADO, e não só o que caiu. Na conversa, um grátis tem 12 s para dar o primeiro sinal
 *    e 8 s entre um pedaço e outro; quem está raciocinando, quem é lento de costume, a IA local e a paga esperam mais.
 *  - criarPortao: um pedido de ferramenta ou um JSON pela metade nunca entra na resposta. Fica num buffer invisível até
 *    fechar; se o modelo cair antes, o próximo recomeça do ponto anterior e escreve o pedido inteiro (nada de meio
 *    comando de um modelo colado em meio comando de outro). Dentro de um bloco de código só saem linhas inteiras.
 *  - pontoDeRetomada e emendarCodigo: a volta dentro de um bloco de código, por linha (o código da conversa é
 *    PowerShell, Bash e JSON, que um leitor de JavaScript não entende; a linha inteira vale para todos).
 *
 * O vigia usa relógio; o resto é puro.
 */
'use strict';

const Stream = require('../../src/ia/stream.js');
const { TAGS } = require('../ia-tools/dialetos.cjs');

const PRIMEIRO_MS = 12000;
const ENTRE_MS = 8000;
const SEGURA_MAX = 4000; // o mesmo limite do filtro de ferramentas da tela: um JSON maior que isso segue ao vivo

/**
 * Quanto esperar por este modelo. curto: alguém está lendo e há outro grátis para tentar.
 * ttft: a média medida deste modelo (ms): quem costuma levar 9 s para começar ganha 27, não 12.
 */
function limites({ curto = false, pensa = false, ttft = null, timeoutMs = 60000, idleMs = 30000 } = {}) {
  if (!curto) return { primeiro: timeoutMs, entre: idleMs, pensando: idleMs, curto: false };
  const costume = Number.isFinite(ttft) ? ttft * 3 : 0;
  return {
    primeiro: Math.min(timeoutMs, Math.max(PRIMEIRO_MS, costume, pensa ? idleMs : 0)),
    entre: Math.min(idleMs, ENTRE_MS),
    pensando: idleMs,
    curto: true
  };
}

/**
 * O vigia de uma tentativa. sinal('rede' | 'pensando' | 'texto') a cada coisa que chega; quando o prazo passa, chama
 * parar() uma vez e motivo diz qual foi: 'sem-resposta', 'parado' ou 'demorou' (o total).
 * No modo curto, 'rede' (cabeçalho, comentário para manter a conexão) não conta como resposta: um provedor pode ficar
 * minutos mandando ": PROCESSING" sem escrever nada.
 */
function criarVigia({ limite, totalMs, parar }) {
  let fase = 'primeiro';
  let motivo = null;
  let timer = null;
  const cortar = (qual) => { if (motivo) return; motivo = qual; clearTimeout(timer); parar(); };
  const armar = () => {
    clearTimeout(timer);
    if (motivo) return;
    timer = setTimeout(cortar, limite[fase], fase === 'primeiro' ? 'sem-resposta' : 'parado');
  };
  const total = setTimeout(cortar, totalMs, 'demorou');
  armar();
  return {
    sinal(tipo) {
      if (tipo === 'rede') {
        if (limite.curto) return;
        if (fase === 'primeiro') fase = 'entre';
      } else fase = tipo === 'pensando' ? 'pensando' : 'entre';
      armar();
    },
    fim() { clearTimeout(timer); clearTimeout(total); },
    get motivo() { return motivo; }
  };
}

const CERCA = /^[ \t]*```([^\n`]*)$/;

/** Onde a resposta parou: dentro de um bloco de código aberto (e de qual linguagem) ou no texto comum. */
function pontoDeRetomada(texto) {
  let aberto = null;
  for (const linha of String(texto || '').split('\n')) {
    const m = CERCA.exec(linha);
    if (m) aberto = aberto ? null : { lingua: m[1].trim() };
  }
  return aberto;
}

/** O aviso a mais para o próximo modelo quando a parada foi dentro de um bloco de código. */
const avisoDeCodigo = (ponto) => (ponto
  ? ` A resposta parou dentro de um bloco de código${ponto.lingua ? ` (${ponto.lingua})` : ''}, depois de uma linha inteira: escreva só a próxima linha do código em diante, sem abrir o bloco de novo, e feche com \`\`\` no fim.`
  : '');

/** Emenda código por linha: tira a cerca reaberta e as linhas que o novo modelo repetiu, sem mexer no recuo. */
function emendarCodigo(antes, continuacao) {
  const novas = String(continuacao || '').replace(/^\n+/, '').split('\n');
  if (novas.length > 1 && CERCA.test(novas[0]) && novas[0].trim() !== '```') novas.shift();
  const velhas = String(antes || '').split('\n');
  const igual = (a, b) => a.trimEnd() === b.trimEnd();
  for (let k = Math.min(velhas.length, novas.length, 60); k > 0; k -= 1) {
    const fim = velhas.slice(-k);
    if (fim.some((l) => l.trim()) && fim.every((l, i) => igual(l, novas[i]))) { novas.splice(0, k); break; }
  }
  return novas.length ? `\n${novas.join('\n')}` : '';
}

/** A continuação pronta para entrar depois de `antes`. */
const emendar = (antes, continuacao) => (pontoDeRetomada(antes) ? emendarCodigo(antes, continuacao) : Stream.joinResume(antes, continuacao));

/** Fim (depois do fecho) do que está sendo segurado, ou -1 se ainda não fechou. */
function fimDoSegurado(modo, s) {
  if (modo.fecha) { const at = s.indexOf(modo.fecha, 1); return at < 0 ? -1 : at + modo.fecha.length; }
  let fundo = 0;
  let aspas = false;
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (aspas) { if (c === '\\') i += 1; else if (c === '"') aspas = false; } else if (c === '"') aspas = true;
    else if (c === '{') fundo += 1;
    else if (c === '}') { fundo -= 1; if (!fundo) return i + 1; }
  }
  return -1;
}

// Cada par: no começo de uma linha do pedaço, ou (true) também no começo do pedaço, se ele abre uma linha.
const porLinha = (corpo) => ({ true: new RegExp(`(^|\\n)${corpo}`, 'i'), false: new RegExp(`(\\n)${corpo}`, 'i') });
const INICIO_JSON = porLinha('[ \\t]*(?:```json[^\\n]*\\n|\\{)');
const INICIO_CODIGO = porLinha('[ \\t]*```(?!json)[^\\n`]*(?=\\n)');
const CERCA_ABRINDO = porLinha('[ \\t]*(?:`{1,2}|```[^\\n`]*)$'); // a linha da cerca ainda não acabou de chegar

/** O primeiro ponto do texto em que começa algo para segurar. -> { at, modo } | null */
function inicioDoSegurado(s, noComeco) {
  let achado = null;
  for (const t of TAGS) { const at = s.indexOf(t.open); if (at >= 0 && (!achado || at < achado.at)) achado = { at, modo: { fecha: t.close } }; }
  const j = INICIO_JSON[noComeco].exec(s);
  if (j) {
    const at = j.index + j[1].length;
    if (!achado || at < achado.at) achado = { at, modo: j[0].includes('`') ? { fecha: '\n```' } : { json: true } };
  }
  return achado;
}

/** Quantos caracteres do fim ainda podem virar o começo de um pedido. */
function rabo(s, noComeco) {
  for (let n = Math.min(16, s.length); n > 0; n -= 1) { const f = s.slice(-n); if (TAGS.some((t) => t.open.startsWith(f))) return n; }
  const m = CERCA_ABRINDO[noComeco].exec(s);
  return m ? m[0].length - m[1].length : 0;
}

/**
 * O portão da resposta: feed(pedaço) -> o que já pode aparecer; flush() -> o resto (a resposta terminou bem). Se o modelo
 * cair, ninguém chama o flush e o que estava segurado some junto com ele.
 * codigo: a resposta retomada já estava dentro de um bloco de código.
 */
function criarPortao({ codigo = false, noComeco = true } = {}) {
  const palavras = Stream.createWordGate();
  let buf = '';
  let modo = codigo ? 'codigo' : null; // null | 'codigo' | { fecha } | { json }
  let comeco = noComeco; // o que vem a seguir está no começo de uma linha?
  const solta = (s) => { if (s.trim() || s.includes('\n')) comeco = /\n[ \t]*$/.test(s); return palavras.feed(s); };
  const leva = (n) => { const s = buf.slice(0, n); buf = buf.slice(n); return s; };

  /** Bloco de código: linhas inteiras. A quebra do fim fica guardada, para a retomada entrar na linha de baixo. */
  function linhas() {
    const fecha = /\n[ \t]*```[ \t]*(?=\n)/.exec(buf);
    if (fecha) { modo = null; return palavras.flush() + solta(leva(fecha.index + fecha[0].length)) + palavras.flush(); }
    const at = buf.lastIndexOf('\n');
    return at > 0 ? palavras.flush() + leva(at) : '';
  }
  function feed(texto) {
    buf += String(texto || '');
    let out = '';
    for (;;) {
      if (modo === 'codigo') {
        out += linhas();
        if (modo === 'codigo') return out;
        continue;
      }
      if (modo) {
        const fim = fimDoSegurado(modo, buf);
        if (fim < 0 && buf.length < SEGURA_MAX) return out;
        modo = null;
        out += solta(leva(fim < 0 ? buf.length : fim)) + palavras.flush();
        continue;
      }
      const s = inicioDoSegurado(buf, comeco);
      const cerca = INICIO_CODIGO[comeco].exec(buf);
      if (cerca && (!s || cerca.index < s.at)) {
        out += solta(leva(cerca.index + cerca[0].length)) + palavras.flush();
        modo = 'codigo';
        continue;
      }
      if (s) { out += solta(leva(s.at)); modo = s.modo; continue; }
      return out + solta(leva(buf.length - rabo(buf, comeco)));
    }
  }
  function flush() { const resto = palavras.flush() + buf; buf = ''; modo = null; return resto; }
  return { feed, flush };
}

module.exports = { ENTRE_MS, PRIMEIRO_MS, avisoDeCodigo, criarPortao, criarVigia, emendar, emendarCodigo, limites, pontoDeRetomada };
