/*
 * Nexo na nuvem (servidor próprio na Cloudflare). Tudo desligado por padrão; cada parte liga separada:
 *  - sincronização: precisa do login Google; cada PC manda a SUA cópia; trazer dados de outro PC é escolha da pessoa;
 *  - relatórios de erro: SEMPRE ligados (desde a 0.11.1), os do registro local, agrupados, sem nome de usuário nem
 *    pastas; o e-mail da conta Google vai junto só com "incluir meu e-mail" marcado (dá para desmarcar);
 *  - telemetria: um resumo por dia (o de hoje, parcial, no máximo a cada 2 h), anônima (código aleatório deste PC,
 *    sem e-mail e sem conta);
 *  - contagem de uso (ligada por padrão, desligável): uma vez por dia, "este PC abriu hoje", com o código do PC
 *    embaralhado (SHA-256 do identificador do sistema com o prefixo do Nexo), a versão e o sistema. Desligar manda um
 *    único "+1 desligou", sem código nenhum.
 * O token de sessão do servidor fica cifrado com o cofre do sistema (safeStorage). Sem cofre (Linux sem chaveiro), o
 * token NÃO vai para o disco: vale só enquanto o app estiver aberto (antes era gravado em Base64, que não protege nada).
 * Com a fila (`outbox`, 0.11.18), erros e telemetria são guardados nela e quem manda é electron/telemetria/ingest-client.cjs;
 * sem ela (SQLite não abriu), cada um vai direto pela rota antiga.
 * Toda gravação de cloud.json é conferida: se falhar, a tela fica sabendo e uma escolha que liga algo é desfeita.
 * Pedidos ao servidor têm prazo (20 s) e o envio do mesmo dia nunca roda duas vezes ao mesmo tempo.
 */
const crypto = require('crypto');
const { vaultDe } = require('./vault-async.cjs');
const { createIngestClient, fatiar } = require('./telemetria/ingest-client.cjs');
const { createContagem, pcCodeFrom } = require('./telemetria/contagem.cjs');
const { fitTelemetry, TELEMETRY_BUDGET } = require('./telemetria/caber.cjs');
const { t, tp } = require('../src/i18n.js');

const DAY = 24 * 3600 * 1000;
const ROLE_CHECK_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 20000;
const PARTIAL_EVERY_MS = 2 * 3600 * 1000;
const ERROR_BATCHES = 5;
/* Relatórios de erro: ligados por padrão e opcionais (a pessoa desliga em Ajustes). Entre a 0.11.1 e a 0.11.2 eram obrigatórios. */
const DEFAULTS = { sync: false, telemetry: false, errors: true, errorEmail: true, asked: false, count: true };

const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
/** Endereço do servidor: https, só host (e porta), sem caminho, usuário ou senha — conferido pela API de URL. */
function serverBase(value) {
  if (typeof value !== 'string' || value.length > 300) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || (url.pathname && url.pathname !== '/')) return null;
  return url.origin;
}
const randomId = (bytes = 18) => crypto.randomBytes(bytes).toString('base64url');

