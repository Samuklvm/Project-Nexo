/*
 * Processo principal · o ajuste que espera o próximo reinício (0.11.19, item 60; regras em
 * electron/system/deferred-reboot.cjs). Quem aplica (Raio-X e otimizador) anota aqui; um minuto depois de abrir, o Nexo
 * confere se o PC caiu com algum deles valendo. Caiu: o serviço de ajustes devolve o valor de antes sem perguntar nada;
 * sem o serviço, o cartão na tela do Cortex pede o clique da pessoa.
 */
const { app } = require('electron');
const { SCRIPT, createDeferredReboot, interpretar } = require('../system/deferred-reboot.cjs');
const { TWEAKS } = require('../system-scan.cjs');
const { t } = require('../../src/i18n.js');

const CONFERIR_MS = 60000;
const DE_NOVO_MS = 5 * 60000;
const CHAVE = 'ajustes.adiados';
const ESPERA = 'reiniciar';
const VERBOS = ['registry-set', 'optimizer-set'];
const TWEAK = new Map(TWEAKS.map((tweak) => [tweak.id, tweak]));

module.exports = function instalar(nx) {
  const { abrirEstado, broker, crumb, labState, optState, optimizerSystem, registerIpcHandler, runPowerShellCode, semJanela, sendToWindow, systemScan } = nx;
  const win = process.platform === 'win32';

  const doRaioX = ({ id, antes, depois }) => ({ chave: `scan:${id}`, tipo: 'scan', id, antes, depois });
  const doPlano = (run) => (r) => ({ ...(r.kind === 'scan' ? doRaioX({ id: r.target.id, antes: r.before, depois: r.after }) : { chave: `${run}:${r.id}`, tipo: r.kind, titulo: r.title, antes: r.before, depois: r.after }), run, registro: r.id });

  async function lerEventos(desde) {
    const lido = await runPowerShellCode(SCRIPT(desde), 30000).catch(() => null);
    if (lido?.code !== 0) return null;
    try { return interpretar(JSON.parse(String(lido.stdout).trim() || '[]')); } catch { return null; }
  }

  /** O serviço está pronto para tudo o que precisa de administrador? (a prioridade de rede do jogo ele não faz) */
  async function podeSozinho(itens) {
    if (itens.some((item) => item.tipo === 'qos')) return false;
    const comAdmin = itens.some((item) => item.tipo !== 'scan' || TWEAK.get(item.id)?.entries.some((entry) => entry.hive === 'HKLM'));
    if (!comAdmin) return true;
    const status = broker ? await broker.status() : { ligado: false };
    return status.ligado && VERBOS.every((verbo) => status.verbos.includes(verbo));
  }

  /** Só os que ainda estão com o valor que o Nexo pôs: o que a pessoa trocou depois é dela. */
  async function vigentes(itens) {
    if (!itens.some((item) => item.tipo === 'scan')) return itens;
    const valores = new Map((await systemScan.scan()).items.map((item) => [item.id, JSON.stringify(item.values)]));
    return itens.filter((item) => item.tipo !== 'scan' || valores.get(item.id) === JSON.stringify(item.depois));
  }
  async function devolverRaioX(itens) {
    const mexer = await vigentes(itens);
    if (!mexer.length) return itens.map((item) => item.chave);
    const feito = await systemScan.apply(mexer.map((item) => ({ id: item.id, values: item.antes, revert: true })))
      .catch((erro) => { crumb('ajuste-adiado', 'recusado', String(erro.message).slice(0, 80)); return { failed: mexer.map((item) => item.id) }; });
    return itens.filter((item) => !feito.failed.includes(item.id)).map((item) => item.chave);
  }
  async function devolverPlano(run, itens) {
    const antes = await optimizerSystem.loadStore();
    if (!antes.runs.some((r) => r.id === run)) return []; // sem o registro da otimização não há valor de antes
    await optimizerSystem.revertRun(run, itens.map((item) => item.registro)).catch((erro) => crumb('ajuste-adiado', 'recusado', String(erro.message).slice(0, 80)));
    const registros = (await optimizerSystem.loadStore()).runs.find((r) => r.id === run)?.records || [];
    const voltou = new Set(registros.filter((r) => r.undone).map((r) => r.id));
    return itens.filter((item) => voltou.has(item.registro)).map((item) => item.chave);
  }
  async function devolver(itens, { sozinho }) {
    const fazer = async () => {
      const voltaram = await devolverRaioX(itens.filter((item) => !item.run));
      for (const run of new Set(itens.map((item) => item.run).filter(Boolean))) voltaram.push(...await devolverPlano(run, itens.filter((item) => item.run === run)));
      return voltaram;
    };
    optState.running = true; // ninguém otimiza nem mede enquanto os valores voltam
    try { return await (sozinho ? semJanela(fazer) : fazer()); } finally { optState.running = false; }
  }

  const adiados = createDeferredReboot({
    ler: () => abrirEstado().load(CHAVE)?.value, gravar: (estado) => abrirEstado().save(CHAVE, estado), lerEventos, vigentes, devolver, podeSozinho
  });
  /** O que a tela mostra: nomes no idioma da pessoa, sem os valores internos. */
  const publico = (aviso) => aviso && {
    id: aviso.id, at: aviso.at, como: aviso.como, estado: aviso.estado,
    itens: aviso.itens.map((item) => ({ nome: item.tipo === 'scan' ? TWEAK.get(item.id)?.label || item.id : item.titulo, voltou: aviso.devolvidos.includes(item.chave), scan: item.run ? null : item.id, run: item.run || null, registro: item.registro || null }))
  };

  async function conferir() {
    if (!win || app.isQuitting) return;
    if (labState.running || optState.running) { setTimeout(conferir, DE_NOVO_MS).unref?.(); return; }
    const aviso = await adiados.conferir();
    if (!aviso) return;
    crumb('ajuste-adiado', `queda:${aviso.como}`, `${aviso.estado} ${aviso.devolvidos.length}/${aviso.itens.length}`);
    contar(aviso);
  }
  function contar(aviso) {
    nx.notifyOnce(`ajuste-adiado-${aviso.id}`, t(aviso.como === 'sem-confirmar' ? 'system.adiado.avisoTituloPlaca' : 'system.adiado.avisoTitulo'), t(aviso.estado === 'devolvido' ? 'system.adiado.avisoDevolvido' : 'system.adiado.avisoPedir'));
    sendToWindow('adiados:aviso', publico(aviso));
  }

  registerIpcHandler('adiados:ver', async () => ({ aviso: publico(win ? adiados.pedindo() : null) }));
  registerIpcHandler('adiados:resolver', async (_event, options) => {
    if (labState.running || optState.running) throw new Error(t('system.otimizador.otimizacaoEstaRodandoEspereEla'));
    const acao = ['devolver', 'manter', 'visto'].find((nome) => nome === options?.acao);
    if (!acao) throw new Error(t('system.adiado.acaoDesconhecida'));
    return { aviso: publico(await adiados.resolver(String(options.id || '').slice(0, 40), acao)) };
  });

  if (win) app.whenReady().then(() => { setTimeout(conferir, CONFERIR_MS).unref?.(); }).catch(() => {});

  nx.adiados = {
    conferir, podeSozinho,
    /** Raio-X: `antes` é a leitura de antes de mudar. Um pedido de volta (revert) só tira da espera. */
    raioX: (changes, antes, falharam) => {
      const feitos = changes.filter((c) => !falharam.includes(c.id));
      adiados.esquecer((item) => item.tipo === 'scan' && feitos.some((c) => c.revert && c.id === item.id));
      const novos = feitos.filter((c) => !c.revert && TWEAK.get(c.id)?.reboot === ESPERA && antes.has(c.id));
      if (novos.length) adiados.anotar(novos.map((c) => doRaioX({ id: c.id, antes: antes.get(c.id), depois: c.values })));
    },
    plano: (run, records) => {
      const novos = records.filter((r) => r.ok && !r.undone && r.reboot === ESPERA);
      if (novos.length) adiados.anotar(novos.map(doPlano(run)));
    },
    /** O serviço devolveu estes registros por conta dele, porque ninguém confirmou que o PC abriu bem. */
    voltouSozinho: (run, records) => contar(adiados.avisar({ como: 'sem-confirmar', itens: records.map(doPlano(run)) })),
    desfeito: (run, ids) => adiados.esquecer((item) => item.run === run && (!ids || ids.includes(item.registro)))
  };
};
