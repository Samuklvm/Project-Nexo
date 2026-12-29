/*
 * Processo principal · o início do Windows (0.11.19, item 62; regras em electron/perf/boot-optimizer.cjs e o teste em
 * electron/perf/inicio-ab.cjs). Uma leitura uns minutos depois de abrir e de 6 em 6 horas guarda os totais de uso do dia
 * e mede o login de agora. Nada sai do início sem o clique da pessoa; o que saiu volta pelo Diário.
 */
const { app } = require('electron');
const os = require('os');
const Inicio = require('../perf/boot-optimizer.cjs');
const { createInicioLinux } = require('../linux/inicio.cjs');
const { SEM_ESPERA, cabeNoPc, createInicioAb } = require('../perf/inicio-ab.cjs');
const { classifyStartup } = require('../../src/optimizer.js');
const { t } = require('../../src/i18n.js');

const CHAVE = 'inicio.uso';
const CHAVE_TESTE = 'inicio.teste';
const AJUSTE = 'startupidle';
const AO_ABRIR_MS = 4 * 60000;     // os programas do início já abriram, e o Windows já mediu
const RONDA_MS = 6 * 3600000;
const OCUPADO_MS = 5 * 60000;
const VALE_MS = 60000;
const EVENTOS_DIAS = 30;
const MEDIU_ATE_MS = 15 * 60000;
const MAX_TIRAR = 40;
/** Só o que serve quando a pessoa abre: nuvem, luzes, driver e afins trabalham sem janela, e o uso deles não aparece. */
const COM_JANELA = new Set(['launcher', 'musica', 'comunicacao', 'navegador', 'utilitario', 'ferramentas']);

