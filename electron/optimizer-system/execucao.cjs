/*
 * Execução do plano: parte de electron/optimizer-system.cjs (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
const { deRegistros } = require('../snapshots/registro.cjs');
const { t } = require('../../src/i18n.js');

module.exports = function instalar(ctx) {
  const {
    Actions, asList, clean, copiar, elevate, interpretRestore, nextId, now, powerPlans, readGameState, readNics, readPower,
    readStartup, regAddBinary, regDelete, regKey, run, setPowerPlan, systemScan
  } = ctx;
  /**
   * Prepara (lê o valor anterior e valida) cada mudança. HKCU e plano vão direto; o resto num lote elevado só.
   * `revert` usa o `before` guardado em cada registro.
   */
  async function execute(items, { restorePoint = false, revert = false, game = null } = {}) {
    const records = [];
    const direct = [];
    const elevated = [];
    const scanList = [];
    const needs = (kind) => items.some((item) => item.kind === kind);
    const startupNow = !revert && needs('startup') ? await readStartup() : [];
    const scanNow = !revert && needs('scan') ? await systemScan.scan() : null;
    const nicsNow = !revert && needs('nic') ? await readNics() : [];
    const power = !revert && (needs('power-plan') || needs('power-mode')) ? await readPower() : null;
    const gameState = !revert && game && (needs('gpu-pref') || needs('priority') || needs('qos')) ? await readGameState(game) : null;
    const fail = (item, error) => records.push({ id: item.id || nextId(), stepId: item.stepId, kind: item.kind, ok: false, error: clean(error, 160) });

    for (const item of items) {
      const id = revert ? item.id : nextId();
      const record = { id, stepId: item.stepId, kind: item.kind, target: null, before: null, after: null };
      try {
        if (item.kind === 'scan') {
          const tweakValues = revert ? item.before : item.values;
          const tweakId = revert ? item.target.id : item.id;
          const current = scanNow?.items?.find((entry) => entry.id === tweakId);
          if (!revert && !current?.available) throw new Error(t('system.otimizador.naoExisteNestePc'));
          record.target = { id: tweakId };
          record.before = revert ? item.after : current.values;
          record.after = tweakValues;
          scanList.push({ record, change: { id: tweakId, values: tweakValues, ...(revert ? { revert: true } : {}) } });
          continue;
        }
        if (item.kind === 'startup') {
          const target = revert ? item.target : { source: item.source, name: item.name };
          Actions.validStartupTarget(target);
          let before = item.before;
          if (!revert) {
            const found = startupNow.find((entry) => entry.source === target.source && entry.name === target.name);
            if (!found) throw new Error(t('system.otimizador.naoEstaMaisInicio'));
            if (!found.enabled) throw new Error(t('system.otimizador.jaEstavaDesligado'));
            before = target.source === 'packaged' ? found.state : found.approved;
          }
          const value = revert ? item.before : target.source === 'packaged' ? 1 : Actions.disabledBytes(now());
          const change = Actions.validateChange({ id, kind: 'startup', source: target.source, name: target.name, value, revert });
          Object.assign(record, { target, before: revert ? item.after : before, after: value });
          (Actions.needsElevation(change) ? elevated : direct).push({ record, change });
          continue;
        }
        if (item.kind === 'gpu-pref') {
          const exe = Actions.validExePath(revert ? item.target.exe : item.exe);
          const before = revert ? item.before : gameState?.gpu ?? null;
          const value = revert ? item.before : Actions.gpuPreferenceValue(before);
          const change = Actions.validateChange({ id, kind: 'gpu-pref', exe, value, revert });
          Object.assign(record, { target: { exe }, before: revert ? item.after : before, after: value });
          direct.push({ record, change });
          continue;
        }
        if (item.kind === 'priority') {
          const exe = Actions.validExeName(revert ? item.target.exe : item.exe);
          const before = revert ? item.before : gameState?.priority ?? null;
          const value = revert ? item.before : Actions.PRIORITY_HIGH;
          const change = Actions.validateChange({ id, kind: 'priority', exe, value, revert });
          Object.assign(record, { target: { exe }, before: revert ? item.after : before, after: value });
          elevated.push({ record, change });
          continue;
        }
        if (item.kind === 'qos') {
          if (!revert && gameState?.alheia) throw new Error(t('system.otimizador.redeComRegrasDeOutros'));
          const exe = Actions.validExeName(revert ? item.target.exe : item.exe);
          const before = revert ? item.before : { on: gameState?.qos === true, nla: gameState?.nla ?? null };
          const change = Actions.validateChange(revert ? { id, kind: 'qos', exe, on: before.on, nla: before.nla, revert } : { id, kind: 'qos', exe, on: true, nla: before.nla });
          Object.assign(record, { target: { exe }, before: revert ? item.after : before, after: revert ? before : { on: true, nla: '1' } });
          elevated.push({ record, change });
          continue;
        }
        if (item.kind === 'nic') {
          const target = revert ? item.target : { guid: item.guid, keyword: item.keyword };
          const tweak = Actions.NIC_BY_KEYWORD.get(target.keyword);
          let before = item.before;
          if (!revert) {
            const nic = nicsNow.find((entry) => entry.guid.toLowerCase() === String(target.guid).toLowerCase());
            const prop = nic?.props.find((entry) => entry.keyword === target.keyword);
            if (!prop) throw new Error(t('system.otimizador.placaNaoOfereceEssaOpcao'));
            before = prop.value;
          }
          const value = revert ? item.before : tweak?.target;
          const change = Actions.validateChange({ id, kind: 'nic', guid: target.guid, keyword: target.keyword, value, revert });
          Object.assign(record, { target, before: revert ? item.after : before, after: value });
          elevated.push({ record, change });
          continue;
        }
        if (item.kind === 'pagefile') {
          const value = revert ? item.before : true;
          const change = Actions.validateChange({ id, kind: 'pagefile', auto: value, revert });
          Object.assign(record, { target: {}, before: revert ? item.after : false, after: value });
          elevated.push({ record, change });
          continue;
        }
        if (item.kind === 'compressao') {
          const ligada = revert ? item.before : true;
          const change = Actions.validateChange({ id, kind: 'compressao', ligada, revert });
          Object.assign(record, { target: {}, before: revert ? item.after : false, after: ligada });
          elevated.push({ record, change });
          continue;
        }
        if (item.kind === 'irq') {
          const target = revert ? item.target : { device: item.device, what: item.what };
          const change = Actions.validateChange({ id, kind: 'irq', ...target, back: item.before, revert });
          Object.assign(record, { target, before: null, after: revert ? item.before : true }); // o valor de antes quem lê é o serviço
          elevated.push({ record, change });
          continue;
        }
        if (item.kind === 'power-plan') {
          const guid = String(revert ? item.before : item.guid || '').toLowerCase();
          if (!/^[0-9a-f-]{36}$/.test(guid)) throw new Error(t('system.otimizador.planoInvalido'));
          const plans = await powerPlans();
          if (!plans.some((plan) => plan.guid === guid)) throw new Error(t('system.otimizador.essePlanoNaoExisteNeste'));
          Object.assign(record, { target: {}, before: revert ? item.after : power?.active || null, after: guid });
          direct.push({ record, change: { kind: 'power-plan', guid } });
          continue;
        }
        if (item.kind === 'power-mode') {
          const guid = String(revert ? item.before : item.guid || '').toLowerCase();
          if (!Actions.POWER_MODES[guid]) throw new Error(t('system.otimizador.modoEnergiaInvalido'));
          Object.assign(record, { target: {}, before: revert ? item.after : power?.overlayAc || null, after: guid });
          direct.push({ record, change: { kind: 'power-mode', guid } });
          continue;
        }
        throw new Error(t('system.otimizador.tipoAjusteDesconhecido'));
      } catch (error) { fail({ ...item, id }, error.message || error); }
    }

    /* 0) A cópia rápida do que vai mudar, para o caso de o Diário não poder ajudar. */
    const preparados = [...direct, ...elevated, ...scanList].map((entry) => entry.record);
    const guardarCopia = async () => copiar({ origem: revert ? 'desfazer' : 'otimizador', ...deRegistros(preparados, { reler: revert }), plano: preparados.some((r) => r.kind.startsWith('power-')) });
    if (preparados.length) await guardarCopia().catch(() => null); // sem cópia a mudança segue: o valor anterior vai para o Diário

    /* 1) Sem administrador: HKCU, plano de energia e a parte HKCU/plano do Raio-X. */
    for (const { record, change } of direct) {
      let outcome = { code: 1 };
      try {
        if (change.kind === 'startup' && change.source === 'packaged') {
          const key = Actions.packagedKey(change.name);
          outcome = change.value === null ? await regDelete(key, 'State') : await run('reg', ['add', regKey(key), '/v', 'State', '/t', 'REG_DWORD', '/d', String(change.value), '/f']);
        } else if (change.kind === 'startup') {
          const key = Actions.approvedKey(change.source);
          outcome = change.value === null ? await regDelete(key, change.name) : await regAddBinary(key, change.name, change.value);
        } else if (change.kind === 'gpu-pref') {
          outcome = change.value === null ? await regDelete(Actions.GPU_PREFS_KEY, change.exe) : await run('reg', ['add', Actions.GPU_PREFS_KEY, '/v', change.exe, '/t', 'REG_SZ', '/d', change.value, '/f']);
        } else if (change.kind === 'power-plan') {
          await setPowerPlan(change.guid); outcome = { code: 0 };
        } else if (change.kind === 'power-mode') {
          outcome = await run('powercfg', ['/overlaysetactive', change.guid]);
          const after = await readPower();
          if (after?.overlayAc !== change.guid) outcome = { code: 1, stderr: t('system.otimizador.windowsNaoAceitouTrocarModo') };
        }
      } catch (error) { outcome = { code: 1, stderr: error.message }; }
      const ok = outcome.code === 0;
      records.push({ ...record, ok, error: ok ? null : clean(outcome.stderr || t('system.otimizador.windowsRecusou'), 160) });
    }
    let deferred = [];
    if (scanList.length) {
      try {
        const outcome = await systemScan.apply(scanList.map((entry) => entry.change), { deferElevation: true });
        const failed = new Set(outcome.failed || []);
        deferred = outcome.deferred || [];
        const deferredIds = new Set(deferred.map((change) => change.id));
        for (const { record } of scanList) if (!deferredIds.has(record.target.id)) records.push({ ...record, ok: !failed.has(record.target.id), error: failed.has(record.target.id) ? t('system.otimizador.windowsRecusou') : null });
      } catch (error) {
        for (const { record } of scanList) records.push({ ...record, ok: false, error: clean(error.message, 160) });
        deferred = [];
      }
    }

    /* 2) Com administrador: um lote só (com o ponto de restauração junto, quando pedido). */
    let restore = null;
    let declined = false;
    if (elevated.length || deferred.length || restorePoint) {
      let answer = null;
      try { answer = await elevate('optimizer-batch', { restorePoint, description: t('system.otimizador.nexoAntesOtimizar'), changes: elevated.map((entry) => entry.change), registry: deferred }); }
      catch (error) { answer = { result: { ok: false, note: error.message, failed: [], done: [] } }; }
      declined = Boolean(answer?.declined);
      const result = answer?.result || null;
      const failed = new Set(asList(result?.failed).map(String));
      const done = new Set(asList(result?.done).map(String));
      restore = restorePoint ? interpretRestore(result?.restore, declined && !result?.restore) : null;
      for (const { record, change } of elevated) {
        const ok = Boolean(result?.ok) && done.has(change.id) && !failed.has(change.id);
        if (ok && change.kind === 'irq' && !revert) record.before = result.backups?.[change.id];
        records.push({ ...record, ok, error: ok ? null : change.kind === 'irq' ? t('system.otimizador.placaSoComServico') : declined ? t('system.otimizador.semPermissaoWindows') : t('system.otimizador.windowsRecusou') });
      }
      for (const change of deferred) {
        const entry = scanList.find((item) => item.record.target.id === change.id);
        if (!entry) continue;
        const ok = Boolean(result?.ok) && !failed.has(change.id);
        records.push({ ...entry.record, ok, error: ok ? null : declined ? t('system.otimizador.semPermissaoWindows') : t('system.otimizador.windowsRecusou') });
      }
      // Ajuste misto (HKCU + HKLM) que ficou pela metade porque a permissão foi recusada: a parte HKCU volta.
      const half = deferred.filter((change) => !(Boolean(result?.ok) && !failed.has(change.id)));
      if (half.length && !revert) {
        const undo = half.map((change) => scanList.find((item) => item.record.target.id === change.id)).filter(Boolean).map((entry) => ({ id: entry.record.target.id, values: entry.record.before, revert: true }));
        if (undo.length) await systemScan.apply(undo, { deferElevation: true }).catch(() => null);
      }
    }
    return { records, restore, declined };
  }
  Object.assign(ctx, { execute });
};
