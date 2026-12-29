/*
 * Processo principal · o guardião contra o Windows Update (0.11.19, item 61; regras em electron/system/drift-guardian.cjs).
 * O que está valendo vem de dois lugares: o Diário (a tela manda a lista) e as otimizações guardadas aqui. O coletor do
 * Nexo assina os avisos do Windows Update: a conferência sai no começo e no fim de cada atualização, ao abrir o Nexo e de
 * 6 em 6 horas. O que voltou sem a pessoa pedir fica escrito no Diário; o que tem dúvida vira um cartão no Cortex.
 */
const { app } = require('electron');
const Guardiao = require('../system/drift-guardian.cjs');
const { TWEAKS } = require('../system-scan.cjs');
const { t } = require('../../src/i18n.js');

const CHAVE = 'ajustes.guardiao';
const CHAVE_DIARIO = 'ajustes.guardiao.diario'; // o que a tela mandou e o que ainda falta ela anotar
const AO_ABRIR_MS = 90000;       // depois da conferência de quedas (ajuste-adiado.cjs), que pode devolver valores
const DEPOIS_DO_AVISO_MS = { comecou: 1000, baixou: 1000, instalou: 15000 };
const DEPOIS_DE_ADOTAR_MS = 45000;
const OCUPADO_MS = 2 * 60000;
const RONDA_MS = 6 * 3600000;
const REABRIR_MS = 10 * 60000;
const MAX_DIARIO = 200;
const TWEAK = new Map(TWEAKS.map((tweak) => [tweak.id, tweak]));

/** Só ajustes do catálogo, com valores simples: a lista vem da tela. */
function limparDiario(lista) {
  const simples = (v) => Array.isArray(v) && v.length <= 8 && v.every((x) => x === null || Number.isFinite(x) || (typeof x === 'string' && x.length <= 200));
  return (Array.isArray(lista) ? lista : []).slice(0, MAX_DIARIO)
    .filter((a) => TWEAK.has(a?.id) && simples(a.antes) && simples(a.depois) && Number.isFinite(a.at))
    .map(({ id, antes, depois, at, run }) => ({ id, antes, depois, at, ...(typeof run === 'string' ? { run } : {}) }));
}
/** Um por ajuste: o mais novo manda. */
function maisNovos(lista) {
  const por = new Map();
  for (const a of lista) if (!(por.get(a.id)?.at >= a.at)) por.set(a.id, a);
  return [...por.values()];
}
/** O padrão do Windows: a entrada ausente ou a opção marcada como padrão no catálogo. */
function deFabrica(id, valores) {
  if (valores.every((v) => v === null)) return true;
  return TWEAK.get(id).options.some((o) => o.kind === 'padrao' && JSON.stringify(o.values) === JSON.stringify(valores));
}

