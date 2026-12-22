/*
 * Laboratório profundo (0.11.15, fase 4 adiantada): os ajustes do registro do Raio-X viram braços do laboratório
 * do Cortex, medidos com o mesmo A/B/B/A, as mesmas guardas e a mesma volta ao original do plano de energia.
 *
 * Regras:
 *  - só o catálogo FECHADO do Raio-X (electron/system-scan.cjs), só o que vale na hora (reboot: 'nao') e nada do plano
 *    de energia ativo (o laboratório já tem os ajustes do plano, num clone). Cada valor do braço é o índice de uma
 *    opção do catálogo; nada é montado a partir do que vem de fora;
 *  - HKCU grava sem permissão; HKLM só com o Nexo já como administrador (o Windows não pergunta nada) ou com a pessoa
 *    na frente do PC (`present`). A mesma regra da Saúde: o Nexo nunca abre o UAC com o PC desacompanhado;
 *  - o valor de antes de cada ajuste tocado vai para uma trava (deep-lock.json) ANTES da primeira gravação e volta no
 *    fim, aconteça o que acontecer; se a volta falhar, a trava fica para a recuperação na próxima abertura;
 *  - adotar (modo extremo "sozinho") mantém os ajustes do registro que ganharam na confirmação e devolve o valor de
 *    antes de cada um, para o Diário reverter em um clique (como o Raio-X).
 */
const Scan = require('./system-scan.cjs');
const { t } = require('../src/i18n.js');

const TWEAK = new Map(Scan.TWEAKS.map((tweak) => [tweak.id, tweak]));
/** Testes do laboratório que enxergam cada grupo do Raio-X (sem teste que enxergue, o braço não entra). */
const AFFECTS = {
  jogos: ['frames', 'latency', 'burst'], agendador: ['burst', 'frames', 'latency', 'single'], interface: ['frames', 'latency', 'burst'], entrada: ['latency'],
  memoria: ['burst', 'memory', 'disk'], navegadores: ['burst', 'memory'], rede: ['network', 'latency'], disco: ['disk']
};
const GROUPS = { registro: { get label() { return t('system.deepLab.registro'); }, get hint() { return t('system.deepLab.registroDica'); } } };
const EVIDENCE_PRIOR = { medido: 2, varia: 1, controverso: 1, mito: 0 };
const PERSONALIZADO = 99; // o valor atual não bate com nenhuma opção do catálogo: volta pelo valor bruto guardado

const knobIdOf = (tweakId) => `rx-${tweakId}`;
const sameValues = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, index) => value === b[index]);

/** Os braços do laboratório profundo: um por ajuste do Raio-X que vale na hora (fora o plano de energia ativo). */
function deepKnobs() {
  return Scan.TWEAKS.filter((tweak) => tweak.reboot === 'nao' && !tweak.entries.some((entry) => entry.kind === 'power') && tweak.options.length >= 2 && tweak.options.length <= 100 && AFFECTS[tweak.group])
    .map((tweak) => ({
      id: knobIdOf(tweak.id), tweak: tweak.id, group: 'registro', kind: 'registro', origin: tweak.group, get label() { return tweak.label; }, get what() { return tweak.what; }, risk: tweak.risk,
      novelty: tweak.evidence === 'mito' ? 'raro' : 'conhecido', evidence: tweak.evidence, admin: tweak.entries.some((entry) => entry.hive === 'HKLM'), reboot: 'nao',
      values: tweak.options.map((_, index) => index), get names() { return Object.fromEntries(tweak.options.map((option, index) => [index, option.label])); }, affects: AFFECTS[tweak.group],
      prior: EVIDENCE_PRIOR[tweak.evidence] ?? 1
    }));
}

/**
 * Embrulha o sistema do laboratório (electron/lab-system.cjs) com os braços do registro. O resto (clone do plano,
 * testes, sensores, guardas) continua o do laboratório.
 * deps: base (o sistema do laboratório), scan ({ scan, apply } do Raio-X), canElevateSilently, present, fs, path, dir.
 */
