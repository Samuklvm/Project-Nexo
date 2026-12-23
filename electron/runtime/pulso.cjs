/*
 * O pulso do PC (v0.11.19, fatia 19.1): a camada local do pensamento 24 horas. Uma leitura por segundo, sem IA e sem
 * abrir programa: processador e memória pelo Node, o resto pelo anel de sensores e pelo que o app já mediu.
 *
 *  - Na bateria, uma leitura a cada 5 s. Com o Cortex pausado, nenhuma.
 *  - Quando algo foge do costume (src/cortex/surpresas.cjs), liga a rajada: 2 min a 10 leituras por segundo, para ver
 *    de perto. No fim dela o Cortex recebe UMA surpresa, com tudo o que mudou nesse tempo.
 *  - O costume deste PC fica num arquivo pequeno (30 em 30 min e ao sair): só médias, nenhum nome de programa. Com um
 *    jogo na frente nada vai para o disco: a gravação espera ele fechar.
 *
 * criarPulso({ fs, os, arquivo, now, ligado, naBateria, ocioso, jogo, anel, lerTemp, lerApp, aoLer, aoSurpreender, registrar })
 *   -> { comecar, parar, minuto, copia, estado }
 */
'use strict';

const { criarPrincipal, criarRajada, TAMANHO } = require('../../src/cortex/aneis.cjs');
const { criarSurpresas } = require('../../src/cortex/surpresas.cjs');

const SEGUNDO = 1000;
const NA_BATERIA = 5; // uma leitura a cada tantos segundos
const DEVAGAR_MS = 30000; // entre as leituras que custam mais (jogo na frente, o próprio Nexo, temperatura no Linux)
const RAJADA_CADA_MS = 100;
const GRAVAR_CADA = 1800; // segundos
const PARADO_S = 300;
const MINUTO_VALE_MS = 3 * 60000;
const ATRASO_MS = 100; // o app acordou com mais atraso do que isso: o PC engasgou
const NUCLEO_CHEIO = 95;

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : Number.NaN);

/** Uso do processador entre duas leituras: a média e o núcleo mais ocupado. */
function criarMedidorCpu(os) {
  let antes = null;
  return (linha, onde) => {
    const agora = os.cpus().map(({ times }) => ({ parado: times.idle, total: times.user + times.nice + times.sys + times.idle + times.irq }));
    let soma = 0; let maior = 0; let n = 0;
    if (antes?.length === agora.length) {
      for (let i = 0; i < agora.length; i += 1) {
        const total = agora[i].total - antes[i].total;
        if (total <= 0) continue; // núcleo sem tempo novo entre duas leituras muito próximas
        const uso = Math.min(100, Math.max(0, (1 - (agora[i].parado - antes[i].parado) / total) * 100));
        soma += uso; n += 1;
        if (uso > maior) maior = uso;
      }
    }
    antes = agora;
    linha[onde.cpu] = n ? soma / n : Number.NaN;
    linha[onde.nucleo] = n ? maior : Number.NaN;
    linha[onde.mem] = (1 - os.freemem() / os.totalmem()) * 100;
  };
}

