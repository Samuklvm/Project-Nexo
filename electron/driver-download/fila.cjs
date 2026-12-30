/*
 * Fila e progresso do download: parte de electron/driver-download.cjs (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
const { t } = require('../../src/i18n.js');
const { lerDireto } = require('../perf/leitura-direta.cjs');

module.exports = function instalar(ctx) {
  const {
    ARCHIVES, BUSY, DownloadError, EMIT_EVERY, MAX_BYTES, MAX_REDIRECTS, Sig, crypto, dir, emit, fs, guarda, idleMs, now,
    official, path, portao, request, runPowerShell
  } = ctx;
  const AINDA = new Set(['site', 'waiting', 'downloading']); // o download da página da AMD que não acabou
  const items = new Map();
  const queue = [];
  ctx.active = 0;
  ctx.installChain = Promise.resolve();
  const INDEX = () => path.join(dir, 'installed.json');

  const snapshot = (item) => {
    const out = { id: item.id, phase: item.phase, received: item.received, total: item.total, speed: item.speed, eta: item.eta };
    if (item.phase === 'queued') out.position = queue.indexOf(item.id) + 1;
    if (item.espera && (item.phase === 'waiting' || item.phase === 'install-queued')) out.espera = item.espera;
    if (item.error) out.error = item.error;
    if (item.signer) out.signer = item.signer;
    if (item.phase === 'installing') out.quiet = item.quiet === undefined ? false : item.quiet;
    if (item.file && (item.phase === 'ready' || item.phase === 'installed' || item.phase === 'install-queued' || item.phase === 'installing')) out.file = item.file;
    return out;
  };
  const send = (item, force = true) => {
    const t = now();
    if (!force && t - item.lastEmit < EMIT_EVERY) return;
    item.lastEmit = t;
    emit('drivers:download', snapshot(item));
  };
  const setPhase = (item, phase, extra = {}) => { Object.assign(item, { phase, ...extra }); send(item); };
  const announceQueue = () => { for (const id of queue) send(items.get(id)); };

  const Silent = require('../silent-install.cjs');
  const silentOf = (plan) => {
    if (plan.silent === undefined || plan.silent === null || plan.silent === false) return null;
    if (!Silent.isName(plan.silent)) throw new Error(t('system.drivers.modoSilenciosoDesconhecido'));
    return plan.silent;
  };

  const partOf = (plan) => path.join(dir, `${plan.fileName}.${crypto.createHash('sha256').update(plan.url).digest('hex').slice(0, 12)}.part`);
  const finalOf = (plan) => path.join(dir, plan.fileName);
  const rm = (file) => fs.rm(file, { force: true }).catch(() => {});

  async function size(file) { try { return (await fs.stat(file)).size; } catch { return 0; } }

  /**
   * O hash que a fonte mandou (quando mandou) e sempre o SHA-256 do que chegou: a tarefa de administrador confere a cópia
   * contra ele, então trocar o arquivo na pasta entre o download e a instalação não adianta.
   */
  function digests(plan) {
    const own = crypto.createHash('sha256');
    const theirs = plan.hash ? crypto.createHash(plan.hash.alg) : null;
    return {
      update(chunk) { own.update(chunk); theirs?.update(chunk); },
      check(item) {
        if (theirs && theirs.digest('hex') !== plan.hash.hex) throw new DownloadError('hash');
        item.sha256 = own.digest('hex');
      }
    };
  }
  /** O hash do pedaço que já estava no disco (para conferir o arquivo inteiro quando continua de onde parou). */
  const hashExisting = (file, hash, bytes) => lerDireto(fs, file, (pedaco) => hash.update(pedaco), { ate: bytes });

  const canceled = () => new DownloadError('canceled');
  /** Erro local de arquivo: sem espaço vira 'disk'; o resto (permissão, arquivo em uso) vira 'file'. Nunca "Sem internet". */
  const fileError = (error) => (error instanceof DownloadError ? error : new DownloadError(error?.code === 'ENOSPC' || error?.code === 'EDQUOT' ? 'disk' : 'file', String(error?.code || 'fs')));
  const metaOf = (part) => `${part}.json`;
  async function readMeta(part) { try { const raw = JSON.parse(await fs.readFile(metaOf(part), 'utf8')); return typeof raw?.validator === 'string' && raw.validator.length <= 200 ? raw.validator : null; } catch { return null; } }

  /** Pede a URL seguindo no máximo 5 redirecionamentos, todos no domínio oficial. Cancelar enquanto espera também vale. */
  async function open(url, headers, item) {
    let current = url;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      if (!official(current, item.plan.domains)) throw new DownloadError('domain');
      let res;
      try { res = await request(current, { headers }); } catch { if (item.canceled) throw canceled(); throw new DownloadError('offline'); }
      if (item.canceled) { res.abort?.(); throw canceled(); }
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        res.abort?.();
        let next = null;
        try { next = new URL(String(res.location || ''), current).href; } catch { next = null; }
        if (!next || !official(next, item.plan.domains)) throw new DownloadError('domain');
        current = next;
        continue;
      }
      return res;
    }
    throw new DownloadError('redirects');
  }

  async function finish(item, part) {
    const final = finalOf(item.plan);
    try {
      await rm(final);
      await fs.rename(part, final);
    } catch (error) { throw fileError(error); }
    await rm(metaOf(part));
    item.file = final;
  }

  /** Repassa os pedaços, mas desiste (e fecha a resposta) se nenhum chegar em `ms`. */
  async function* idle(body, ms, abort) {
    const it = body[Symbol.asyncIterator]();
    for (;;) {
      let timer = null;
      const stall = new Promise((_, reject) => { timer = setTimeout(() => { abort(); reject(new DownloadError('offline')); }, ms); });
      let next;
      try { next = await Promise.race([it.next(), stall]); } finally { clearTimeout(timer); }
      if (next.done) return;
      yield next.value;
    }
  }

  function measure(item) {
    const t = now();
    item.samples.push([t, item.received]);
    while (item.samples.length > 2 && t - item.samples[0][0] > 2000) item.samples.shift();
    const [t0, r0] = item.samples[0];
    const seconds = (t - t0) / 1000;
    item.speed = seconds > 0 ? Math.round((item.received - r0) / seconds) : item.speed;
    item.eta = item.speed > 0 && item.total ? Math.max(0, Math.round((item.total - item.received) / item.speed)) : null;
  }

  async function download(item) {
    const { plan } = item;
    try { await fs.mkdir(dir, { recursive: true }); } catch (error) { throw fileError(error); }
    const part = partOf(plan);
    // Pedaço de outra versão (outra URL para o mesmo arquivo) não serve: apaga.
    for (const name of await fs.readdir(dir).catch(() => [])) {
      const full = path.join(dir, name);
      if (name.startsWith(`${plan.fileName}.`) && (name.endsWith('.part') || name.endsWith('.part.json')) && full !== part && full !== metaOf(part)) await rm(full);
    }
    // Só continua de onde parou se souber que o arquivo do servidor é o mesmo (ETag/Last-Modified + If-Range): o link
    // fixo da Microsoft (aka.ms/vc14) troca de conteúdo a cada versão nova, e emendar dois arquivos não pode.
    let offset = await size(part);
    const validator = offset ? await readMeta(part) : null;
    if (offset && !validator) { await rm(part); offset = 0; }
    const keep = { part: false };
    let fh = null;
    let res = null;
    try {
      res = await open(plan.url, offset ? { Range: `bytes=${offset}-`, 'If-Range': validator } : {}, item);
      item.cancel = () => res.abort?.();
      if (res.status === 416 && offset) {
        // O pedaço já tinha tudo (o app fechou entre a última gravação e o nome final): confere como está.
        res.abort?.();
        Object.assign(item, { received: offset, total: offset });
        const hashes = digests(plan);
        await hashExisting(part, hashes, offset);
        hashes.check(item);
        await finish(item, part);
        return;
      }
      if (res.status === 206) {
        const range = /bytes (\d+)-/.exec(String(res.headers['content-range'] || ''));
        if (!range || Number(range[1]) !== offset) {
          // Veio outro pedaço que o pedido: recomeça do zero, sem Range.
          res.abort?.();
          offset = 0;
          res = await open(plan.url, {}, item);
          item.cancel = () => res.abort?.();
          if (res.status !== 200) throw new DownloadError('http');
        }
      } else if (res.status === 200) {
        offset = 0; // começo do zero (ou o servidor ignorou o Range / o arquivo mudou)
      } else throw new DownloadError('http');
      const length = Number(res.headers['content-length']);
      const total = Number.isFinite(length) && length >= 0 && res.headers['content-length'] !== undefined ? offset + length : null;
      if (total !== null && total > MAX_BYTES) throw new DownloadError('too-big');
      const hash = digests(plan);
      let tag = offset ? validator : '';
      try {
        if (offset) await hashExisting(part, hash, offset);
        fh = await fs.open(part, offset ? 'a' : 'w');
        tag = String(res.headers.etag || res.headers['last-modified'] || '').slice(0, 200);
        if (!offset) { if (tag) await fs.writeFile(metaOf(part), JSON.stringify({ validator: tag })); else await rm(metaOf(part)); }
      } catch (error) { throw fileError(error); }
      Object.assign(item, { received: offset, total, samples: [[now(), offset]] });
      const vigia = guarda?.criarVigia(item.id);
      try {
        for await (const chunk of idle(res.body, idleMs, () => res.abort?.())) {
          if (item.canceled) throw canceled();
          item.received += chunk.length;
          if (item.received > MAX_BYTES || (total !== null && item.received > total)) throw new DownloadError('too-big');
          try { await fh.write(chunk); } catch (error) { throw fileError(error); }
          hash.update(chunk);
          measure(item);
          send(item, false);
          // Hora de esperar: guarda o pedaço. Sem saber emendar, só a internet medida justifica recomeçar depois.
          const motivo = vigia?.();
          if (motivo && item.received !== total && (tag || motivo === 'medida')) { keep.part = true; throw new DownloadError('espera'); }
        }
      } catch (error) {
        if (item.canceled) throw canceled();
        if (error instanceof DownloadError && error.code !== 'offline') throw error;
        keep.part = true; // a internet caiu ou travou: guarda o pedaço para continuar depois
        throw new DownloadError('offline');
      }
      if (item.canceled) throw canceled();
      try { await fh.close(); } catch (error) { throw fileError(error); }
      fh = null;
      if (total !== null && item.received !== total) { keep.part = true; throw new DownloadError('offline'); }
      hash.check(item);
      await finish(item, part);
    } catch (error) {
      res?.abort?.();
      if (fh) await fh.close().catch(() => {});
      // Sem a identificação do arquivo não dá para continuar depois: não adianta guardar o pedaço.
      const canResume = keep.part && (await fs.readFile(metaOf(part), 'utf8').then(() => true, () => false));
      if (!canResume) { await rm(part); await rm(metaOf(part)); }
      throw error;
    }
  }

  async function verify(item) {
    // Pacote .zip/.cab não tem assinatura própria: vale o hash, e o instalador (ou o .cat) de dentro é conferido na
    // tarefa de administrador, antes de rodar.
    if (ARCHIVES.has(item.plan.kind)) {
      const perigo = await portao?.pacote(item.file, item.plan.kind);
      if (perigo) { await rm(item.file); item.file = null; throw new DownloadError('danger'); }
      return;
    }
    let check = { valid: false };
    try { check = Sig.parseSignature((await runPowerShell(Sig.signatureScript(item.file, item.plan.signers), 60000))?.stdout, item.plan.signers); } catch { check = { valid: false }; }
    if (!check.valid) { await rm(item.file); item.file = null; throw new DownloadError('signature'); }
    item.signer = check.signer;
  }

  function cancel(id) {
    const item = items.get(id);
    if (!item) return null;
    // Na fila para instalar: sai da vez e o arquivo conferido continua pronto. O que já começou a instalar vai até o fim.
    if (item.phase === 'install-queued') { item.pedido = null; setPhase(item, 'ready'); guarda?.acordar(); return snapshot(item); }
    const at = queue.indexOf(id);
    if (at >= 0) { queue.splice(at, 1); setPhase(item, 'canceled'); announceQueue(); return snapshot(item); }
    if (item.external && AINDA.has(item.phase)) {
      const close = item.cancel;
      item.cancel = null;
      try { close?.(); } catch { /* janela já fechou */ }
      setPhase(item, 'canceled', { speed: null, eta: null });
      return snapshot(item);
    }
    if (item.phase === 'downloading' || item.phase === 'waiting') { item.canceled = true; item.cancel?.(); guarda?.acordar(); }
    return snapshot(item);
  }

  /*
   * Download feito pela página da AMD (o servidor dela só libera o que começa no amd.com): o processo principal abre a
   * página, o Electron baixa, e o motor recebe o arquivo pronto. Daí para a frente é igual: assinatura, hash, instalar.
   */
  /*
   * `token`: a janela que pediu. Só ela entrega progresso/arquivo; uma janela velha (cancelada, trocada) é ignorada.
   * Devolve `created: true` só quando abriu um pedido novo (aí a janela pode ser criada).
   */
  function external(id, plan, { auto = null, cancel: close = null, token = null } = {}) {
    if (typeof id !== 'string' || !id || id.length > 200) throw new Error(t('system.drivers.cartaoInvalido'));
    const signers = Array.isArray(plan?.signers) ? plan.signers : [];
    if (!Sig.allowedSigner(signers)) throw new Error(t('system.drivers.assinanteNaoPermitido'));
    const current = items.get(id);
    if (current && (BUSY.has(current.phase) || current.phase === 'site')) return snapshot(current);
    const frozen = Object.freeze({ url: null, domains: Object.freeze(['drivers.amd.com']), fileName: null, signers: Object.freeze([...signers]), kind: 'exe', hash: null, silent: silentOf(plan || {}) });
    const item = { id, external: true, token, plan: frozen, phase: 'site', received: 0, total: null, speed: null, eta: null, error: null, signer: null, file: null, sha256: null, lastEmit: 0, cancel: close, samples: [], auto: auto ? { restorePoint: auto.restorePoint === true, window: auto.window === true } : null };
    items.set(id, item);
    send(item);
    return { ...snapshot(item), created: true };
  }
  const owner = (item, token) => Boolean(item?.external) && (item.token === null || item.token === token) && AINDA.has(item.phase);
  function setCancel(id, close, token) { const item = items.get(id); if (owner(item, token)) item.cancel = close; }
  Object.assign(ctx, {
    INDEX, Silent, announceQueue, cancel, download, external, items, measure, owner, queue, rm, send, setCancel,
    setPhase, silentOf, snapshot, verify
  });
};
