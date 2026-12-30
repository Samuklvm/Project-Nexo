/*
 * Chegada, instalação e limpeza: parte de electron/driver-download.cjs (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
const { t } = require('../../src/i18n.js');
const { lerDireto } = require('../perf/leitura-direta.cjs');

const MAX_JUNTOS = 4;

module.exports = function instalar(ctx) {
  const {
    anteriores, BUSY, DownloadError, INDEX, KEEP_INSTALLED, KEEP_PART, SAFE_NAME, Sig, Silent, announceQueue, crypto, dir,
    download, elevate, emit, fs, guarda, hashOf, items, max, measure, now, official, owner, path, queue, rm, send,
    setPhase, silentOf, snapshot, verify
  } = ctx;
  function progress(id, received, total, token = null) {
    const item = items.get(id);
    if (!owner(item, token)) return;
    item.received = Math.max(0, Number(received) || 0);
    item.total = Number(total) > 0 ? Number(total) : null;
    if (item.phase !== 'downloading') { item.samples = []; setPhase(item, 'downloading'); }
    measure(item);
    send(item, false);
  }
  /** O download da página da AMD parou para esperar (quem pausa é o Electron, em electron/drivers/janela-amd.cjs). */
  function esperando(id, motivo, token = null) {
    const item = items.get(id);
    if (owner(item, token)) setPhase(item, 'waiting', { espera: motivo, speed: null, eta: null });
  }
  function failed(id, code, token = null) {
    const item = items.get(id);
    if (!owner(item, token)) return;
    item.cancel = null;
    if (code === 'canceled') setPhase(item, 'canceled', { speed: null, eta: null });
    else setPhase(item, 'error', { error: ['offline', 'notfound', 'site'].includes(code) ? code : 'offline', speed: null, eta: null });
  }

  async function readIndex() { try { const raw = JSON.parse(await fs.readFile(INDEX(), 'utf8')); return raw && typeof raw === 'object' ? raw : {}; } catch { return {}; } }
  async function writeIndex(index) { await fs.mkdir(dir, { recursive: true }); await fs.writeFile(INDEX(), JSON.stringify(index)); }

  /** Guarda o driver de agora antes de trocar; sem conseguir guardar, instala do mesmo jeito. */
  async function runInstall(item, restorePoint, window) {
    // null: o tipo do instalador vai ser descoberto agora (pode abrir a janela dele).
    item.quiet = window || !item.plan.silent ? false : item.plan.silent === 'detect' ? null : true;
    setPhase(item, 'installing');
    const antes = await anteriores?.preparar(item.id).catch(() => null);
    const resultado = await instalarComCopia(item, restorePoint, window, antes);
    await anteriores?.terminar(antes, { id: item.id, ok: resultado.ok, voltou: resultado.voltou }).catch(() => {});
    return resultado;
  }
  async function instalarComCopia(item, restorePoint, window, antes) {
    let answer = null;
    try {
      answer = await elevate('driver-install', { file: item.file, dir, signers: [...item.plan.signers], kind: item.plan.kind, sha256: item.sha256, juntos: item.juntos ?? [], restorePoint, anterior: antes ? { dest: antes.dest, root: antes.root, infs: antes.infs, vigiar: antes.vigiar } : null, silent: window ? false : (item.plan.silent || false), description: t('system.drivers.nexoAntesInstalarDriver') });
    } catch (error) {
      setPhase(item, 'ready');
      return { ok: false, restart: false, declined: false, restore: null, note: String(error?.message || t('system.drivers.naoConseguiAbrirInstalador')).slice(0, 200) };
    }
    const result = answer?.result;
    if (answer?.declined) { setPhase(item, 'ready'); return { ok: false, restart: false, declined: true, restore: null, note: t('system.drivers.voceRecusouPermissaoAdministrador') }; }
    if (!result) { setPhase(item, 'ready'); return { ok: false, restart: false, declined: false, restore: null, note: t('system.drivers.instalacaoAindaPodeEstarAberta') }; }
    const restore = result.restore || null;
    // A cópia não bate com o que foi baixado, ou o instalador/driver de dentro do pacote não está assinado: apaga e
    // deixa o cartão pronto para baixar de novo.
    if (result.changed === true || result.inner === true) {
      await rm(item.file);
      item.file = null;
      const error = result.changed === true ? 'changed' : 'inner';
      setPhase(item, 'error', { error });
      return { ok: false, restart: false, declined: false, restore: null, note: error === 'changed' ? t('system.drivers.arquivoMudouDepoisDownloadEntao') : t('system.drivers.instaladorDentroPacoteNaoVeio') };
    }
    if (result.signature && result.signature.valid === false) {
      await rm(item.file);
      item.file = null;
      setPhase(item, 'error', { error: 'signature' });
      return { ok: false, restart: false, declined: false, restore: null, note: t('system.drivers.arquivoNaoEstavaMaisAssinado') };
    }
    if (restore && !restore.ok) { setPhase(item, 'ready'); return { ok: false, restart: false, declined: false, restore, note: t('system.drivers.pontoRestauracaoNaoFoiCriado', { note: String(restore.note || t('system.drivers.windowsNaoCriou')).slice(0, 160) }) }; }
    // Sem janela: o instalador ficou esperando algo na tela (encerrado) → dá para tentar com a janela.
    if (result.hung === true) { setPhase(item, 'ready'); return { ok: false, restart: false, declined: false, restore, hung: true, note: t('system.drivers.instaladorFicouParadoSemJanela') }; }
    // Placa de vídeo: a tela sumiu com o driver novo, e o script já tentou pôr o de antes de volta.
    if (result.apagou === true) {
      setPhase(item, 'ready');
      return { ok: false, restart: result.restart === true, declined: false, restore, voltou: result.voltou === true, note: t(result.voltou === true ? 'system.drivers.telaApagouVoltei' : 'system.drivers.telaApagouNaoVoltei') };
    }
    // O código de saída quer dizer coisas diferentes em cada instalador: vale a tabela do perfil.
    if (result.profile && Silent.isName(result.profile) && result.profile !== 'detect') {
      const o = Silent.outcome(result.profile, result.code, { trocou: result.trocou === true });
      if (o.nothing) result.nothing = true;
      else if (o.notApplicable) { setPhase(item, 'ready'); return { ok: false, restart: false, declined: false, restore, notApplicable: true, note: t('system.drivers.essePacoteNaoServeNeste') }; }
      else { result.ok = o.ok; if (o.restart) result.code = 3010; }
    }
    // pnputil 259: nenhuma peça precisou do driver (o Windows já usa um igual ou mais novo). Não é "Instalado".
    if (result.nothing === true) {
      setPhase(item, 'ready');
      if (result.profile) return { ok: false, restart: false, declined: false, restore, nothing: true, note: t('system.drivers.jaEstavaInstaladoInstaladorNao') };
      // Pacote só da Microsoft (Catálogo): achado pelo código da peça, mas o Windows não usou em nenhuma.
      const catalog = item.plan.signers.every((s) => /^Microsoft /.test(s));
      return { ok: false, restart: false, declined: false, restore, nothing: true, note: catalog ? t('system.drivers.esseDriverCatalogoMicrosoftNao') : t('system.drivers.windowsJaUsaDriverIgual') };
    }
    if (!result.ok) { setPhase(item, 'ready'); return { ok: false, restart: false, declined: false, restore, note: String(result.note || t('system.drivers.instaladorFechouSemTerminar')).slice(0, 200) }; }
    const index = await readIndex();
    for (const { file } of [item, ...(item.juntos ?? [])]) index[path.basename(file)] = now();
    await writeIndex(index).catch(() => {});
    setPhase(item, 'installed');
    return { ok: true, restart: result.code === 3010, declined: false, restore, note: result.windowed ? t('system.drivers.esseInstaladorNaoTemModo') : '', ...(result.windowed ? { windowed: true } : {}) };
  }

  function install(id, { restorePoint = true, window = false } = {}) {
    const item = items.get(id);
    if (!item || !item.file || (item.phase !== 'ready' && item.phase !== 'installed')) return Promise.reject(new Error(t('system.drivers.esteDriverAindaNaoFoi')));
    const pedido = Symbol('instalar'); // cancelar e pedir de novo é outro pedido: o velho não instala nada
    item.pedido = pedido;
    setPhase(item, 'install-queued', { espera: '' });
    const parou = () => item.pedido !== pedido;
    const job = ctx.installChain.then(async () => {
      if (!parou()) await guarda?.esperarJogo({ parou, aoEsperar: (espera) => setPhase(item, 'install-queued', { espera }) });
      if (parou()) return { ok: false, canceled: true, restart: false, declined: false, restore: null, note: '' };
      return runInstall(item, restorePoint === true, window === true);
    });
    ctx.installChain = job.catch(() => {});
    return job;
  }
  /** Depois de pronto: instala sozinho quando o pedido veio do "Baixar e instalar", e avisa a tela do resultado. */
  function autoInstall(item) {
    if (!item.auto) return;
    const opts = item.auto;
    item.auto = null;
    install(item.id, opts).then((result) => emit('drivers:auto-installed', { id: item.id, result }), (error) => emit('drivers:auto-installed', { id: item.id, result: { ok: false, note: String(error?.message || t('system.drivers.naoConseguiInstalar')).slice(0, 200) } }));
  }

  function pump() {
    let moved = false;
    while (ctx.active < max && queue.length) {
      const id = queue.shift();
      moved = true;
      void run(items.get(id)); // run trata os próprios erros (try/catch)
    }
    if (moved) announceQueue();
  }

  /** Baixa, e para no meio quando a internet vira medida ou um jogo abre; continua do mesmo ponto quando puder. */
  async function baixar(item) {
    for (;;) {
      await guarda?.esperar(item.id, { parou: () => item.canceled === true, aoEsperar: (espera) => setPhase(item, 'waiting', { espera, speed: null, eta: null }) });
      if (item.canceled) throw new DownloadError('canceled');
      setPhase(item, 'downloading', { error: null });
      try { return await download(item); } catch (error) { if (!(error instanceof DownloadError) || error.code !== 'espera') throw error; }
    }
  }

  async function baixarEConferir(item) {
    await baixar(item);
    setPhase(item, 'verifying');
    await verify(item);
  }
  /** Os complementos da mesma peça vêm antes do driver, um por um, com as mesmas conferências; se um falhar, o cartão falha. */
  async function baixarJuntos(item) {
    const { plan } = item;
    const prontos = [];
    try {
      for (const { url, fileName } of plan.juntos) {
        item.plan = { ...plan, url, fileName, hash: null };
        await baixarEConferir(item); // eslint-disable-line no-await-in-loop
        prontos.push({ file: item.file, sha256: item.sha256 });
      }
      item.juntos = prontos;
    } finally { Object.assign(item, { plan, file: null, sha256: null, received: 0, total: null }); }
  }

  async function run(item) {
    ctx.active += 1;
    try {
      if (item.plan.juntos?.length) await baixarJuntos(item);
      await baixarEConferir(item);
      setPhase(item, 'ready');
      autoInstall(item);
    } catch (error) {
      const code = error instanceof DownloadError ? error.code : 'offline';
      if (code === 'canceled') setPhase(item, 'canceled', { speed: null, eta: null });
      else setPhase(item, 'error', { error: code, speed: null, eta: null });
    } finally {
      item.cancel = null;
      guarda?.largar(item.id);
      ctx.active -= 1;
      pump();
    }
  }

  /** Só pacote da Microsoft leva complementos, e eles passam pelas mesmas regras do principal. */
  function juntosDe(plan, { domains, signers, kind }) {
    const lista = Array.isArray(plan.juntos) ? plan.juntos.slice(0, MAX_JUNTOS) : [];
    if (!lista.length) return [];
    if (kind !== 'cab' || !signers.every((s) => /^Microsoft /.test(s))) throw new Error(t('system.drivers.arquivoInvalido'));
    return lista.map(({ url, fileName }) => {
      if (!SAFE_NAME.test(String(fileName || '')) || !/\.cab$/i.test(fileName) || fileName === plan.fileName) throw new Error(t('system.drivers.arquivoInvalido'));
      if (!official(url, domains)) throw new Error(t('system.drivers.linkForaSiteOficial'));
      return Object.freeze({ url, fileName });
    });
  }

  function start(id, plan, { auto = null } = {}) {
    if (typeof id !== 'string' || !id || id.length > 200) throw new Error(t('system.drivers.cartaoInvalido'));
    if (!plan) throw new Error(t('system.drivers.esteDriverNaoTemDownload'));
    const domains = Array.isArray(plan.domains) ? plan.domains.map(String) : [];
    if (!SAFE_NAME.test(String(plan.fileName || ''))) throw new Error(t('system.drivers.arquivoInvalido'));
    if (!official(plan.url, domains)) throw new Error(t('system.drivers.linkForaSiteOficial'));
    const signers = Array.isArray(plan.signers) ? plan.signers : [plan.signer];
    if (!Sig.allowedSigner(signers)) throw new Error(t('system.drivers.assinanteNaoPermitido'));
    const ext = String(plan.fileName).split('.').pop().toLowerCase();
    const kind = plan.kind === undefined ? ext : plan.kind;
    if (kind !== ext) throw new Error(t('system.drivers.tipoArquivoNaoConfere'));
    const current = items.get(id);
    if (current && (BUSY.has(current.phase) || current.phase === 'ready')) return snapshot(current);
    for (const other of items.values()) {
      if (other.id !== id && other.plan.fileName === plan.fileName && ['queued', 'waiting', 'downloading', 'verifying'].includes(other.phase)) throw new Error(t('system.drivers.esseMesmoArquivoJaEsta'));
    }
    // Cópia: depois de começar, o motor não depende mais da leitura (nem de quem mandou o plano).
    const frozen = Object.freeze({ url: plan.url, domains: Object.freeze([...domains]), fileName: plan.fileName, signers: Object.freeze([...signers]), kind, hash: hashOf(plan), silent: silentOf(plan), juntos: Object.freeze(juntosDe(plan, { domains, signers, kind })) });
    const item = { id, plan: frozen, phase: 'queued', received: 0, total: null, speed: null, eta: null, error: null, signer: null, file: null, sha256: null, lastEmit: 0, cancel: null, samples: [], auto: auto ? { restorePoint: auto.restorePoint === true, window: auto.window === true } : null };
    items.set(id, item);
    queue.push(id);
    send(item);
    pump();
    return snapshot(item);
  }
  async function arrived(id, { file, url, profile, token = null } = {}) {
    const item = items.get(id);
    const name = path.basename(String(file || ''));
    const inside = Boolean(file) && path.resolve(path.dirname(String(file))) === path.resolve(dir);
    // Pedido cancelado ou de outra janela: o arquivo não vira instalação (e não fica largado na pasta).
    if (!owner(item, token)) { if (inside) await rm(file); throw new Error(t('system.drivers.esseDownloadNaoFoiPedido')); }
    if (!inside || !SAFE_NAME.test(name) || !name.toLowerCase().endsWith('.exe')) {
      if (inside) await rm(file);
      setPhase(item, 'error', { error: 'file', speed: null, eta: null });
      throw new Error(t('system.drivers.arquivoForaPastaDownloadsNao'));
    }
    const silent = profile === undefined ? item.plan.silent : (profile === null ? null : (Silent.isName(profile) ? profile : item.plan.silent));
    item.plan = Object.freeze({ ...item.plan, url: String(url || ''), fileName: name, silent });
    item.file = file;
    item.cancel = null;
    try {
      setPhase(item, 'verifying', { speed: null, eta: null });
      // Aos pedaços e direto do disco: o pacote pode ter mais de 1 GB, e não deve tirar da memória o jogo aberto.
      const own = crypto.createHash('sha256');
      await lerDireto(fs, file, (pedaco) => own.update(pedaco));
      item.sha256 = own.digest('hex');
      await verify(item);
      setPhase(item, 'ready');
      autoInstall(item);
    } catch (error) {
      setPhase(item, 'error', { error: error instanceof DownloadError ? error.code : 'file', speed: null, eta: null });
    }
    return snapshot(item);
  }

  /** Apaga instaladores já usados há mais de 14 dias e pedaços parados há mais de 7. */
  async function cleanup() {
    const t = now();
    const index = await readIndex();
    for (const [name, at] of Object.entries(index)) {
      if (!SAFE_NAME.test(name) || !Number.isFinite(at) || t - at > KEEP_INSTALLED) {
        if (SAFE_NAME.test(name)) await rm(path.join(dir, name));
        delete index[name];
      }
    }
    for (const name of await fs.readdir(dir).catch(() => [])) {
      if (!name.endsWith('.part')) continue;
      try { if (t - (await fs.stat(path.join(dir, name))).mtimeMs > KEEP_PART) await rm(path.join(dir, name)); } catch { /* já foi */ }
    }
    await writeIndex(index).catch(() => {});
  }
  Object.assign(ctx, { arrived, cleanup, esperando, failed, install, progress, start });
};
