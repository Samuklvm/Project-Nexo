/*
 * Sync 2.0 pela interface (fatia 17.3, item 19): o painel transparente do sync com cofre. O desenho mora em
 * src/view-sync2/painel.js; aqui ficam os cliques e o ciclo automático da tela (a cada 5 min ela manda as partes dela
 * e aplica o que veio dos outros PCs; o processo principal cuida de memória, Conversa, contas e LAN).
 */
(function () {
  const bridge = typeof desktopBridge === 'undefined' ? null : desktopBridge;
  if (!bridge?.sync2Status) return;
  const P = window.NexoPartes?.['view-sync2/painel']?.();
  if (!P) return;
  const { t, errorText } = P;
  const body = () => document.getElementById('sync2-body');
  const state = { status: null, devices: null, mode: null, words: null, persistent: true, code: null, approval: null, joinError: null, busy: false };
  const toast = (message) => (typeof showToast === 'function' ? showToast(message) : null);
  const failed = (answer) => (answer && answer.error ? answer.error : null);
  const lang = () => (String(window.NexoI18n?.locale || 'pt-BR').startsWith('pt') ? 'pt' : 'en');

  async function load() {
    const status = await bridge.sync2Status();
    if (failed(status)) { state.status = null; render(failed(status)); return; }
    state.status = status;
    state.devices = null;
    if (status.unlocked && status.transporte === 'servidor') {
      const devices = await bridge.sync2Devices();
      if (!failed(devices)) state.devices = devices;
    }
    render();
  }
  function render(error) {
    const el = body();
    if (!el) return;
    if (error) { el.innerHTML = `<p class="s2-error">${escapeHtml(t('settings.sync2.unavailable', { message: errorText(error) }))}</p>`; return; }
    const s = state.status;
    if (!s) { el.innerHTML = `<p class="muted">${escapeHtml(t('settings.sync2.loading'))}</p>`; return; }
    if (state.words) el.innerHTML = P.words(state.words, state.persistent);
    else if (state.mode === 'join') el.innerHTML = P.joinForm(state.joinError);
    else if (state.mode === 'code') el.innerHTML = P.waiting(state.code, state.approval);
    else if (!s.unlocked) el.innerHTML = P.none();
    else el.innerHTML = P.panel(s, state.devices);
    el.setAttribute('aria-busy', state.busy ? 'true' : 'false');
  }
  /** Um ciclo: a tela manda as partes dela e aplica o que voltou junto de todos os PCs. */
  async function runNow({ quiet = true } = {}) {
    const sections = window.NexoSyncSections?.collect?.() || null;
    const answer = await bridge.sync2Run(sections);
    if (failed(answer)) { if (!quiet) toast(t('settings.sync2.failed', { message: errorText(failed(answer)) })); return; }
    if (answer?.merged) window.NexoSyncSections?.apply?.(answer.merged);
    const result = answer?.result || {};
    if (!quiet) {
      if (result.ok) toast(t('settings.sync2.ran', { sent: result.push?.sent || 0, applied: (result.pull?.applied || 0) + (result.vault?.applied || 0) }));
      else if (!result.skipped) toast(t('settings.sync2.failed', { message: result.offline ? t('settings.sync2.err.offline') : result.error }));
    }
  }

  const ACTIONS = {
    async create() {
      const answer = await bridge.sync2CreateVault(lang());
      if (failed(answer)) return toast(errorText(failed(answer)));
      state.words = answer.words; state.persistent = answer.persistent !== false;
      return runNow();
    },
    'join-open': () => { state.mode = 'join'; state.joinError = null; },
    cancel: () => { state.mode = null; state.code = null; state.joinError = null; },
    async request() {
      const answer = await bridge.sync2RequestJoin();
      if (failed(answer)) return toast(errorText(failed(answer)));
      state.mode = 'code'; state.code = answer.code; state.approval = null;
      return null;
    },
    async check() {
      const answer = await bridge.sync2CheckApproval();
      if (failed(answer)) return toast(errorText(failed(answer)));
      state.approval = answer.status;
      if (answer.status === 'aprovado') { state.mode = null; await runNow({ quiet: false }); }
      return null;
    },
    'words-done': () => { state.words = null; },
    async 'words-show'() {
      const answer = await bridge.sync2Phrase(lang());
      if (failed(answer)) return toast(errorText(failed(answer)));
      state.words = answer; return null;
    },
    run: () => runNow({ quiet: false }),
    async verify() {
      const answer = await bridge.sync2Verify();
      if (failed(answer)) toast(errorText(failed(answer)));
    },
    async approve(button) {
      const device = state.devices?.devices?.find((d) => d.deviceId === button.dataset.id);
      if (!device) return;
      const ok = await Nexo.confirm({ title: t('settings.sync2.devices.approveTitle', { name: device.name || 'PC' }), body: t('settings.sync2.devices.approveBody', { code: device.code || '------' }), confirmLabel: t('settings.sync2.devices.approve') });
      if (!ok) return;
      const answer = await bridge.sync2Approve(device.deviceId, device.publicKey);
      if (failed(answer)) toast(errorText(failed(answer)));
    },
    async revoke(button) {
      const device = state.devices?.devices?.find((d) => d.deviceId === button.dataset.id);
      if (!device) return;
      const ok = await Nexo.confirm({ title: t('settings.sync2.devices.revokeTitle', { name: device.name || 'PC' }), body: t('settings.sync2.devices.revokeBody'), confirmLabel: t('settings.sync2.devices.revoke'), tone: 'danger' });
      if (!ok) return;
      const answer = await bridge.sync2Revoke(device.deviceId);
      if (failed(answer)) toast(errorText(failed(answer)));
    },
    async via(button) {
      const answer = await bridge.sync2Transport(button.dataset.kind);
      if (failed(answer)) toast(errorText(failed(answer)));
    },
    async disconnect(button) { await bridge.sync2DisconnectDrive(button.dataset.kind); },
    async 'seed-export'() {
      const password = document.getElementById('s2-seed-pass')?.value || '';
      if (password.length < 8) return toast(t('settings.sync2.err.senhaCurta'));
      const answer = await bridge.sync2SeedExport({ password, withVault: document.getElementById('s2-seed-vault')?.checked === true });
      if (failed(answer)) return toast(errorText(failed(answer)));
      if (answer?.ok) toast(t('settings.sync2.seed.exported', { size: `${Math.max(1, Math.round(answer.bytes / 1024))} KB` }));
      return null;
    },
    async 'seed-import'() {
      const password = document.getElementById('s2-seed-pass')?.value || window.prompt?.(t('settings.sync2.seed.password')) || '';
      if (password.length < 8) return toast(t('settings.sync2.err.senhaCurta'));
      const answer = await bridge.sync2SeedImport({ password });
      if (failed(answer)) return toast(errorText(failed(answer)));
      if (answer?.ok) { if (answer.merged) window.NexoSyncSections?.apply?.(answer.merged); toast(t('settings.sync2.seed.imported', { count: answer.applied || 0 })); }
      return null;
    }
  };

  async function act(name, button) {
    if (state.busy || !ACTIONS[name]) return;
    state.busy = true; render();
    try { await ACTIONS[name](button); } catch (error) { toast(String(error?.message || error)); }
    state.busy = false;
    await load().catch(() => render());
  }

  function wire() {
    const el = body();
    if (!el || el.dataset.wired) return;
    el.dataset.wired = '1';
    el.addEventListener('click', (event) => {
      const button = event.target.closest('[data-s2]');
      if (button && el.contains(button)) void act(button.dataset.s2, button);
    });
    el.addEventListener('change', async (event) => {
      const input = event.target;
      if (input.matches('[data-s2-cat]')) { await bridge.sync2Categories({ [input.dataset.s2Cat]: input.checked }); await load(); }
      else if (input.matches('[data-s2-lan]')) { const answer = await bridge.sync2Lan(input.checked); if (failed(answer)) toast(errorText(failed(answer))); await load(); }
    });
    el.addEventListener('submit', async (event) => {
      if (!event.target.matches('[data-s2-form="join"]')) return;
      event.preventDefault();
      const words = document.getElementById('s2-words')?.value || '';
      state.busy = true; render();
      const answer = await bridge.sync2JoinPhrase(words);
      state.busy = false;
      if (failed(answer)) { state.joinError = failed(answer); render(); return; }
      state.mode = null; state.joinError = null;
      await runNow({ quiet: false });
      await load();
    });
  }

  wire();
  load().catch((error) => render({ message: String(error?.message || error) }));
  // Com o cofre aberto, a tela manda as partes dela de 5 em 5 min (o processo principal roda o resto sozinho).
  setInterval(() => { if (state.status?.unlocked && !state.busy) runNow().then(load).catch(() => {}); }, 5 * 60 * 1000);
})();