function criarPulso(d) {
  const now = d.now || Date.now;
  const principal = criarPrincipal();
  const rajada = criarRajada();
  const { linha, onde } = principal;
  const surpresas = criarSurpresas({ onde, salvo: carregar() });
  const medirCpu = criarMedidorCpu(d.os);
  const medirCpuRajada = criarMedidorCpu(d.os);
  let relogio = null;
  let relogioRajada = null;
  let volta = 0;
  let lendo = false;
  let devendo = false; // a gravação que o jogo adiou
  let seguida = false; // a leitura anterior foi a do tique anterior (sem pausa no meio)
  let emJogo = null; // null = não sei
  let minutoEm = 0;
  let devagarEm = -Infinity;
  let janela = null; // o processo da janela da frente, quando o anel de sensores diz
  let achadas = null; // o que surpreendeu desde que a rajada começou

  function carregar() {
    try { return JSON.parse(d.fs.readFileSync(d.arquivo, 'utf8')); } catch { return null; } // primeira vez, ou arquivo estragado: aprende de novo
  }
  /** Síncrono de propósito: também roda na saída do app, quando uma gravação assíncrona não terminaria. */
  function gravar() {
    try {
      d.fs.writeFileSync(`${d.arquivo}.tmp`, JSON.stringify(surpresas.estado()));
      d.fs.renameSync(`${d.arquivo}.tmp`, d.arquivo);
    } catch (error) { d.registrar?.(error); }
  }

  function contexto() {
    if (emJogo !== false) return emJogo ? 'jogo' : 'incerto';
    return linha[onde.ocioso] >= PARADO_S ? 'parado' : 'uso';
  }

  /** O que o app já mediu por outros motivos: só copia. */
  function juntar(r, app, t) {
    for (const [campo, de] of [['gpu', 'gpu'], ['gpu3d', 'gpu3d'], ['dpc', 'dpc'], ['intr', 'intr'], ['intrSeg', 'intrSeg'], ['vramDed', 'vramDedMB'], ['vramShr', 'vramShrMB'], ['telaCheia', 'fgTelaCheia']]) linha[onde[campo]] = num(r?.[de]);
    janela = r?.fgPid ?? null;
    if (r?.zonas) linha[onde.temp] = r.zonas.length ? num(Math.max(...r.zonas)) : Number.NaN;
    for (const campo of ['tempGpu', 'clockGpu', 'wattsGpu', 'fps', 'worstMs', 'dwmCpu', 'dwmGpu']) linha[onde[campo]] = num(app[campo]);
    if (t - minutoEm > MINUTO_VALE_MS) for (const campo of ['cpuTemp', 'clockRatio', 'disk', 'bateria']) linha[onde[campo]] = Number.NaN;
  }
  async function devagar(t) {
    devagarEm = t;
    // Parado e sem jogo da última vez: continua sem jogo, não precisa perguntar.
    if (emJogo !== false || linha[onde.ocioso] < PARADO_S) emJogo = await d.jogo(janela).catch(() => null);
    const nexo = d.lerApp('nexo');
    linha[onde.nexoCpu] = num(nexo.cpu);
    linha[onde.nexoMem] = num(nexo.memMB);
    if (d.lerTemp) linha[onde.temp] = num(await d.lerTemp().catch(() => null));
  }

  async function ler() {
    if (lendo) return;
    lendo = true;
    try {
      const t = now();
      linha[onde.t] = t;
      linha[onde.ocioso] = num(d.ocioso());
      medirCpu(linha, onde);
      juntar(await d.anel(), d.lerApp('medidas'), t);
      if (t - devagarEm >= DEVAGAR_MS || t < devagarEm) await devagar(t);
      linha[onde.jogo] = emJogo === null ? Number.NaN : Number(emJogo);
      principal.grava();
      d.aoLer?.(linha, onde, seguida);
      seguida = true;
      const s = surpresas.amostra(linha, contexto(), t);
      if (s) surpreendeu(s);
    } catch (error) { d.registrar?.(error); } finally { lendo = false; }
  }
  function tique() {
    volta += 1;
    if (volta % GRAVAR_CADA === 0) devendo = true;
    if (devendo && emJogo !== true) { devendo = false; gravar(); }
    if (!d.ligado()) { seguida = false; if (relogioRajada) pararRajada(); return; }
    if (volta % (d.naBateria() ? NA_BATERIA : 1) === 0) void ler();
  }

  // ---------- a rajada ----------

  function surpreendeu(s) {
    if (relogioRajada) { achadas.push(s); return; }
    achadas = [s];
    if (d.naBateria()) { contar(null); return; }
    rajada.limpar();
    const inicio = now();
    let esperada = inicio;
    let quantas = 0;
    medirCpuRajada(rajada.linha, rajada.onde); // só marca o ponto de partida
    relogioRajada = setInterval(() => {
      const t = now();
      esperada += RAJADA_CADA_MS;
      medirCpuRajada(rajada.linha, rajada.onde);
      for (const campo of ['gpu', 'gpu3d', 'dpc', 'intr', 'intrSeg', 'vramShr', 'nexoCpu']) rajada.linha[rajada.onde[campo]] = linha[onde[campo]];
      rajada.linha[rajada.onde.t] = t - inicio;
      rajada.linha[rajada.onde.atraso] = Math.max(0, t - esperada);
      esperada = Math.max(esperada, t); // um engasgo conta uma vez, não em todas as leituras seguintes
      rajada.grava();
      quantas += 1;
      if (quantas >= TAMANHO.rajada) { pararRajada(); contar(resumoDaRajada()); }
    }, RAJADA_CADA_MS);
    relogioRajada.unref?.();
  }
  function pararRajada() { clearInterval(relogioRajada); relogioRajada = null; }
  function resumoDaRajada() {
    const atrasos = rajada.coluna('atraso');
    const nucleo = rajada.coluna('nucleo');
    return {
      engasgos: atrasos.filter((v) => v >= ATRASO_MS).length, piorMs: Math.round(Math.max(0, ...atrasos)),
      nucleoCheio: nucleo.length ? Math.round((nucleo.filter((v) => v >= NUCLEO_CHEIO).length / nucleo.length) * 100) : null
    };
  }
  /** Junta tudo numa surpresa só: cada medida uma vez, a que mais surpreendeu primeiro. */
  function contar(resumo) {
    const porCampo = new Map();
    for (const m of achadas.flatMap((s) => s.medidas)) if (!(porCampo.get(m.campo)?.bits >= m.bits)) porCampo.set(m.campo, m);
    const medidas = [...porCampo.values()].sort((a, b) => b.bits - a.bits).slice(0, 6);
    const { at, contexto: quando } = achadas[0];
    achadas = null;
    d.aoSurpreender({ at, contexto: quando, bits: medidas[0].bits, medidas, ...(resumo ? { rajada: resumo } : {}) });
  }

  return {
    comecar() { if (!relogio) { relogio = setInterval(tique, SEGUNDO); relogio.unref?.(); } },
    parar() { if (!relogio) return; clearInterval(relogio); relogio = null; pararRajada(); gravar(); },
    /** O minuto que a tela mandou: o que só ela sabe (sensor do processador, frequência, disco, bateria). */
    minuto(m) {
      if (!m || typeof m !== 'object') return;
      minutoEm = now();
      for (const campo of ['cpuTemp', 'clockRatio', 'disk', 'bateria']) linha[onde[campo]] = num(m[campo]);
    },
    copia: (desde) => principal.copia({ desde }),
    estado: () => ({ bytes: principal.bytes + rajada.bytes, leituras: principal.tamanho(), rajada: relogioRajada !== null, contexto: contexto() })
  };
}

module.exports = { criarPulso };
