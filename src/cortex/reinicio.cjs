/*
 * Teste com reinício preparado pelo Cortex (0.11.15, itens 2 a 5 do plano): serviços, rede e placa de vídeo, que só
 * valem depois de reiniciar. O Cortex escolhe O QUE testar e confere a guarda pré-voo; quem começa é a pessoa, na
 * frente do PC (decisão do Samuel em 08/12/2026: teste com reinício só com a pessoa presente). Puro: sem sistema.
 *
 * Regras de escolha:
 *  - um grupo por teste (o teste com reinício mede o conjunto todo: grupos misturados não diriam quem ganhou),
 *    alternando serviços → rede → placa de vídeo;
 *  - até 4 ajustes, nunca um já testado com reinício (o histórico do teste), dentro do risco liberado;
 *  - serviços só de "Automático" para "Manual": o serviço ainda abre quando algum programa pede (desativar poderia
 *    tirar o Bluetooth ou a impressora do ar durante os dias do teste);
 *  - o resto: a opção marcada como recomendada no Raio-X; sem ela, a primeira alternativa diferente do valor atual;
 *  - evidência "efeito medido" primeiro, "quase mito" por último.
 */
const { t } = require('../i18n.js');

const RISKS = ['baixo', 'moderado', 'alto'];
const EVIDENCE_ORDER = { medido: 0, varia: 1, controverso: 2, mito: 3 };
const VIDEO = ['hags', 'mpo'];
const GROUPS = {
  servicos: { get label() { return t('system.reinicio.servicos'); }, match: (item) => item.group === 'servicos' },
  rede: { get label() { return t('system.reinicio.rede'); }, match: (item) => item.group === 'rede' },
  video: { get label() { return t('system.reinicio.video'); }, match: (item) => VIDEO.includes(item.id) }
};
const ORDER = ['servicos', 'rede', 'video'];
const MAX_CHANGES = 4;
// No Windows 11, a compressão de memória roda dentro do SysMain: testar sem ele deixaria o PC pior durante dias.
const NUNCA = new Set(['sysmain']);
const MANUAL = 3;
const AUTOMATICO = 2;

const same = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, index) => value === b[index]);

/** A opção B de um ajuste (ou null: não há um passo seguro a testar a partir do valor atual). */
function optionFor(item) {
  const options = Array.isArray(item?.options) && !NUNCA.has(item.id) ? item.options : [];
  if (item.group === 'servicos') {
    if (!same(item.values, [AUTOMATICO])) return null;
    return options.find((option) => same(option.values, [MANUAL])) || null;
  }
  const differs = (option) => !same(option.values, item.values);
  return options.find((option) => option.kind === 'recomendado' && differs(option)) || options.find((option) => option.kind === 'alternativa' && differs(option)) || null;
}

/**
 * Escolhe o próximo teste. items: leitura do Raio-X (scan().items); tested: ids já testados com reinício;
 * last: o grupo do último teste preparado (para alternar). -> { group, label, changes } | null
 */
function pick(items, { tested = [], maxRisk = 'moderado', last = null, max = MAX_CHANGES } = {}) {
  const done = new Set(tested);
  const limit = RISKS.indexOf(maxRisk) >= 0 ? RISKS.indexOf(maxRisk) : 1;
  const start = ORDER.includes(last) ? (ORDER.indexOf(last) + 1) % ORDER.length : 0;
  for (let i = 0; i < ORDER.length; i += 1) {
    const group = ORDER[(start + i) % ORDER.length];
    const changes = (Array.isArray(items) ? items : [])
      .filter((item) => item && item.available && item.reboot === 'reiniciar' && GROUPS[group].match(item) && !done.has(item.id) && RISKS.indexOf(item.risk) >= 0 && RISKS.indexOf(item.risk) <= limit)
      .map((item) => ({ item, option: optionFor(item) }))
      .filter(({ option }) => option)
      .sort((a, b) => (EVIDENCE_ORDER[a.item.evidence] ?? 9) - (EVIDENCE_ORDER[b.item.evidence] ?? 9) || RISKS.indexOf(a.item.risk) - RISKS.indexOf(b.item.risk) || a.item.id.localeCompare(b.item.id))
      .slice(0, Math.max(1, Math.min(MAX_CHANGES, max)))
      .map(({ item, option }) => ({ id: item.id, label: item.label, before: item.values, after: option.values, beforeLabel: item.current, afterLabel: option.label, reboot: item.reboot, admin: Boolean(item.admin), risk: item.risk }));
    if (changes.length) return { group, label: GROUPS[group].label, changes };
  }
  return null;
}

/** Ids já testados com reinício (do histórico do teste e do teste em andamento). */
function testedIds(history = [], current = null) {
  const out = new Set();
  for (const state of [...(Array.isArray(history) ? history : []), current].filter(Boolean)) for (const change of Array.isArray(state.changes) ? state.changes : []) if (change && change.id) out.add(String(change.id));
  return [...out];
}

module.exports = { pick, optionFor, testedIds, GROUPS, ORDER, VIDEO, MAX_CHANGES };