module.exports = function instalar(nx) {
  const { abrirEstado, crumb, labState, optState, optimizerSystem, registerIpcHandler, runPowerShellCode, semJanela, sendToWindow, systemScan } = nx;
  const win = process.platform === 'win32';
  const doDiario = () => ({ valendo: [], anotar: [], ...abrirEstado().load(CHAVE_DIARIO)?.value });
  let relogio = null;
  let marcada = 0;       // a hora em que a próxima conferência vai sair
  let conferindo = false;
  let ouvindo = null;

  async function adotados() {
    const { runs } = await optimizerSystem.loadStore();
    const doPlano = runs.flatMap((run) => run.records.filter((r) => r.kind === 'scan' && r.ok && !r.undone)
      .map((r) => ({ id: r.target.id, antes: r.before, depois: r.after, at: run.at, run: run.id })));
    return maisNovos([...limparDiario(doDiario().valendo), ...limparDiario(doPlano)]);
  }
  async function lerAjustes() {
    const lido = await systemScan.scan();
    return lido.supported && lido.inteira ? { build: lido.build, itens: new Map(lido.items.map((item) => [item.id, item])) } : null;
  }
  async function lerEventos(desde) {
    const lido = await runPowerShellCode(Guardiao.SCRIPT(desde), 30000).catch(() => null);
    if (lido?.code !== 0) return null;
    try { return Guardiao.interpretar(JSON.parse(String(lido.stdout).trim() || '[]')); } catch { return null; }
  }
  /** Ajustes com problema conhecido nesta versão do Windows (lista pública da CDN): não voltam sozinhos nem são oferecidos. */
  async function retidos(build) {
    const doc = await nx.cdn.ler('avisos-windows.json').catch(() => null);
    const daqui = (doc?.avisos || []).filter((a) => build && (build === a.build || build.startsWith(`${a.build}.`)));
    return new Set(daqui.flatMap((a) => (a.ajustes.includes('*') ? TWEAKS.map((tweak) => tweak.id) : a.ajustes)));
  }
  async function repor(ajustes, { sozinho }) {
    const mudancas = ajustes.map((a) => ({ id: a.id, values: a.depois }));
    const antes = systemScan.lidos();
    optState.running = true; // ninguém mede nem otimiza enquanto os valores voltam
    try {
      const fazer = () => systemScan.apply(mudancas);
      const feito = await (sozinho ? semJanela(fazer) : fazer());
      nx.adiados.raioX(mudancas, antes, feito.failed); // Windows novo: se o PC cair com o ajuste, ele volta
      return ajustes.filter((a) => !feito.failed.includes(a.id)).map((a) => a.id);
    } catch (erro) {
      crumb('guardiao', 'recusado', String(erro.message).slice(0, 80));
      return [];
    } finally { optState.running = false; }
  }

  const guardiao = Guardiao.createDriftGuardian({
    ler: () => abrirEstado().load(CHAVE)?.value, gravar: (estado) => abrirEstado().save(CHAVE, estado),
    adotados, lerAjustes, lerEventos, retidos, repor, deFabrica,
    podeSozinho: (ajustes) => nx.adiados.podeSozinho(ajustes.map(({ id }) => ({ tipo: 'scan', id })))
  });
  const publico = (aviso) => aviso && { id: aviso.id, at: aviso.at, kbs: aviso.kbs, itens: aviso.itens.map((a) => ({ id: a.id, nome: TWEAK.get(a.id)?.label || a.id })) };

  function contar(repostos, kbs = []) {
    if (!repostos.length) return;
    const ids = repostos.map((a) => a.id);
    crumb('guardiao', 'drift-reconciled', ids.join(',').slice(0, 80));
    nx.cortex.observeEvent?.({ kind: 'drift-reconciled', at: Date.now(), data: { ids, kbs } });
    // A tela pode estar fechada agora: o que ainda não entrou no Diário espera por ela.
    const e = doDiario();
    abrirEstado().save(CHAVE_DIARIO, { ...e, anotar: [...e.anotar, { at: Date.now(), kbs, itens: repostos.map(({ id, run }) => ({ id, run })) }].slice(-20) });
    sendToWindow('guardiao:mudou', {});
  }
  const ocupado = async () => labState.running || optState.running || nx.emJogo?.() === true || nx.deepAnalysis.isRunning() || await nx.rebootTest.active();

  /** Marca a próxima conferência; um pedido mais tarde não atrasa o que já estava marcado. */
  function marcar(ms) {
    const quando = Date.now() + ms;
    if (relogio && marcada <= quando) return;
    clearTimeout(relogio);
    marcada = quando;
    relogio = setTimeout(() => { relogio = null; conferir().catch((erro) => crumb('guardiao', 'falhou', String(erro.message).slice(0, 80))); }, ms);
    relogio.unref?.();
  }
  async function conferir() {
    if (!win || app.isQuitting) return;
    if (conferindo || await ocupado()) { marcar(OCUPADO_MS); return; }
    conferindo = true;
    try {
      ouvir((await adotados()).length > 0);
      const feito = await guardiao.conferir();
      if (!feito) return;
      contar(feito.repostos, feito.kbs);
      if (!feito.aviso) return;
      nx.notifyOnce(`guardiao-${feito.aviso.id}`, t('system.guardiao.avisoTitulo'), t('system.guardiao.avisoTexto'));
      sendToWindow('guardiao:mudou', {});
    } finally {
      conferindo = false;
      marcar(RONDA_MS);
    }
  }
  /** O coletor só fica aberto por causa disto enquanto há ajuste para guardar. */
  function ouvir(ligar) {
    if (!ligar) { ouvindo?.fechar(); ouvindo = null; return; }
    if (ouvindo || !nx.winEvents?.disponivel()) return;
    ouvindo = nx.winEvents.abrir({
      atual: true,
      aoLer: (linha) => { const e = Guardiao.evento(linha); if (e) marcar(DEPOIS_DO_AVISO_MS[e.tipo]); },
      aoSair: () => { ouvindo = null; setTimeout(() => ouvir(true), REABRIR_MS).unref?.(); }
    });
  }

  registerIpcHandler('guardiao:ver', async () => ({ aviso: publico(win ? guardiao.pedindo() : null), anotar: win ? doDiario().anotar : [] }));
  registerIpcHandler('guardiao:diario', async (_event, dado) => {
    if (!win) return { ok: false };
    const e = doDiario();
    const valendo = limparDiario(dado?.valendo);
    const anotar = e.anotar.filter((x) => x.at > (Number(dado?.anotadoAte) || 0));
    const mudou = JSON.stringify(valendo) !== JSON.stringify(e.valendo);
    if (mudou || anotar.length !== e.anotar.length) abrirEstado().save(CHAVE_DIARIO, { valendo, anotar });
    if (mudou) marcar(DEPOIS_DE_ADOTAR_MS);
    return { ok: true };
  });
  registerIpcHandler('guardiao:resolver', async (_event, options) => {
    if (labState.running || optState.running) throw new Error(t('system.otimizador.otimizacaoEstaRodandoEspereEla'));
    const acao = ['repor', 'deixar'].find((nome) => nome === options?.acao);
    if (!acao) throw new Error(t('system.adiado.acaoDesconhecida'));
    const { aviso, repostos } = await guardiao.resolver(String(options.id || '').slice(0, 40), acao);
    contar(repostos);
    return { aviso: publico(aviso) };
  });

  if (win) app.whenReady().then(() => { marcar(AO_ABRIR_MS); }).catch(() => {});
  nx.guardiao = { conferir };
};
Object.assign(module.exports, { deFabrica, limparDiario, maisNovos });
