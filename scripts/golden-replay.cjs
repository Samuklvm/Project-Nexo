/*
 * Golden Replay (0.11.19, item 23): os mesmos casos fixos respondidos de três jeitos, para saber se a pilha de IAs
 * grátis do Cortex vale o que gasta. Não roda no app nem no CI: usa cota de verdade.
 *
 *   NEXO_GOLDEN_OPENROUTER=sk-or-… node scripts/golden-replay.cjs [opções]
 *   node scripts/golden-replay.cjs --simular          as IAs são falsas; só prova que os três braços rodam
 *
 *   --bracos simples,pilha     quais braços (padrão: simples e pilha; mais o opus com --pago)
 *   --pago 1.50                liga o braço do Claude Opus 5.5, com este teto em US$ (chave em ANTHROPIC_API_KEY)
 *   --nivel medio|alto|maximo  o esforço da pilha (padrão: alto, até 6 pedidos por caso)
 *   --casos 12                 só os primeiros N, alternando os dois tipos
 *   --pausa 20                 segundos entre os casos (os limites grátis são por minuto)
 *   --guardar                  guarda cada resposta em release/golden-<nível>.json e, na próxima vez, continua de onde parou
 *
 * Outras chaves grátis: NEXO_GOLDEN_GROQ, _NVIDIA, _GEMINI, _MISTRAL e _CLOUDFLARE. As chaves ficam só na memória.
 * Um caso sem resposta (sem cota, provedor fora do ar) fica de fora da comparação: não é erro da IA.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { CASOS } = require('./golden/casos.cjs');
const { OPUS, criarBracos } = require('./golden/bracos.cjs');
const { comparar, media, notaDe } = require('./golden/regua.cjs');

const PROVEDORES = ['groq', 'nvidia', 'gemini', 'mistral', 'cloudflare'];
const DESISTE = 3; // falhas seguidas que encerram um braço
const PASTA = path.join(__dirname, '../release'); // fora do git
/** O nome do arquivo sai daqui, nunca da linha de comando. */
const ARQUIVOS = { medio: 'golden-medio.json', alto: 'golden-alto.json', maximo: 'golden-maximo.json' };
const NOMES = { simples: 'uma IA grátis', opus: 'Claude Opus 5.5', pilha: 'pilha grátis' };

/** Um de cada tipo por vez, para uma corrida curta não ver um tipo só. */
function alternar(casos) {
  const tipos = [...new Set(casos.map((c) => c.tipo))].map((t) => casos.filter((c) => c.tipo === t));
  const maior = Math.max(0, ...tipos.map((t) => t.length));
  return Array.from({ length: maior }, (_, i) => tipos.map((t) => t[i])).flat().filter(Boolean);
}

/** O mesmo createIa do app, sem disco e sem cofre: nada do que a pessoa tem conectado é lido ou mudado. */
async function iaDeVerdade({ env, tetoUsd, log }) {
  const { createIa } = require('../electron/ia.cjs');
  const semDisco = { readFile: async () => { throw new Error('ENOENT'); }, writeFile: async () => {}, rm: async () => {} };
  const ia = createIa({ fs: semDisco, path, dir: path.sep, fetch: globalThis.fetch, safeStorage: { isAsyncEncryptionAvailable: async () => false }, log });
  await ia.state();
  if (env.NEXO_GOLDEN_OPENROUTER) await ia.setKey(env.NEXO_GOLDEN_OPENROUTER);
  for (const id of PROVEDORES) {
    const chave = env[`NEXO_GOLDEN_${id.toUpperCase()}`];
    if (chave) await ia.setProviderKey(id, chave); // eslint-disable-line no-await-in-loop -- são poucas
  }
  if (tetoUsd > 0) {
    if (!env.ANTHROPIC_API_KEY) throw new Error('O braço do Opus precisa da chave em ANTHROPIC_API_KEY.');
    await ia.setProviderKey('anthropic', env.ANTHROPIC_API_KEY);
    await ia.setByok({ capUsd: tetoUsd, model: { anthropic: OPUS } });
  }
  return ia;
}