function createDeepLabSystem({ base, scan, canElevateSilently = async () => false, present = false, fs, path, dir, knobs = deepKnobs() }) {
  const lockFile = path.join(dir, 'deep-lock.json');
  const byKnob = new Map(knobs.map((knob) => [knob.id, knob]));
  let items = new Map();
  let allowAdmin = false;
  let baselineOf = {};
  let powerBaseline = {};
  let touched = {}; // tweakId -> valores brutos de antes (só o que foi gravado nesta sessão)

  const readLock = async () => { try { const lock = JSON.parse(await fs.readFile(lockFile, 'utf8')); return lock && typeof lock.before === 'object' ? lock : null; } catch { return null; } };
  const writeLock = async () => { await fs.mkdir(dir, { recursive: true }); await fs.writeFile(lockFile, JSON.stringify({ at: Date.now(), before: touched }), 'utf8'); };
  const clearLock = () => fs.rm(lockFile, { force: true }).catch(() => {});

  const usable = (knob) => { const item = items.get(knob.tweak); return Boolean(item && item.available && (!knob.admin || allowAdmin)); };
  const currentIndex = (knob) => {
    const tweak = TWEAK.get(knob.tweak);
    const item = items.get(knob.tweak);
    const index = tweak.options.findIndex((option) => sameValues(option.values, item.values));
    if (index >= 0) return index;
    // Valor ausente que o Windows trata como uma das opções: o Raio-X já disse qual (as opções podem vir filtradas).
    const igual = item.currentKind === 'personalizado' ? null : item.options?.[item.atual];
    const mesma = igual ? tweak.options.findIndex((option) => sameValues(option.values, igual.values)) : -1;
    return mesma >= 0 ? mesma : PERSONALIZADO;
  };
  /** Volta valores brutos guardados (revert: aceita o valor anterior, inclusive "não existia"). */
  async function revert(before) {
    const list = Object.entries(before || {}).filter(([id]) => TWEAK.has(id)).map(([id, values]) => ({ id, values, revert: true }));
    if (!list.length) return { ok: true };
    try { const result = await scan.apply(list); return { ok: !(result?.failed?.length) }; } catch { return { ok: false }; }
  }

  const system = {
    ...base,
    async preflight() {
      const pre = await base.preflight();
      if (pre.platform !== 'win32') return pre;
      allowAdmin = Boolean(present) || Boolean(await Promise.resolve(canElevateSilently()).catch(() => false));
      let scanned = null;
      try { scanned = await scan.scan(); } catch { scanned = null; }
      items = new Map((scanned?.items || []).map((item) => [item.id, item]));
      const extra = {};
      for (const knob of knobs) extra[knob.id] = usable(knob) ? { available: true, current: currentIndex(knob) } : { available: false };
      return { ...pre, pending: Boolean(pre.pending) || Boolean(await readLock()), deep: { admin: allowAdmin, knobs: knobs.filter(usable).length }, knobs: { ...(pre.knobs || {}), ...extra } };
    },
    async readConfig() {
      const config = await base.readConfig();
      powerBaseline = { ...config };
      baselineOf = {};
      touched = {};
      for (const knob of knobs) if (usable(knob)) { baselineOf[knob.id] = currentIndex(knob); config[knob.id] = baselineOf[knob.id]; }
      return config;
    },
    async apply(changes) {
      const power = changes.filter((change) => !byKnob.has(change.id));
      const registry = changes.filter((change) => byKnob.has(change.id));
      if (power.length) await base.apply(power);
      if (!registry.length) return;
      const list = [];
      for (const change of registry) {
        const knob = byKnob.get(change.id);
        if (!usable(knob)) throw new Error(t('system.deepLab.foraDoAlcance', { ajuste: knob.label }));
        const tweak = TWEAK.get(knob.tweak);
        if (change.value === baselineOf[change.id]) {
          if (touched[knob.tweak]) list.push({ id: knob.tweak, values: touched[knob.tweak], revert: true });
          continue;
        }
        const option = tweak.options[change.value];
        if (!option || !Number.isInteger(change.value)) throw new Error(t('system.scan.erro.opcao', { ajuste: knob.label }));
        if (!touched[knob.tweak]) { touched[knob.tweak] = [...items.get(knob.tweak).values]; await writeLock(); } // o valor de antes primeiro
        list.push({ id: knob.tweak, values: option.values });
      }
      if (!list.length) return;
      const result = await scan.apply(list);
      if (result?.failed?.length) throw new Error(t(result.declined ? 'system.deepLab.semPermissao' : 'system.deepLab.recusou', { nomes: result.failed.slice(0, 3).map((id) => TWEAK.get(id)?.label || id).join(', ') }));
    },
    async restore() {
      const backed = await revert(touched);
      if (backed.ok) { touched = {}; await clearLock(); }
      const restored = await base.restore().catch(() => ({ ok: false }));
      return { ...restored, ok: backed.ok && restored?.ok !== false, registry: backed.ok };
    },
    /** Mantém a combinação confirmada: o plano ajustado (se algum ajuste do plano ganhou) e os ajustes do registro. */
    async adopt(config) {
      const powerConfig = Object.fromEntries(Object.entries(config || {}).filter(([id]) => !byKnob.has(id)));
      const keep = knobs.filter((knob) => Number.isInteger(config?.[knob.id]) && config[knob.id] !== baselineOf[knob.id] && usable(knob));
      const powerChanged = Object.entries(powerConfig).some(([id, value]) => powerBaseline[id] !== value);
      const adopted = powerChanged ? await base.adopt(powerConfig) : null;
      const registry = [];
      if (keep.length) {
        const list = keep.map((knob) => ({ id: knob.tweak, values: TWEAK.get(knob.tweak).options[config[knob.id]].values }));
        const result = await scan.apply(list);
        const failed = new Set(result?.failed || []);
        for (const knob of keep) {
          if (failed.has(knob.tweak)) continue;
          const tweak = TWEAK.get(knob.tweak);
          const item = items.get(knob.tweak);
          const option = tweak.options[config[knob.id]];
          registry.push({ id: knob.tweak, label: knob.label, risk: knob.risk, admin: knob.admin, before: { id: knob.tweak, values: item.values, label: item.current }, after: { id: knob.tweak, values: option.values, label: option.label, reboot: 'nao' } });
        }
      }
      return { ...(adopted || { name: t('system.deepLab.ajustes'), guid: null, before: null }), registry };
    },
    async hasPendingLock() { return Boolean(await readLock()) || Boolean(await base.hasPendingLock()); },
    /** Na abertura do Nexo: a volta do registro que ficou para trás, depois a do plano de energia. */
    async recover() {
      const lock = await readLock();
      let registry = true;
      if (lock) { registry = (await revert(lock.before)).ok; if (registry) await clearLock(); }
      const result = await base.recover().catch(() => ({ recovered: false }));
      return { ...result, recovered: Boolean(result?.recovered) || Boolean(lock && registry), registry: lock ? registry : null };
    }
  };
  return system;
}

module.exports = { createDeepLabSystem, deepKnobs, knobIdOf, GROUPS, AFFECTS, PERSONALIZADO };
