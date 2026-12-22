/*
 * Gravação e leitura: parte de src/cortex/memory.cjs (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
module.exports = function instalar(ctx) {
  const {
    DESDE, FUTURO_MAX, KINDS, MIN, TEXTO_DE, cameraMaxAgeMs, cameraMaxBytes, canonico, consultaFts, flushMs, now,
    num, parse, rowOf, textoDe
  } = ctx;
  ctx.flushAtual = Math.max(1, Number(flushMs) || 4000);
  ctx.timer = null;
  ctx.fechado = false;
  ctx.filaMinutos = [];
  ctx.filaMaquina = [];
  // estado degradado: falhas de escrita (disco cheio, trava) não derrubam o app, ficam aqui para quem chama consultar
  const saude = { ok: true, lastError: null, lastErrorAt: null, failures: 0 };
  let profundidade = 0; // > 0 com um lote (transação) aberto
  const FILA_MAX_MINUTOS = 20000; // ~2 semanas de minutos; passando disso descarta os mais antigos da fila
  const FILA_MAX_MAQUINA = 200;
  const falhou = (e) => { saude.ok = false; saude.failures += 1; saude.lastError = String((e && e.message) || e); saude.lastErrorAt = now(); };
  const deuCerto = () => { saude.ok = true; };
  /*
   * Roda uma escrita sem lançar: devolve `fallback` se falhar e registra o erro na saúde. Dentro de um lote (transação
   * aberta pelo batch), lança: o lote inteiro desfaz. E se o SQLite desfez a transação sozinho (disco cheio, erro de E/S),
   * a próxima escrita do lote também lança, em vez de gravar solta em modo autocommit.
   */
  function seguro(fn, fallback) {
    if (profundidade > 0 && ctx.db.isTransaction === false) { const e = new Error('a transação do lote caiu (o SQLite desfez tudo)'); falhou(e); throw e; }
    try { const r = fn(); deuCerto(); return r; } catch (e) { falhou(e); if (profundidade > 0) throw e; return fallback; }
  }
  /** Leitura que não lança; não "cura" a saúde (só uma escrita que funciona faz isso). */
  function leitura(fn, fallback) {
    try { return fn(); } catch (e) { falhou(e); return fallback; }
  }
  const ultimoRetrato = ctx.db.prepare('SELECT data FROM maquina ORDER BY id DESC LIMIT 1').get();
  let ultimoCanon = ultimoRetrato ? canonico(parse(ultimoRetrato.data)) : null;

  const sql = {
    minuto: ctx.db.prepare('INSERT OR IGNORE INTO minutos (t,cpu,mem,disk,gpu,temp,cpuTemp,clock,clockRatio,culprit,origem) VALUES (?,?,?,?,?,?,?,?,?,?,?)'),
    evento: ctx.db.prepare('INSERT INTO eventos (at,kind,data) VALUES (?,?,?)'),
    maquina: ctx.db.prepare('INSERT INTO maquina (at,data) VALUES (?,?)'),
    registro: ctx.db.prepare('INSERT INTO registros (at,kind,inv,ref,prev,data) VALUES (?,?,?,?,?,?)'),
    camera: ctx.db.prepare('INSERT INTO camera (session,t,data) VALUES (?,?,?)'),
    getMeta: ctx.db.prepare('SELECT value FROM meta WHERE key=?'),
    setMeta: ctx.db.prepare('INSERT OR REPLACE INTO meta (key,value) VALUES (?,?)'),
  };
  ctx.fts = null;
  try { ctx.fts = { put: ctx.db.prepare('INSERT OR REPLACE INTO busca (rowid,texto) VALUES (?,?)') }; } catch { ctx.fts = null; }
  // O índice nasce dos registros que já existiam (uma vez); um índice faltando nunca impede a memória de abrir.
  if (ctx.fts) {
    try {
      if (ctx.db.prepare("SELECT value FROM meta WHERE key='busca.v'").get()?.value !== '1') {
        ctx.db.exec('BEGIN');
        try {
          for (const r of ctx.db.prepare(`SELECT id, kind, data FROM registros WHERE kind IN (${Object.keys(TEXTO_DE).map(() => '?').join(',')})`).iterate(...Object.keys(TEXTO_DE))) {
            const t = textoDe(r.kind, parse(r.data));
            if (t) ctx.fts.put.run(r.id, t);
          }
          ctx.db.prepare("INSERT OR REPLACE INTO meta (key,value) VALUES ('busca.v','1')").run();
          ctx.db.exec('COMMIT');
        } catch (e) { try { ctx.db.exec('ROLLBACK'); } catch { /* nada aberto */ } throw e; }
      }
    } catch { ctx.fts = null; }
  }

  /*
   * Uma transação. Aninhada (um lote que chama addEvent, camera.put, setMeta…) vale como parte da de fora: só a de fora
   * faz COMMIT ou ROLLBACK, então um lote que falha no meio desfaz tudo o que ele gravou.
   */
  function transacao(fn) {
    if (profundidade > 0) return fn();
    ctx.db.exec('BEGIN');
    profundidade = 1;
    try { const r = fn(); profundidade = 0; ctx.db.exec('COMMIT'); return r; } catch (e) { profundidade = 0; try { ctx.db.exec('ROLLBACK'); } catch { /* sem transação aberta */ } throw e; }
  }

  function inserirMinuto(m, origem) {
    const r = sql.minuto.run(m.t, num(m.cpu), num(m.mem), num(m.disk), num(m.gpu), num(m.temp), num(m.cpuTemp), num(m.clock), num(m.clockRatio),
      m.culprit == null ? null : String(m.culprit), origem);
    return Number(r.changes);
  }

  /** Grava a fila numa transação. Nunca lança: se falhar, o lote volta para a frente da fila e o timer tenta de novo. */
  function flush() {
    if (ctx.timer) { clearTimeout(ctx.timer); ctx.timer = null; }
    if (ctx.fechado || (!ctx.filaMinutos.length && !ctx.filaMaquina.length)) return;
    const minutos = ctx.filaMinutos; const maquinas = ctx.filaMaquina;
    ctx.filaMinutos = []; ctx.filaMaquina = [];
    try {
      transacao(() => {
        for (const m of minutos) inserirMinuto(m, 'vivo');
        for (const s of maquinas) sql.maquina.run(s.at, s.json);
      });
      if (maquinas.length) ultimoCanon = maquinas[maquinas.length - 1].canon; // só vale depois do commit
      deuCerto();
    } catch (e) {
      ctx.filaMinutos = minutos.concat(ctx.filaMinutos).slice(-FILA_MAX_MINUTOS);
      ctx.filaMaquina = maquinas.concat(ctx.filaMaquina).slice(-FILA_MAX_MAQUINA);
      falhou(e);
      agendar();
    }
  }
  function agendar() {
    if (ctx.timer || ctx.fechado) return;
    ctx.timer = setTimeout(() => { ctx.timer = null; flush(); }, ctx.flushAtual);
    if (ctx.timer.unref) ctx.timer.unref();
  }

  /** Hora de minuto que vale: número de verdade, de 2020 para cá e no máximo 5 min à frente do relógio. */
  const horaBoa = (t) => t !== null && t !== undefined && t !== '' && Number.isFinite(Number(t)) && Number(t) >= DESDE && Number(t) <= now() + FUTURO_MAX;

  function addMinute(m) {
    if (!m || !horaBoa(m.t)) return;
    ctx.filaMinutos.push({ ...m, t: Math.floor(Number(m.t)) });
    if (ctx.filaMinutos.length > FILA_MAX_MINUTOS) ctx.filaMinutos.shift();
    agendar();
  }

  /** Devolve o id, ou -1 se a gravação falhou (veja health()). */
  function addEvent({ kind, at, data }) {
    return seguro(() => Number(sql.evento.run(Number.isFinite(Number(at)) ? Number(at) : now(), String(kind), JSON.stringify(data ?? {})).lastInsertRowid), -1);
  }

  function addMachine(snapshot) {
    const c = canonico(snapshot);
    const ref = ctx.filaMaquina.length ? ctx.filaMaquina[ctx.filaMaquina.length - 1].canon : ultimoCanon; // último enfileirado, ou o último gravado
    if (c === ref) return;
    ctx.filaMaquina.push({ at: now(), json: JSON.stringify(snapshot), canon: c });
    if (ctx.filaMaquina.length > FILA_MAX_MAQUINA) ctx.filaMaquina.shift();
    agendar();
  }

  /** Devolve o id, ou -1 se a gravação falhou (tipo desconhecido continua sendo erro de programação e lança). */
  function record(kind, { inv, ref, prev, data } = {}) {
    if (!KINDS.includes(kind)) throw new Error(`tipo de registro desconhecido: ${kind}`);
    return seguro(() => {
      const id = Number(sql.registro.run(now(), kind, inv ?? null, ref ?? null, prev ?? null, JSON.stringify(data ?? {})).lastInsertRowid);
      const t = ctx.fts ? textoDe(kind, data) : '';
      if (t) { try { ctx.fts.put.run(id, t); } catch { /* o índice se refaz; o registro já está guardado */ } }
      return id;
    }, -1);
  }

  /**
   * Busca de texto completo (memória v2): os registros com texto que mais combinam com `texto`, o melhor primeiro.
   * -> [{ id, at, kind, inv, ref, prev, data, rank }] (rank: quanto maior, mais combina). kinds filtra os tipos.
   */
  function buscar(texto, { limit = 30, kinds = null } = {}) {
    const lim = Math.max(1, Math.min(200, Math.floor(limit)));
    const tipos = Array.isArray(kinds) && kinds.length ? kinds.filter((k) => KINDS.includes(k)) : null;
    const filtro = tipos ? ` AND r.kind IN (${tipos.map(() => '?').join(',')})` : '';
    return leitura(() => {
      // japonês, coreano e chinês não têm espaço entre as palavras: o índice auxiliar de pares de caracteres acha
      // (0.11.18, item 21); as palavras com letras latinas da mesma pergunta continuam pelo FTS5 logo abaixo
      const cjk = ctx.canonico && ctx.canonico.temCjk(texto) ? ctx.canonico.buscarCjk(texto, lim) : [];
      const achadosCjk = cjk.length ? ctx.db.prepare(`SELECT r.* FROM registros r WHERE r.id IN (${cjk.map(() => '?').join(',')})${filtro} ORDER BY r.id DESC`)
        .all(...cjk, ...(tipos || [])).map((r) => ({ ...rowOf(r), rank: 1 })) : [];
      if (ctx.fts) {
        const q = consultaFts(texto);
        if (!q) return achadosCjk.slice(0, lim);
        if (achadosCjk.length) {
          const vistos = new Set(achadosCjk.map((r) => r.id));
          const latinos = ctx.db.prepare(`SELECT r.*, bm25(busca) AS bm FROM busca JOIN registros r ON r.id = busca.rowid WHERE busca MATCH ?${filtro} ORDER BY bm LIMIT ?`)
            .all(q, ...(tipos || []), lim).map((r) => ({ ...rowOf(r), rank: -Number(r.bm) })).filter((r) => !vistos.has(r.id));
          return achadosCjk.concat(latinos).slice(0, lim);
        }
        return ctx.db.prepare(`SELECT r.*, bm25(busca) AS bm FROM busca JOIN registros r ON r.id = busca.rowid WHERE busca MATCH ?${filtro} ORDER BY bm LIMIT ?`)
          .all(q, ...(tipos || []), lim).map((r) => ({ ...rowOf(r), rank: -Number(r.bm) }));
      }
      const palavras = (String(texto || '').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).slice(0, 6);
      if (!palavras.length) return [];
      const like = palavras.map(() => 'LOWER(r.data) LIKE ?').join(' OR ');
      return ctx.db.prepare(`SELECT r.* FROM registros r WHERE (${like})${filtro} ORDER BY r.id DESC LIMIT ?`).all(...palavras.map((w) => `%${w}%`), ...(tipos || []), lim)
        .map((r) => ({ ...rowOf(r), rank: palavras.filter((w) => String(r.data).toLowerCase().includes(w)).length }));
    }, []);
  }

  function latest(kind, { inv, ref } = {}) {
    const w = ['kind=?']; const p = [kind];
    if (inv != null) { w.push('inv=?'); p.push(inv); }
    if (ref != null) { w.push('ref=?'); p.push(ref); }
    return rowOf(ctx.db.prepare(`SELECT * FROM registros WHERE ${w.join(' AND ')} ORDER BY id DESC LIMIT 1`).get(...p));
  }

  /** Os `limit` mais recentes, em ordem cronológica (o mais antigo primeiro). */
  function list(kind, { inv, since, limit = 50 } = {}) {
    const w = ['kind=?']; const p = [kind];
    if (inv != null) { w.push('inv=?'); p.push(inv); }
    if (since != null) { w.push('at>=?'); p.push(since); }
    p.push(Math.max(1, Math.floor(limit)));
    return ctx.db.prepare(`SELECT * FROM registros WHERE ${w.join(' AND ')} ORDER BY id DESC LIMIT ?`).all(...p).reverse().map(rowOf);
  }

  function minutes({ from, to, limit = 2000 } = {}) {
    flush();
    return leitura(() => ctx.db.prepare('SELECT * FROM minutos WHERE t>=? AND t<=? ORDER BY t LIMIT ?')
      .all(from ?? 0, to ?? Number.MAX_SAFE_INTEGER, Math.max(1, Math.floor(limit))).map((r) => ({ ...r })), []);
  }

  /**
   * Minutos agregados em blocos (padrão 15 min) no próprio SQL: { t (início do bloco), n: { coluna: minutos com valor },
   * s: { coluna: soma } } de cpu, mem, temp e cpuTemp. A grade da semana e a rotina leem isso em vez de milhares de linhas.
   */
  function minuteBuckets({ from, to, bucketMs = 15 * MIN } = {}) {
    flush();
    const ms = Math.max(MIN, Math.floor(Number(bucketMs) || 15 * MIN));
    const de = from ?? 0;
    const ate = to ?? Number.MAX_SAFE_INTEGER;
    const cru = (a, b) => ctx.db.prepare('SELECT CAST(t / ? AS INTEGER) AS b, COUNT(cpu) AS ncpu, SUM(cpu) AS scpu, COUNT(mem) AS nmem, SUM(mem) AS smem, COUNT(temp) AS ntemp, SUM(temp) AS stemp, COUNT(cpuTemp) AS nct, SUM(cpuTemp) AS sct FROM minutos WHERE t>=? AND t<=? GROUP BY b ORDER BY b').all(ms, a, b);
    // anos de minutos: as horas do meio vêm do resumo por hora (0.11.18, item 18), as pontas dos minutos crus
    return leitura(() => ((ctx.bucketsResumidos && ctx.bucketsResumidos(de, ate, ms, cru)) || cru(de, ate))
      .map((r) => ({ t: Number(r.b) * ms, n: { cpu: r.ncpu, mem: r.nmem, temp: r.ntemp, cpuTemp: r.nct }, s: { cpu: r.scpu, mem: r.smem, temp: r.stemp, cpuTemp: r.sct } })), []);
  }

  /** order 'asc' (padrão): os mais antigos primeiro; 'desc': os mais novos primeiro (o limite corta os antigos). */
  function events({ from, to, kind, limit = 200, order = 'asc' } = {}) {
    const w = ['at>=?', 'at<=?']; const p = [from ?? 0, to ?? Number.MAX_SAFE_INTEGER];
    if (kind) { w.push('kind=?'); p.push(kind); }
    p.push(Math.max(1, Math.floor(limit)));
    const dir = order === 'desc' ? 'DESC' : 'ASC';
    return ctx.db.prepare(`SELECT * FROM eventos WHERE ${w.join(' AND ')} ORDER BY at ${dir}, id ${dir} LIMIT ?`).all(...p).map((r) => ({ id: r.id, at: r.at, kind: r.kind, data: parse(r.data) }));
  }

  const camera = {
    put(sessionId, samples) {
      if (!Array.isArray(samples) || !samples.length) return;
      seguro(() => transacao(() => { for (const s of samples) sql.camera.run(String(sessionId), Number.isFinite(Number(s && s.t)) ? Number(s.t) : now(), JSON.stringify(s)); }), null);
    },
    /** As amostras de uma sessão (em ordem), ou [] se a câmera já a podou. */
    get(sessionId, { limit = 50000 } = {}) {
      return leitura(() => ctx.db.prepare('SELECT data FROM camera WHERE session=? ORDER BY t LIMIT ?').all(String(sessionId), Math.max(1, Math.floor(limit))).map((r) => parse(r.data)), []);
    },
    /** Copia o trecho da câmera para a memória eterna (registro 'trecho'): a câmera pode ser podada, o trecho não. */
    cite(sessionId, from, to) {
      const samples = leitura(() => ctx.db.prepare('SELECT data FROM camera WHERE session=? AND t>=? AND t<=? ORDER BY t').all(String(sessionId), from, to).map((r) => parse(r.data)), null);
      if (!samples) return -1;
      return record('trecho', { data: { session: String(sessionId), from, to, samples } });
    },
    /**
     * Apaga sessões inteiras: as que terminaram há mais de 7 dias, e depois das mais antigas para as mais novas até a
     * câmera caber no teto (50 MB). O que uma investigação citou já foi copiado para um 'trecho' eterno.
     */
    prune() {
      const sessoes = leitura(() => ctx.db.prepare('SELECT session, MIN(t) ini, MAX(t) fim, SUM(LENGTH(data)) bytes FROM camera GROUP BY session ORDER BY ini').all(), []);
      let n = sessoes.reduce((sum, x) => sum + x.bytes, 0);
      const velha = now() - cameraMaxAgeMs;
      const sai = [];
      for (const x of sessoes) {
        if (x.fim < velha || n > cameraMaxBytes) { sai.push(x.session); n -= x.bytes; }
      }
      if (!sai.length) return;
      const del = ctx.db.prepare('DELETE FROM camera WHERE session=?');
      seguro(() => transacao(() => { for (const id of sai) del.run(id); }), null);
    },
  };

  /** Quantos eventos de um tipo (a sala Sessões mostra o total sem ler a lista inteira). */
  function countEvents(kind) {
    return leitura(() => Number(ctx.db.prepare('SELECT COUNT(*) AS n FROM eventos WHERE kind=?').get(String(kind)).n) || 0, 0);
  }
  /** Um evento ou um registro pelo id (os ponteiros do manifesto, 0.11.19), ou null. */
  const pegar = (tabela, id) => leitura(() => ctx.db.prepare(`SELECT * FROM ${tabela} WHERE id=?`).get(Number(id)) || null, null);
  function evento(id) { const r = pegar('eventos', id); return r ? { id: r.id, at: r.at, kind: r.kind, data: parse(r.data) } : null; }
  function registro(id) { const r = pegar('registros', id); return r ? rowOf(r) : null; }
  /** O evento mais recente de um tipo com data.<campo> = valor (texto ou número), ou null. */
  function findEvent(kind, field, value) {
    if (!/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(String(field))) throw new Error(`campo inválido: ${field}`);
    const r = leitura(() => ctx.db.prepare(`SELECT * FROM eventos WHERE kind=? AND json_extract(data, '$.${field}')=? ORDER BY id DESC LIMIT 1`).get(String(kind), value), null);
    return r ? { id: r.id, at: r.at, kind: r.kind, data: parse(r.data) } : null;
  }
  /**
   * Lote atômico: tudo o que `fn` grava (eventos, registros, câmera, meta) entra junto ou nada entra. `fn` lança para
   * desfazer (as escritas soltas devolvem -1/false em vez de lançar: quem chama confere e lança).
   */
  function batch(fn) {
    flush();
    return transacao(() => {
      const r = fn();
      if (ctx.db.isTransaction === false) throw new Error('a transação do lote caiu (o SQLite desfez tudo)');
      return r;
    });
  }
  Object.assign(ctx, {
    addEvent, addMachine, addMinute, batch, buscar, camera, countEvents, evento, events, findEvent, flush, horaBoa,
    inserirMinuto, latest, leitura, list, minuteBuckets, minutes, record, registro, saude, seguro, sql, transacao
  });
};
