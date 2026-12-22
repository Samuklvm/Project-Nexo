/*
 * Chaves e nomes seguros: parte de electron/system-scan.cjs (dividido pela guarda de tamanho, 0.11.17).
 * O arquivo principal junta as partes.
 */
const { t } = require('../../src/i18n.js');

const DWORD_MAX = 0xffffffff;
const HIVES = { HKCU: 'HKCU', HKLM: 'HKLM', POWER: 'POWER' };
const SAFE_KEY = /^[A-Za-z0-9 _\\.\-()]+$/;
const SAFE_NAME = /^[A-Za-z0-9 _\-.]+$/;
const SAFE_STRING = /^[A-Za-z0-9 _.\-=;]{0,200}$/;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_CHANGES = 160;

/** Os grupos, na ordem da tela (o nome de cada um mora na tela: cortex.scan.*). */
const GROUPS = ['jogos', 'agendador', 'energia', 'disco', 'interface', 'entrada', 'memoria', 'navegadores', 'rede', 'plano', 'servicos'];

/**
 * Os textos do catálogo moram em locales (system.scan.item.<id>.nome e .explica, system.scan.op.<k>) e nascem na hora
 * em que alguém lê, no idioma ativo. Opção só com número ("50 ms") fica escrita no próprio catálogo, em `label`.
 */
const lido = (alvo, campo, chave) => Object.defineProperty(alvo, campo, { enumerable: true, get: () => t(chave) });
function comTextos(tweaks) {
  for (const tweak of tweaks) {
    lido(tweak, 'label', `system.scan.item.${tweak.id}.nome`);
    lido(tweak, 'what', `system.scan.item.${tweak.id}.explica`);
    for (const option of tweak.options) if (option.k) lido(option, 'label', `system.scan.op.${option.k}`);
  }
  return tweaks;
}

/** def: o valor que o Windows usa quando a entrada não existe (para reconhecer o padrão). */
const e = (hive, key, name, type = 'dword', def = null) => ({ hive, key, name, type, def });
/** Configuração do plano de energia ATIVO (powercfg /setacvalueindex scheme_current), sem permissão especial. */
const pw = (sub, setting) => ({ hive: 'POWER', kind: 'power', sub, setting, key: `${sub}\\${setting}`, name: setting, type: 'dword', def: null });
/**
 * Serviço do Windows (valor Start: 2 automático, 3 manual, 4 desativado). Só aparece se existir no PC.
 * O padrão (def) é o de uma instalação limpa do Windows 11.
 */
function svc(name, def, { risk = 'moderado', evidence = 'varia', id = null } = {}) {
  const base = [[2, 'automatico'], [3, 'manualServico'], [4, 'desativado']];
  return {
    id: id || `svc-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, group: 'servicos', risk, evidence, reboot: 'reiniciar', requiresExisting: true,
    entries: [e('HKLM', `SYSTEM\\CurrentControlSet\\Services\\${name}`, 'Start', 'dword', def)],
    options: base.map(([value, k]) => (value === def ? { values: [value], k: `${k}Padrao`, kind: 'padrao' } : { values: [value], k, kind: 'alternativa' }))
  };
}
const MMCSS = 'SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile';

module.exports = {
  DWORD_MAX, GROUPS, GUID, HIVES, MAX_CHANGES, MMCSS, SAFE_KEY, SAFE_NAME, SAFE_STRING, comTextos, e, pw, svc
};
