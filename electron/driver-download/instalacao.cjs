/*
 * Chegada, instalação e limpeza: parte de electron/driver-download.cjs (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
module.exports = function instalar(ctx) {
  const {
    BUSY, DownloadError, INDEX, KEEP_INSTALLED, KEEP_PART, SAFE_NAME, Sig, Silent, announceQueue, crypto, dir,
    download, elevate, emit, fs, hashOf, items, max, measure, now, official, owner, path, queue, rm, send,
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
  function failed(id, code, token = null) {
    const item = items.get(id);
    if (!owner(item, token)) return;
    item.cancel = null;
    if (code === 'canceled') setPhase(item, 'canceled', { speed: null, eta: null });
    else setPhase(item, 'error', { error: ['offline', 'notfound', 'site'].includes(code) ? code : 'offline', speed: null, eta: null });
  }

  async function readIndex() { try { const raw = JSON.parse(await fs.readFile(INDEX(), 'utf8')); return raw && typeof raw === 'object' ? raw : {}; } catch { return {}; } }
  async function writeIndex(index) { await fs.mkdir(dir, { recursive: true }); await fs.writeFile(INDEX(), JSON.stringify(index)); }

  async function runInstall(item, restorePoint, window) {
    // null: o tipo do instalador vai ser descoberto agora (pode abrir a janela dele).
    item.quiet = window || !item.plan.silent ? false : item.plan.silent === 'detect' ? null : true;
    setPhase(item, 'installing');
    let answer = null;
    try {
      answer = await elevate('driver-install', { file: item.file, dir, signers: [...item.plan.signers], kind: item.plan.kind, sha256: item.sha256, restorePoint, silent: window ? false : (item.plan.silent || false), description: 'Nexo - antes de instalar um driver' });
    } catch (error) {
      setPhase(item, 'ready');
      return { ok: false, restart: false, declined: false, restore: null, note: String(error?.message || 'Não consegui abrir o instalador.').slice(0, 200) };
    }
    const result = answer?.result;
    if (answer?.declined) { setPhase(item, 'ready'); return { ok: false, restart: false, declined: true, restore: null, note: 'Você recusou a permissão de administrador.' }; }
    if (!result) { setPhase(item, 'ready'); return { ok: false, restart: false, declined: false, restore: null, note: 'A instalação ainda pode estar aberta. Termine na janela do fabricante e clique em Conferir de novo.' }; }
    const restore = result.restore || null;
    // A cópia não bate com o que foi baixado, ou o instalador/driver de dentro do pacote não está assinado: apaga e
    // deixa o cartão pronto para baixar de novo.
    if (result.changed === true || result.inner === true) {
      await rm(item.file);
      item.file = null;
      const error = result.changed === true ? 'changed' : 'inner';
      setPhase(item, 'error', { error });
      return { ok: false, restart: false, declined: false, restore: null, note: error === 'changed' ? 'O arquivo mudou depois do download, então apaguei. Baixe de novo.' : 'O instalador de dentro do pacote não veio assinado pelo fabricante, então apaguei por segurança.' };
    }
    if (result.signature && result.signature.valid === false) {
      await rm(item.file);
      item.file = null;
      setPhase(item, 'error', { error: 'signature' });
      return { ok: false, restart: false, declined: false, restore: null, note: 'O arquivo não estava mais assinado pelo fabricante, então apaguei por segurança.' };
    }
    if (restore && !restore.ok) { setPhase(item, 'ready'); return { ok: false, restart: false, declined: false, restore, note: `O ponto de restauração não foi criado: ${String(restore.note || 'o Windows não criou').slice(0, 160)}.` }; }
    // Sem janela: o instalador ficou esperando algo na tela (encerrado) → dá para tentar com a janela.
    if (result.hung === true) { setPhase(item, 'ready'); return { ok: false, restart: false, declined: false, restore, hung: true, note: 'O instalador ficou parado sem janela (queria perguntar algo), então encerrei. Use "Instalar com janela".' }; }
    // O código de saída quer dizer coisas diferentes em cada instalador: vale a tabela do perfil.
    if (result.profile && Silent.isName(result.profile) && result.profile !== 'detect') {
      const o = Silent.outcome(result.profile, result.code);
      if (o.nothing) result.nothing = true;
      else if (o.notApplicable) { setPhase(item, 'ready'); return { ok: false, restart: false, declined: false, restore, notApplicable: true, note: 'Esse pacote não serve neste PC (o instalador do fabricante recusou). Nada mudou.' }; }
      else { result.ok = o.ok; if (o.restart) result.code = 3010; }
    }
    // pnputil 259: nenhuma peça precisou do driver (o Windows já usa um igual ou mais novo). Não é "Instalado".
    if (result.nothing === true) {
      setPhase(item, 'ready');
      if (result.profile) return { ok: false, restart: false, declined: false, restore, nothing: true, note: 'Já estava instalado (o instalador não mudou nada). Nada mudou.' };
      // Pacote só da Microsoft (Catálogo): achado pelo código da peça, mas o Windows não usou em nenhuma.
      const catalog = item.plan.signers.every((s) => /^Microsoft /.test(s));
      return { ok: false, restart: false, declined: false, restore, nothing: true, note: catalog ? 'Esse driver do Catálogo da Microsoft não serve nesta peça (o Windows não usou em nenhuma). Nada mudou.' : 'O Windows já usa um driver igual ou mais novo para essas peças; nada mudou.' };
    }
    if (!result.ok) { setPhase(item, 'ready'); return { ok: false, restart: false, declined: false, restore, note: String(result.note || 'O instalador fechou sem terminar.').slice(0, 200) }; }
    const index = await readIndex();
    index[path.basename(item.file)] = now();
    await writeIndex(index).catch(() => {});
    setPhase(item, 'installed');
    return { ok: true, restart: result.code === 3010, declined: false, restore, note: result.windowed ? 'Esse instalador não tem modo sem janela conhecido, então ele abriu a janela do fabricante.' : '', ...(result.windowed ? { windowed: true } : {}) };
  }

  function install(id, { restorePoint = true, window = false } = {}) {
    const item = items.get(id);
    if (!item || !item.file || (item.phase !== 'ready' && item.phase !== 'installed')) return Promise.reject(new Error('Este driver ainda não foi baixado.'));
    setPhase(item, 'install-queued');
    const job = ctx.installChain.then(() => runInstall(item, restorePoint === true, window === true));
    ctx.installChain = job.catch(() => {});
    return job;
  }
  /** Depois de pronto: instala sozinho quando o pedido veio do "Baixar e instalar", e avisa a tela do resultado. */
  function autoInstall(item) {
    if (!item.auto) return;
    const opts = item.auto;
    item.auto = null;
    install(item.id, opts).then((result) => emit('drivers:auto-installed', { id: item.id, result }), (error) => emit('drivers:auto-installed', { id: item.id, result: { ok: false, note: String(error?.message || 'Não consegui instalar.').slice(0, 200) } }));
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

  async function run(item) {
    ctx.active += 1;
    try {
      setPhase(item, 'downloading', { error: null });
      await download(item);
      setPhase(item, 'verifying');
      await verify(item);
      setPhase(item, 'ready');
      autoInstall(item);
    } catch (error) {
      const code = error instanceof DownloadError ? error.code : 'offline';
      if (code === 'canceled') setPhase(item, 'canceled', { speed: null, eta: null });
      else setPhase(item, 'error', { error: code, speed: null, eta: null });
    } finally {
      item.cancel = null;
      ctx.active -= 1;
      pump();
    }
  }

  function start(id, plan, { auto = null } = {}) {
    if (typeof id !== 'string' || !id || id.length > 200) throw new Error('Cartão inválido.');
    if (!plan) throw new Error('Este driver não tem download direto.');
    const domains = Array.isArray(plan.domains) ? plan.domains.map(String) : [];
    if (!SAFE_NAME.test(String(plan.fileName || ''))) throw new Error('Arquivo inválido.');
    if (!official(plan.url, domains)) throw new Error('Link fora do site oficial.');
    const signers = Array.isArray(plan.signers) ? plan.signers : [plan.signer];
    if (!Sig.allowedSigner(signers)) throw new Error('Assinante não permitido.');
    const ext = String(plan.fileName).split('.').pop().toLowerCase();
    const kind = plan.kind === undefined ? ext : plan.kind;
    if (kind !== ext) throw new Error('O tipo do arquivo não confere.');
    const current = items.get(id);
    if (current && (BUSY.has(current.phase) || current.phase === 'ready')) return snapshot(current);
    for (const other of items.values()) {
      if (other.id !== id && other.plan.fileName === plan.fileName && (other.phase === 'queued' || other.phase === 'downloading' || other.phase === 'verifying')) throw new Error('Esse mesmo arquivo já está sendo baixado em outro cartão.');
    }
    // Cópia: depois de começar, o motor não depende mais da leitura (nem de quem mandou o plano).
    const frozen = Object.freeze({ url: plan.url, domains: Object.freeze([...domains]), fileName: plan.fileName, signers: Object.freeze([...signers]), kind, hash: hashOf(plan), silent: silentOf(plan) });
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
    if (!owner(item, token)) { if (inside) await rm(file); throw new Error('Esse download não foi pedido.'); }
    if (!inside || !SAFE_NAME.test(name) || !name.toLowerCase().endsWith('.exe')) {
      if (inside) await rm(file);
      setPhase(item, 'error', { error: 'file', speed: null, eta: null });
      throw new Error('Arquivo fora da pasta de downloads (não permitido).');
    }
    const silent = profile === undefined ? item.plan.silent : (profile === null ? null : (Silent.isName(profile) ? profile : item.plan.silent));
    item.plan = Object.freeze({ ...item.plan, url: String(url || ''), fileName: name, silent });
    item.file = file;
    item.cancel = null;
    try {
      setPhase(item, 'verifying', { speed: null, eta: null });
      // Aos pedaços: o pacote pode ter mais de 1 GB.
      const own = crypto.createHash('sha256');
      const handle = await fs.open(file, 'r');
      try {
        const buf = Buffer.alloc(1024 * 1024);
        for (;;) { const { bytesRead } = await handle.read(buf, 0, buf.length, null); if (!bytesRead) break; own.update(buf.subarray(0, bytesRead)); }
      } finally { await handle.close(); }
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
  Object.assign(ctx, { arrived, cleanup, failed, install, progress, start });
};