/** IAs falsas: a simples erra às vezes, a paga e a maioria da pilha acertam. Só servem para ver os três braços andarem. */
function iaFalsa() {
  let n = 0;
  const certa = (caso) => {
    if (caso.nada || (caso.tipo === 'causa' && !caso.aceita.length)) return '[NADA]';
    if (caso.tipo === 'causa') return `- ${caso.aceita[0]} | 80% | aparece junto nas medidas`;
    return `Os números mostram isto: ${caso.dados.join('; ')}.`;
  };
  const casoDe = (msgs) => CASOS.find((c) => msgs.at(-1).content.includes(c.tipo === 'causa' ? c.fatos[0] : `Pergunta: ${c.pergunta}`) && (c.tipo === 'causa' || msgs.at(-1).content.includes(c.dados[0])));
  const responder = (msgs, erra) => { const caso = casoDe(msgs); return caso && !erra ? certa(caso) : 'O PC chegou a 987 graus.'; };
  return {
    ask: async (msgs, { soPago = false }) => { n += 1; return { text: responder(msgs, !soPago && n % 3 === 0), model: soPago ? OPUS : 'falsa/uma:free' }; },
    enxame: async (msgs, { n: vozes }) => ({ pedidos: vozes, respostas: Array.from({ length: vozes }, (_, i) => ({ texto: responder(msgs, i === 1), modelo: `falsa/${i}:free`, provedor: 'falsa', familia: `f${i}` })) })
  };
}

/** Caso por caso, um braço depois do outro: a hora do dia pesa igual para todos. -> [{ caso, braco, nota | falha, ... }] */
async function correr({ casos, bracos, prontos = [], pausaMs = 0, aoTerminar = () => {} }) {
  const feitos = prontos.filter((r) => Number.isFinite(r.nota));
  const seguidas = Object.fromEntries(Object.keys(bracos).map((b) => [b, 0]));
  for (const caso of casos) {
    let usou = false;
    for (const [braco, responder] of Object.entries(bracos)) {
      if (seguidas[braco] >= DESISTE || feitos.some((r) => r.caso === caso.id && r.braco === braco)) continue;
      const t0 = Date.now();
      usou = true;
      let r;
      try {
        const { saida, chamadas, modelos } = await responder(caso); // eslint-disable-line no-await-in-loop -- de propósito, um por vez
        r = { caso: caso.id, braco, nota: notaDe(caso, saida), saida, chamadas, modelos, ms: Date.now() - t0 };
        seguidas[braco] = 0;
      } catch (e) {
        r = { caso: caso.id, braco, falha: String(e?.message || e).slice(0, 200) };
        seguidas[braco] += 1;
      }
      feitos.push(r);
      aoTerminar(r, feitos);
    }
    if (usou && pausaMs) await new Promise((ok) => { setTimeout(ok, pausaMs); }); // eslint-disable-line no-await-in-loop
  }
  return feitos;
}

function resumir(feitos) {
  const notas = (braco) => new Map(feitos.filter((r) => r.braco === braco && Number.isFinite(r.nota)).map((r) => [r.caso, r.nota]));
  const nomes = [...new Set(feitos.map((r) => r.braco))];
  const bracos = nomes.map((braco) => {
    const rs = feitos.filter((r) => r.braco === braco && Number.isFinite(r.nota));
    return { braco, casos: rs.length, acerto: media(rs.map((r) => r.nota)), inventou: rs.filter((r) => r.saida.inventou).length, chamadas: rs.reduce((s, r) => s + r.chamadas, 0), falhas: feitos.filter((r) => r.braco === braco && r.falha).length };
  });
  const contra = nomes.includes('pilha') ? nomes.filter((b) => b !== 'pilha').map((b) => ({ contra: b, ...comparar(notas('pilha'), notas(b)) })) : [];
  return { bracos, contra };
}

const pct = (v) => (v === null ? '--' : `${Math.round(v * 100)}%`);
function tabela({ bracos, contra }) {
  const linhas = bracos.map((b) => `${NOMES[b.braco].padEnd(18)} ${pct(b.acerto).padStart(5)} de acerto em ${b.casos} casos, ${b.chamadas} pedidos${b.inventou ? `, ${b.inventou} com número inventado` : ''}${b.falhas ? `, ${b.falhas} sem resposta` : ''}`);
  for (const c of contra) linhas.push(`pilha contra ${NOMES[c.contra]}: ${c.vitorias} a ${c.derrotas} em ${c.casos} casos, ${c.veredito} (chance de ser acaso: ${pct(c.acaso)})`);
  return linhas.join('\n');
}