function createCloud({ fs, path, dir, serverUrl, fetchImpl, safeStorage, version, platform = process.platform, errorLog, accountEmail = async () => null, now = Date.now, timeoutMs = REQUEST_TIMEOUT_MS, machineId = async () => null, readCountPreference = async () => null, outbox = null, emJogo = async () => false }) {
  const file = path.join(dir, 'cloud.json');
  const base = serverBase(serverUrl);
  let state = null;
  let chain = Promise.resolve();
  let memoryToken = null; // o token decifrado (sem cofre do sistema, ele só existe aqui)
  const cofre = vaultDe(safeStorage);
  const inflight = new Map();
  let lastSaveError = null;

  async function load() {
    if (state) return state;
    let stored = {};
    // Arquivo ilegível (cortado, editado): começa com tudo desligado, que é o lado seguro.
    try { stored = JSON.parse(await fs.readFile(file, 'utf8')); if (!stored || typeof stored !== 'object' || Array.isArray(stored)) stored = {}; } catch { stored = {}; }
    state = { ...DEFAULTS, ...stored };
    for (const key of Object.keys(DEFAULTS)) if (typeof state[key] !== 'boolean') state[key] = DEFAULTS[key];
    let fresh = false;
    // Instalação nova (sem cloud.json): relatórios ligados, mandando desde o começo. Quem já escolheu fica com a escolha
    // (quem desligou antes da 0.11.1 continua desligado).
    if (typeof stored.errors !== 'boolean') {
      state.errors = true;
      state.errorsWindowAt = stored.installId ? now() : 0;
      if (!Number.isFinite(state.errorsCursor)) state.errorsCursor = 0;
      fresh = true;
    }
    // Contagem de uso: a caixinha do instalador (ou a chave gravada no Registro / privacy.json) manda no "desligado" a
    // cada abertura, não só na primeira: quem desmarcou ao reinstalar para de ser contado. O "+1" já saiu do instalador.
    const chosen = await Promise.resolve(readCountPreference()).catch(() => null);
    if (typeof stored.count !== 'boolean') { state.count = chosen !== false; fresh = true; }
    else if (chosen === false && state.count) { state.count = false; state.optoutPending = false; fresh = true; }
    // Vigias de erro: os avisos vão ao servidor a partir da primeira abertura da versão que manda avisos (os de antes ficam).
    if (!Number.isFinite(state.avisosWindowAt)) { state.avisosWindowAt = now(); fresh = true; }
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(String(state.installId || ''))) { state.installId = randomId(); fresh = true; }
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(String(state.deviceId || ''))) { state.deviceId = `pc-${randomId(12)}`; fresh = true; }
    // Códigos novos são gravados na hora: senão o PC ganharia outra identidade a cada abertura do app.
    // Token antigo gravado sem cofre (Base64): é descartado; a pessoa liga a sincronização de novo.
    if (state.session?.token && state.session.token.enc !== true) { state.session = null; state.sync = false; fresh = true; }
    if (state.session?.token?.enc === true) memoryToken = await cofre.abrir(Buffer.from(String(state.session.token.value), 'base64')).then((r) => r.texto, () => null);
    if (fresh) await save().catch(() => {});
    return state;
  }
  /** Grava cloud.json (temporário + rename). A promessa REJEITA se não gravou; a fila continua para as próximas. */
  function save() {
    const run = chain.then(async () => {
      await fs.mkdir(dir, { recursive: true });
      const temp = `${file}.tmp`;
      await fs.writeFile(temp, JSON.stringify(state), 'utf8');
      await fs.rename(temp, file);
      lastSaveError = null;
      return true;
    });
    chain = run.catch((error) => { lastSaveError = { at: now(), code: String(error?.code || 'erro').slice(0, 20) }; });
    return run;
  }

  // Cofre só assíncrono (0.11.18): o token decifrado fica em memoryToken (decifrado uma vez no load); cifrado, no arquivo.
  async function sealToken(token) {
    memoryToken = token;
    return (await cofre.disponivel()) ? { enc: true, value: (await cofre.selar(token)).toString('base64') } : { enc: false, memory: true };
  }
  function token() {
    const stored = state?.session?.token;
    if (!stored || !state.session.expiresAt || state.session.expiresAt <= now()) return null;
    return stored.memory || stored.enc === true ? memoryToken : null;
  }

  async function request(method, route, { body, raw = null, auth = true, optionalAuth = false } = {}) {
    if (!base) throw new Error(t('conta.steam.servidorNexoNaoEstaConfigurado'));
    const headers = { accept: 'application/json', 'user-agent': `NexoDeviceCare/${version}` };
    const bearer = auth || optionalAuth ? token() : null;
    if (auth && !bearer) throw Object.assign(new Error(t('servidor.ativeSincronizacaoUsarSuaConta')), { status: 401 });
    if (bearer) headers.authorization = `Bearer ${bearer}`;
    if (raw) Object.assign(headers, raw.headers);
    else if (body !== undefined) headers['content-type'] = 'application/json';
    let response;
    let data = {};
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null; // sempre limpo no finally
    try {
      try { response = await fetchImpl(`${base}${route}`, { method, headers, body: raw ? raw.body : body === undefined ? undefined : JSON.stringify(body), signal: controller?.signal }); }
      catch (error) { throw Object.assign(new Error(controller?.signal.aborted ? t('servidor.servidorNexoNaoRespondeuS', { timeoutMs: Math.round(timeoutMs / 1000) }) : t('conta.steam.semConexaoServidorNexoAgora')), { offline: true, timeout: Boolean(controller?.signal.aborted), cause: error }); }
      try { data = await response.json(); } catch { data = {}; }
    } finally { if (timer) clearTimeout(timer); }
    if (response.status === 401 && auth) { state.session = null; state.sync = false; memoryToken = null; await save().catch(() => {}); }
    if (!response.ok) throw Object.assign(new Error(data.error || t('conta.steam.servidorRespondeu', { status: response.status })), { status: response.status, code: data.code || null });
    return data;
  }

  /** De quem é o relatório: a sessão do servidor (e-mail verificado lá) ou, sem ela, o e-mail da conta entrada no app. */
  async function errorSender() {
    const wantsEmail = state.errorEmail === true;
    const sessao = wantsEmail && Boolean(token());
    const contact = wantsEmail && !sessao ? await Promise.resolve(accountEmail()).catch(() => null) : null;
    const contactEmail = typeof contact === 'string' && /^[^\s@]{1,64}@[^\s@]{1,190}$/.test(contact) ? contact.slice(0, 254) : undefined;
    return { sessao, includeEmail: sessao || Boolean(contactEmail), contactEmail };
  }
  /** Como foi um envio da fila: aparece em Privacidade; o que o servidor recusou de vez também vai para o registro. */
  function delivered({ tipo, error = null, recusados = [], deVez = false }) {
    const refused = recusados.length ? tp('servidor.recusouItens', recusados.length, { codigos: recusados.map((item) => item.code).join(', ') }) : null;
    const message = error ? String(error.message || error).slice(0, 160) : refused;
    const problem = message ? { at: now(), status: error?.status || null, message } : null;
    if (tipo === 'errors') { state.errorsProblem = problem; if (!error) state.lastErrorsSentAt = now(); }
    else { state.telemetryProblem = problem; if (!problem) state.lastTelemetryAt = now(); }
    if (deVez || refused) errorLog?.record?.({ source: 'servico', level: 'aviso', message: `O servidor recusou um envio (${tipo}): ${message}`, context: { etapa: 'envio', status: error?.status || null, vigia: 'envio-recusado' } });
    save().catch(() => {});
  }
  const ingest = base && outbox?.ok ? createIngestClient({
    outbox, pedir: request, emJogo, now, aoResultado: delivered,
    contexto: async () => { await load(); return { installId: state.installId, version, platform, ligado: (tipo) => state[tipo] === true, email: errorSender }; }
  }) : null;

  async function status() {
    await load();
    return {
      configured: Boolean(base), sync: state.sync, telemetry: state.telemetry, errors: state.errors, errorEmail: state.errorEmail, asked: state.asked,
      connected: Boolean(token()), email: token() ? state.session.email : null, admin: Boolean(token() && state.session.admin),
      deviceId: state.deviceId, lastSyncAt: state.lastSyncAt || null, lastErrorsAt: state.lastErrorsSentAt || null, lastTelemetryDay: state.lastTelemetryDay || null,
      lastTelemetryAt: state.lastTelemetryAt || null, telemetryProblem: state.telemetryProblem || null, errorsProblem: state.errorsProblem || null,
      tokenProtected: await cofre.disponivel(), saveProblem: lastSaveError, forgetEmailPending: state.forgetEmailPending === true,
      count: state.count, lastPulseDay: state.lastPulseDay || null, countProblem: state.countProblem || null
    };
  }

  /**
   * Liga/desliga telemetria e erros (e marca que a pergunta inicial já foi feita). Se não der para gravar a escolha,
   * o que LIGA algo é desfeito (o que desliga continua desligado nesta abertura) e o erro volta para a tela.
   */
  async function setOptions(options = {}) {
    await load();
    const before = { ...state };
    for (const key of ['telemetry', 'errors', 'errorEmail', 'asked', 'count']) if (typeof options[key] === 'boolean') state[key] = options[key];
    // Desligou um envio: o que esperava na fila não sai mais.
    for (const key of ['telemetry', 'errors']) if (before[key] && !state[key]) ingest?.limpar(key);
    // Desligou a contagem: um único "+1 desligou" por dia (sem rede, fica pendente até dar).
    if (before.count && !state.count && state.lastOptoutDay !== dayOf(now())) state.optoutPending = true;
    // Religou antes do "+1" pendente sair: a pessoa mudou de ideia, não há o que avisar.
    if (!before.count && state.count) state.optoutPending = false;
    // Religou os relatórios: só vai o que acontecer daqui em diante, nada do tempo em que estavam desligados.
    if (!before.errors && state.errors) { state.errorsWindowAt = now(); state.avisosWindowAt = now(); }
    if (typeof options.sync === 'boolean') state.sync = options.sync && Boolean(token());
    try { await save(); }
    catch (error) {
      for (const key of ['telemetry', 'errors', 'errorEmail', 'sync', 'count']) state[key] = Boolean(before[key] && state[key]);
      state.optoutPending = before.optoutPending === true;
      throw Object.assign(new Error(t('servidor.naoConseguiSalvarSuaEscolha', { code: error?.code || 'erro' })), { code: 'nao-salvou' });
    }
    // Desmarcou "incluir meu e-mail": o servidor tira o e-mail dos relatórios que este PC já mandou. Sem conexão agora,
    // fica pendente e é tentado de novo no próximo envio de erros (ou na próxima vez que mudar a escolha).
    if (state.optoutPending) await sendOptout().catch(() => {});
    if (before.errorEmail && !state.errorEmail) {
      state.forgetEmailPending = true;
      await save().catch(() => {});
      await forgetEmail().catch(() => {});
    }
    return status();
  }

  /** Pede ao servidor para tirar o e-mail dos relatórios deste PC (pendente até dar certo). */
  async function forgetEmail() {
    await load();
    if (!state.forgetEmailPending || !base) return { skipped: true };
    try {
      const data = await request('POST', '/v1/errors/forget-email', { auth: false, body: { installId: state.installId } });
      state.forgetEmailPending = false;
      state.errorsProblem = null;
      await save().catch(() => {});
      return { cleared: Number(data?.cleared) || 0 };
    } catch (error) {
      state.errorsProblem = { at: now(), message: t('servidor.naoConseguiTirarSeuMail', { message: String(error?.message || error).slice(0, 120) }) };
      await save().catch(() => {});
      throw error;
    }
  }

  /** Entra no servidor com o id_token do Google (vindo de um login feito agora). */
  async function connect(idToken, { sync = true } = {}) {
    await load();
    if (!idToken) throw new Error(t('servidor.facaLoginGoogleNovoLigar'));
    const data = await request('POST', '/v1/auth/google', { auth: false, body: { idToken, deviceId: state.deviceId } });
    state.session = { token: await sealToken(String(data.token)), expiresAt: Number(data.expiresAt) || now() + 300 * DAY, email: String(data.user?.email || ''), admin: data.admin === true };
    if (sync) state.sync = true;
    await save();
    return status();
  }

  async function disconnect() {
    await load();
    if (token()) await request('POST', '/v1/auth/logout').catch(() => {});
    state.session = null;
    state.sync = false;
    memoryToken = null;
    await save();
    return status();
  }

  /** Apaga a conta inteira no servidor (cópias de todos os PCs; os erros ficam sem o e-mail). */
  async function deleteRemote() {
    await load();
    await request('DELETE', '/v1/me');
    state.session = null;
    state.sync = false;
    memoryToken = null;
    await save();
    return status();
  }

  /** Manda a cópia deste PC (se a sincronização está ligada). */
  async function push({ name, sections }) {
    await load();
    if (!state.sync || !token()) return { skipped: true };
    const result = await request('PUT', `/v1/sync/${encodeURIComponent(state.deviceId)}`, { body: { name: String(name || 'PC').slice(0, 80), appVersion: version, sections } });
    state.lastSyncAt = now();
    await save();
    return result;
  }

  async function devices() { await load(); return request('GET', '/v1/sync'); }
  async function pull(deviceId, only = []) {
    await load();
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(String(deviceId))) throw new Error(t('servidor.pcInvalido'));
    const query = only.length ? `?only=${only.filter((name) => /^[a-z][a-z0-9]{1,23}$/.test(name)).join(',')}` : '';
    return request('GET', `/v1/sync/${encodeURIComponent(deviceId)}${query}`);
  }
  async function forget(deviceId) {
    await load();
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(String(deviceId))) throw new Error(t('servidor.pcInvalido'));
    return request('DELETE', `/v1/sync/${encodeURIComponent(deviceId)}`);
  }

  /**
   * Erros novos desde o último envio (só "erro"; avisos ficam no PC). Anda pela sequência do registro, em lotes de
   * 50 grupos: com mais erros diferentes que isso, os próximos lotes vão em seguida (nada fica para trás).
   * E-mail: o da sessão do servidor (verificado pelo Google lá) ou, sem sessão, o da conta Google entrada no app,
   * que o servidor guarda marcado como "informado pelo app".
   */
  function sendErrors() {
    if (inflight.has('errors')) return inflight.get('errors');
    const run = (async () => {
      await load();
      if (state.forgetEmailPending) await forgetEmail().catch(() => {});
      if (!state.errors || !base || !errorLog) return { skipped: true };
      if (!Number.isFinite(state.errorsWindowAt)) state.errorsWindowAt = state.lastErrorsSentAt || now();
      const legacy = Number.isFinite(state.errorsCursor) ? null : (state.lastErrorsSentAt || now());
      let sent = 0;
      for (let batch = 0; batch < ERROR_BATCHES; batch += 1) {
        const { groups, cursor, more } = await errorLog.groupsSince({ afterSeq: Number.isFinite(state.errorsCursor) ? state.errorsCursor : 0, notBefore: state.errorsWindowAt, legacyAfter: legacy, levels: ['erro', 'aviso'], since: { aviso: state.avisosWindowAt }, tagged: ['aviso'], limit: 50 });
        if (!groups.length) { if (Number.isFinite(cursor) && cursor > (state.errorsCursor || 0)) { state.errorsCursor = cursor; await save().catch(() => {}); } break; }
        if (ingest) fatiar(groups).forEach((reports, i) => ingest.guardar('errors', `erros:${cursor}:${i}`, { reports }));
        else {
          const { sessao, ...email } = await errorSender();
          try { await request('POST', '/v1/errors', { auth: false, optionalAuth: sessao, body: { installId: state.installId, version, platform, ...email, reports: groups } }); }
          catch (error) { state.errorsProblem = { at: now(), message: String(error?.message || error).slice(0, 160) }; await save().catch(() => {}); throw error; }
          state.lastErrorsSentAt = now();
          state.errorsProblem = null;
        }
        sent += groups.length;
        state.errorsCursor = cursor;
        await save();
        if (!more) break;
      }
      return { sent };
    })().finally(() => inflight.delete('errors'));
    inflight.set('errors', run);
    return run;
  }

  /**
   * Um resumo por dia. O dia completo sai depois que acaba (assim chegam as contagens do dia inteiro) e não vai de
   * novo; dias com mais de 6 dias ficam de fora. `partial`: o resumo de HOJE, ainda aberto (no máximo a cada 2 h),
   * para quem usa o app só um dia também aparecer; o completo, quando o dia acabar, substitui o parcial no servidor
   * (mesma chave instalação+dia). Dia no futuro (relógio do PC adiantado) não vira "hoje": espera o dia chegar.
   */
  function sendTelemetry(data, day = dayOf(now()), { partial = false } = {}) {
    const key = `tel:${day}:${partial ? 'p' : 'f'}`;
    if (inflight.has(key)) return inflight.get(key);
    const run = (async () => {
      await load();
      if (!state.telemetry || !base) return { skipped: true };
      const today = dayOf(now());
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day))) return { skipped: true, invalid: true };
      if (day > today) return { skipped: true, future: true };
      if (day < dayOf(now() - 6 * 86400000)) return { skipped: true, old: true };
      const sent = state.telemetryDays && typeof state.telemetryDays === 'object' ? state.telemetryDays : {};
      if (sent[day] || (!state.telemetryDays && state.lastTelemetryDay === day)) return { skipped: true, already: true };
      if (partial) {
        if (day !== today) return { skipped: true, invalid: true };
        if (Number.isFinite(state.lastPartialAt) && now() - state.lastPartialAt < PARTIAL_EVERY_MS && state.lastPartialDay === day) return { skipped: true, throttled: true };
      }
      if (ingest) ingest.guardar('telemetry', `dia:${day}`, { day, partial: partial || undefined, data });
      else try { await request('POST', '/v1/telemetry', { auth: false, body: { installId: state.installId, version, platform, day, partial: partial || undefined, data } }); }
      catch (error) { state.telemetryProblem = { at: now(), day, status: error.status || null, message: String(error?.message || error).slice(0, 160) }; await save().catch(() => {}); throw error; }
      if (!ingest) { state.telemetryProblem = null; state.lastTelemetryAt = now(); }
      if (partial) { state.lastPartialAt = now(); state.lastPartialDay = day; }
      else {
        sent[day] = now();
        state.telemetryDays = Object.fromEntries(Object.entries(sent).sort((a, b) => a[0].localeCompare(b[0])).slice(-14));
        if (!state.lastTelemetryDay || day > state.lastTelemetryDay) state.lastTelemetryDay = day;
      }
      await save().catch(() => {});
      return partial ? { sent: true, partial: true } : { sent: true };
    })().finally(() => inflight.delete(key));
    inflight.set(key, run);
    return run;
  }

  const { sendOptout, sendPulse, pcCode } = createContagem({ load, save, request, ingest, base, inflight, version, platform, now, machineId, state: () => state });

  async function adminLink() { await load(); return request('POST', '/v1/admin/link'); }

  /**
   * Confere no servidor se esta conta está na equipe do painel do criador (o papel pode mudar depois do login: o dono
   * adiciona ou tira a pessoa). No máximo a cada 10 min; sem conexão, fica o que já se sabia. Devolve true se mudou.
   */
  let roleCheckedAt = 0;
  async function refreshRole() {
    await load();
    if (!base || !token() || now() - roleCheckedAt < ROLE_CHECK_MS) return false;
    roleCheckedAt = now();
    let data;
    try { data = await request('GET', '/v1/me'); } catch { return false; }
    const admin = data?.admin === true;
    if (!state.session || state.session.admin === admin) return false;
    state.session.admin = admin;
    await save().catch(() => {});
    return true;
  }

  /** Para o Sync 2.0 (electron/sync/transport-server.cjs): endereço, sessão e o código deste PC. */
  async function credentials() { await load(); return { base, token: state.sync ? token() : null, deviceId: state.deviceId, version }; }

  /**
   * Biblioteca Global de Métodos de Teste (0.11.17, itens 30 e 31): pedidos anônimos, só nas rotas dela. O código do PC
   * nunca vai cru: vai um resumo dele separado do da telemetria (não dá para cruzar um com o outro).
   */
  async function testLibrary(method, route, body) {
    if (!/^\/v1\/test-library(?:\/vote)?(?:\?[\w=&%.|-]{0,200})?$/.test(String(route))) throw new Error('Rota fora da biblioteca de métodos.');
    return request(method, route, { body, auth: false });
  }
  async function testLibraryVoter() { await load(); return crypto.createHash('sha256').update(`biblioteca|${state.installId}`).digest('base64url').slice(0, 32); }

  /** Como os drivers instalados pelo Nexo se saíram (0.11.21): anônimo, com um código só desta lista. */
  async function driversMesh(relatos) {
    await load();
    const voter = crypto.createHash('sha256').update(`drivers|${state.installId}`).digest('base64url').slice(0, 32);
    return request('POST', '/v1/drivers-mesh', { body: { voter, relatos }, auth: false });
  }
  return { driversMesh, status, setOptions, connect, disconnect, deleteRemote, push, devices, pull, forget, sendErrors, sendTelemetry, sendPulse, pcCode, adminLink, refreshRole, credentials, testLibrary, testLibraryVoter, ingest, get configured() { return Boolean(base); } };
}

module.exports = { createCloud, fitTelemetry, pcCodeFrom, DEFAULTS, TELEMETRY_BUDGET };