module.exports = function instalar(nx) {
  const { IS_LINUX, abrirEstado, crumb, labState, leituras, optState, optimizerSystem, registerIpcHandler, runCode, runPowerShellCode, sendToWindow, systemScan } = nx;
  const win = process.platform === 'win32';
  let relogio = null;
  let lida = { em: 0, valor: null };
  let lendo = null;

  const teste = createInicioAb({
    ler: () => abrirEstado().load(CHAVE_TESTE)?.value, gravar: (estado) => abrirEstado().save(CHAVE_TESTE, estado),
    aplicar: async (valor) => {
      const { failed } = await systemScan.apply([{ id: AJUSTE, values: [valor], ...(valor === null ? { revert: true } : {}) }]);
      if (failed.length) throw new Error(t('system.inicio.naoGravou'));
    }
  });

  async function ler() {
    const desde = Date.now() - EVENTOS_DIAS * 86400000;
    const [cru, itens] = await Promise.all([runPowerShellCode(Inicio.SCRIPT(desde), 45000), optimizerSystem.readStartup()]);
    if (cru.code !== 0) throw new Error(t('system.inicio.naoLeu'));
    const leitura = Inicio.interpretar(JSON.parse(cru.stdout));
    leitura.eventos ??= Inicio.lerEventos(await leituras.inicioDoWindows());
    return { leitura, itens: itens.filter((item) => item.enabled) };
  }
  /** Os programas do início que abriram no login de agora: { exe: quanto demorou }. */
  function medida({ leitura, itens }) {
    if (!leitura.sessao) return null;
    const { inicio, processos } = leitura.sessao;
    const apps = {};
    for (const item of itens) {
      const abriu = processos.filter((p) => Inicio.eDoItem(p.arquivo, item)).map((p) => p.t - inicio).filter((ms) => ms >= 0);
      if (abriu.length) apps[Inicio.chaveDe(item)] = Math.min(...abriu);
    }
    // O início que o Windows mediu para este login: ele escreve o evento quando o PC sossega, minutos depois.
    const partida = Inicio.inicios(leitura.eventos).find((e) => e.at >= inicio && e.at - inicio < MEDIU_ATE_MS);
    return { inicio, valor: leitura.serialize, apps, depoisMs: partida?.depoisMs || 0 };
  }
  /** Uma leitura por vez: a mesma sessão não pode entrar duas vezes no teste. */
  function conferir() {
    if (Date.now() - lida.em < VALE_MS) return Promise.resolve(lida.valor);
    lendo ??= reler().finally(() => { lendo = null; });
    return lendo;
  }
  async function reler() {
    const valor = await ler();
    lida = { em: Date.now(), valor };
    abrirEstado().save(CHAVE, Inicio.anotar(abrirEstado().load(CHAVE)?.value, { ...valor, agora: Date.now() }));
    if (teste.testando()) {
      const agora = medida(valor);
      if (agora) await teste.sessao(agora);
      if (!teste.testando()) { crumb('inicio', 'teste', teste.publico().veredito); sendToWindow('inicio:mudou', {}); }
    }
    return valor;
  }

  /** Item por item: o que é, há quantos dias está parado e quanto segurou o início. Os que valem tirar vêm primeiro. */
  function analisar({ leitura, itens }) {
    const agora = Date.now();
    const parados = Inicio.parados(abrirEstado().load(CHAVE)?.value, { itens, leitura, agora });
    const atrasos = Inicio.atrasos(leitura.eventos);
    return itens.map((item) => {
      const { kind, verdict, label } = classifyStartup(item);
      const parado = parados.get(Inicio.chaveDe(item));
      const vale = Boolean(parado) && verdict !== 'manter' && (COM_JANELA.has(kind) || (kind === 'desconhecido' && parado.conhecido));
      return { id: Inicio.chaveDe(item), item, nome: item.description || item.name, tipo: label, dias: vale ? parado.dias : null, atrasoMs: atrasos.get(item.exe.toLowerCase()) ?? null };
    }).sort((a, b) => (b.dias !== null) - (a.dias !== null) || (b.atrasoMs || 0) - (a.atrasoMs || 0) || a.nome.localeCompare(b.nome));
  }
  const maquina = (disco) => ({ build: Number(os.release().split('.')[2]), disco, nucleos: os.cpus().length, memoria: os.totalmem() });
  /** A última vez que algo saiu do início (e não voltou): os inícios medidos depois ficaram mais rápidos? */
  async function resultado({ leitura }) {
    const saidas = (await optimizerSystem.loadStore()).runs.map(({ id, at, records }) => ({ id, at, records: records.filter((r) => r.kind === 'startup' && r.ok && !r.undone) })).filter((s) => s.records.length);
    const ultima = saidas.sort((a, b) => b.at - a.at)[0];
    const mediu = ultima && Inicio.valeu(leitura.eventos, ultima.at);
    return mediu ? { ...mediu, id: ultima.id, at: ultima.at, nomes: ultima.records.map((r) => String(r.nome || r.target?.name || '').split('\\').at(-1).slice(0, 60)) } : null;
  }
  async function publico(valor) {
    const [ultimo, ...antes] = Inicio.inicios(valor.leitura.eventos);
    const ligado = valor.leitura.serialize === SEM_ESPERA && !teste.testando();
    return {
      suportado: true, conta: valor.leitura.conta, dias: Inicio.observados(abrirEstado().load(CHAVE)?.value, Date.now()), diasPrecisa: Inicio.DIAS_PARADO,
      itens: analisar(valor).map(({ item, ...resto }) => ({ ...resto, admin: item.elevated })),
      ultimoMs: ultimo?.total || null, costumeMs: antes.length >= 3 ? Inicio.mediana(antes.map((e) => e.total)) : null,
      outros: Inicio.outrosAtrasos(valor.leitura.eventos).map(({ id, nome, amigavel, ms }) => ({ tipo: id === 102 ? 'driver' : 'servico', nome: amigavel || nome, ms })),
      valeu: await resultado(valor),
      teste: { ajuste: AJUSTE, ligado, naoCabe: ligado ? null : cabeNoPc(maquina(valor.leitura.disco)), ...teste.publico() }
    };
  }
  const livre = () => {
    if (labState.running) throw new Error(t('system.otimizador.laboratorioEstaMedindoAgoraEspere'));
    if (optState.running) throw new Error(t('system.otimizador.otimizacaoEstaRodandoEspereEla'));
  };

  const noLinux = IS_LINUX ? createInicioLinux({ run: runCode }) : null;
  registerIpcHandler('inicio:ver', async () => (win ? publico(await conferir()) : { suportado: false, linux: await noLinux?.ver() ?? null }));
  registerIpcHandler('inicio:tirar', async (_event, options) => {
    livre();
    const quer = new Set((Array.isArray(options?.ids) ? options.ids : []).slice(0, MAX_TIRAR).map(String));
    const { itens } = await conferir();
    const mudancas = itens.filter((item) => quer.has(Inicio.chaveDe(item)) && classifyStartup(item).verdict !== 'manter')
      .map((item) => ({ kind: 'startup', stepId: Inicio.chaveDe(item), source: item.source, name: item.name }));
    if (!mudancas.length) throw new Error(t('system.otimizador.naoEstaMaisInicio'));
    optState.running = true;
    try {
      const em = Date.now();
      const { records, declined } = await optimizerSystem.execute(mudancas);
      const feitos = records.filter((r) => r.ok).map((r) => {
        const nome = itens.find((item) => Inicio.chaveDe(item) === r.stepId).description || r.target.name;
        return { ...r, nome, title: t('cortex.plano.tirarInicio', { name: nome }) };
      });
      const id = `ini-${em.toString(36)}`;
      if (feitos.length) await optimizerSystem.saveRun({ id, at: em, game: null, records: feitos }).catch(() => {});
      crumb('inicio', 'tirou', `${feitos.length}/${mudancas.length}`);
      lida.em = 0;
      return { id, titulos: feitos.map((r) => r.title), falhou: mudancas.length - feitos.length, recusou: declined === true };
    } finally { optState.running = false; }
  });
  registerIpcHandler('inicio:testar', async (_event, options) => {
    livre();
    const valor = await conferir();
    if (options?.acao === 'parar') await teste.parar();
    else if (options?.acao === 'comecar') {
      if (valor.leitura.serialize !== null || cabeNoPc(maquina(valor.leitura.disco))) throw new Error(t('system.inicio.naoCabe'));
      await teste.comecar(null);
    } else throw new Error(t('system.adiado.acaoDesconhecida'));
    lida.em = 0;
    return { teste: teste.publico() };
  });

  /** A leitura de fundo: quieta, e nunca durante um jogo ou uma medição. */
  async function ronda() {
    let espera = RONDA_MS;
    if (labState.running || optState.running || nx.emJogo?.() === true) espera = OCUPADO_MS;
    else await conferir().catch((erro) => crumb('inicio', 'falhou', String(erro.message).slice(0, 80)));
    if (!app.isQuitting) marcar(espera);
  }
  function marcar(ms) { clearTimeout(relogio); relogio = setTimeout(ronda, ms); relogio.unref?.(); }
  if (win) app.whenReady().then(() => { marcar(AO_ABRIR_MS); }).catch(() => {});

  /** O plano do otimizador também sabe o que está parado: { "origem:nome": dias }. */
  nx.inicioRapido = { parados: async () => new Map(analisar(await conferir()).filter((i) => i.dias !== null).map((i) => [i.id, i.dias])), parar: teste.parar };
};
