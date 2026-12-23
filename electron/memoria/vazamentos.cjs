/*
 * Programas que incham (v0.11.20, item 65): um defeito comum é abrir e nunca devolver, e aí o uso só sobe, hora após hora.
 * Subir uma vez não é defeito (abrir abas, carregar uma fase): aqui o MENOR valor de cada quarto do tempo observado tem que
 * ser maior que o do quarto anterior. Quem sobe e desce, ou sobe e para, não entra.
 *
 *   createVazamentos() → { anotar(leitura), achados(), leitura() }
 *     leitura → { memoria, programas: [{ pid, nome, inicio, itens, propria, desenho, janelas, maxItens }] }, a cada PASSO_MS
 *   achados → [{ nome, tipo, de, agora, horas, limite, restam }], um por programa, o pior primeiro
 *     tipo: 'memoria' (bytes), 'itens' (arquivos, chaves e afins abertos), 'desenho' e 'janelas' (o Windows dá 10 mil)
 *     restam: horas até o limite nesse ritmo, ou null
 */
'use strict';

const PASSO_MS = 10 * 60000;
const HORA_MS = 60 * 60000;
const MAX_PONTOS = 144; // um dia
const MIN_PONTOS = 9;
const MIN_HORAS = 1.5;
const SUMIU_MS = 65 * 60000;
const MB = 1024 * 1024;
const DO_WINDOWS = 10000;
/** piso: abaixo disso ninguém sente. subiu: quanto tem que ter crescido, em número e em proporção do começo. */
const TIPOS = {
  memoria: { campo: 'propria', piso: 1500 * MB, subiu: 700 * MB, vezes: 1.5 },
  itens: { campo: 'itens', piso: 10000, subiu: 4000, vezes: 1.5 },
  desenho: { campo: 'desenho', piso: 3000, subiu: 1500, vezes: 1.5, limite: DO_WINDOWS },
  janelas: { campo: 'janelas', piso: 3000, subiu: 1500, vezes: 1.5, limite: DO_WINDOWS }
};
const PASSO_MINIMO = 0.1; // cada quarto do tempo leva ao menos um décimo da subida toda

function subindo(pontos, tipo, regra) {
  const lidos = pontos.filter((p) => Number.isFinite(p[regra.campo]));
  if (lidos.length < MIN_PONTOS) return null;
  const horas = (lidos.at(-1).em - lidos[0].em) / HORA_MS;
  if (horas < MIN_HORAS) return null;
  const quarto = lidos.length / 4;
  const pisos = [0, 1, 2, 3].map((i) => Math.min(...lidos.slice(Math.floor(i * quarto), Math.floor((i + 1) * quarto)).map((p) => p[regra.campo])));
  const subida = pisos[3] - pisos[0];
  if (!pisos.every((v, i) => i === 0 || v - pisos[i - 1] >= subida * PASSO_MINIMO) || subida <= 0) return null;
  const agora = lidos.at(-1)[regra.campo];
  const limite = regra.limite || (tipo === 'itens' && lidos.at(-1).maxItens) || null;
  const pertoDoLimite = limite !== null && agora >= limite * 0.7;
  if (!pertoDoLimite && (agora < regra.piso || subida < regra.subiu || pisos[3] < pisos[0] * regra.vezes)) return null;
  const porHora = subida / (horas * 0.75);
  return { tipo, de: lidos[0][regra.campo], agora, horas, limite, restam: limite === null ? null : Math.max(0, (limite - agora) / porHora) };
}

/** Quanto pesa no PC: perto do limite vem primeiro, depois quem mais cresceu em proporção. */
const peso = (a) => (a.limite ? a.agora / a.limite : 0) * 10 + a.agora / Math.max(1, a.de);

function createVazamentos({ agora = Date.now } = {}) {
  const historia = new Map(); // "pid:inicio" → { nome, pontos }
  let ultima = null;

  function anotar(leitura) {
    if (!Array.isArray(leitura?.programas)) return;
    const em = agora();
    ultima = { em, memoria: leitura.memoria || null };
    for (const p of leitura.programas) {
      const chave = `${p.pid}:${p.inicio}`;
      const dele = historia.get(chave) || { nome: String(p.nome || '').slice(0, 60), pontos: [] };
      historia.set(chave, dele);
      dele.pontos.push({ em, propria: p.propria, itens: p.itens, desenho: p.desenho, janelas: p.janelas, maxItens: p.maxItens });
      if (dele.pontos.length > MAX_PONTOS) dele.pontos.shift();
    }
    for (const [chave, { pontos }] of historia) if (em - pontos.at(-1).em > SUMIU_MS) historia.delete(chave);
  }

  function achados() {
    const porNome = new Map();
    for (const { nome, pontos } of historia.values()) {
      if (agora() - pontos.at(-1).em > 2.5 * PASSO_MS) continue; // já fechou
      for (const [tipo, regra] of Object.entries(TIPOS)) {
        const achado = subindo(pontos, tipo, regra);
        if (achado && (!porNome.has(nome) || peso(achado) > peso(porNome.get(nome)))) porNome.set(nome, { nome, ...achado });
      }
    }
    return [...porNome.values()].sort((a, b) => peso(b) - peso(a));
  }

  return { achados, anotar, leitura: () => ultima };
}

module.exports = { PASSO_MS, createVazamentos };