function lerOpcoes(args) {
  const { values: v } = parseArgs({ args, options: { bracos: { type: 'string' }, casos: { type: 'string' }, nivel: { type: 'string', default: 'alto' }, pago: { type: 'string' }, pausa: { type: 'string' }, guardar: { type: 'boolean', default: false }, simular: { type: 'boolean', default: false } } });
  const tetoUsd = v.pago === undefined ? 0 : Number(v.pago);
  if (!(tetoUsd >= 0 && tetoUsd <= 20)) throw new Error('--pago é o teto em US$, de 0 a 20.');
  if (!['medio', 'alto', 'maximo'].includes(v.nivel)) throw new Error('--nivel é medio, alto ou maximo.');
  const bracos = v.bracos ? v.bracos.split(',') : ['simples', ...(tetoUsd > 0 || v.simular ? ['opus'] : []), 'pilha'];
  if (bracos.some((b) => !Object.hasOwn(NOMES, b))) throw new Error('--bracos aceita simples, opus e pilha.');
  if (bracos.includes('opus') && !(tetoUsd > 0) && !v.simular) throw new Error('O braço do Opus gasta dinheiro: diga o teto com --pago.');
  return { bracos, nivel: v.nivel, tetoUsd, simular: v.simular, guardar: v.guardar, casos: v.casos ? Number(v.casos) : CASOS.length, pausaMs: v.simular ? 0 : 1000 * Number(v.pausa ?? 20) };
}

async function main(args = process.argv.slice(2), env = process.env, pasta = PASTA) {
  const o = lerOpcoes(args);
  if (!o.simular && !env.NEXO_GOLDEN_OPENROUTER && !PROVEDORES.some((id) => env[`NEXO_GOLDEN_${id.toUpperCase()}`])) throw new Error('Falta uma chave grátis em NEXO_GOLDEN_OPENROUTER (ou use --simular).');
  const ia = o.simular ? iaFalsa() : await iaDeVerdade({ env, tetoUsd: o.tetoUsd, log: () => {} });
  const todos = criarBracos({ ia, nivel: o.nivel });
  const bracos = Object.fromEntries(o.bracos.map((b) => [b, todos[b]]));
  const marca = { nivel: o.nivel, simulado: o.simular };
  const arquivo = path.join(pasta, ARQUIVOS[Object.keys(ARQUIVOS).find((n) => n === o.nivel)]);
  let prontos = [];
  if (o.guardar && fs.existsSync(arquivo)) {
    const antes = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
    if (antes.simulado !== marca.simulado) throw new Error(`${path.basename(arquivo)} guarda uma corrida ${antes.simulado ? 'simulada' : 'de verdade'}. Mude o arquivo de lugar antes de começar outra.`);
    prontos = antes.resultados;
  }
  const guardar = (feitos) => { if (!o.guardar) return; fs.mkdirSync(pasta, { recursive: true }); fs.writeFileSync(arquivo, JSON.stringify({ ...marca, resultados: feitos }, null, 1)); };
  const feitos = await correr({
    casos: alternar(CASOS).slice(0, o.casos), bracos, prontos, pausaMs: o.pausaMs,
    aoTerminar: (r, ate) => { guardar(ate); if (!o.simular) console.log(`${r.caso} · ${NOMES[r.braco]}: ${r.falha || r.nota}`); }
  });
  const resumo = resumir(feitos);
  console.log(`${o.simular ? 'SIMULAÇÃO: as IAs são falsas, estes números não medem nada.\n' : ''}${tabela(resumo)}`);
  return resumo;
}

if (require.main === module) main().catch((e) => { console.error(e.message); process.exitCode = 1; });

module.exports = { alternar, correr, iaDeVerdade, iaFalsa, lerOpcoes, main, resumir, tabela };
