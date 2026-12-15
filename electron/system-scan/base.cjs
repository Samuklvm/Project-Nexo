/*
 * Chaves e nomes seguros: parte de electron/system-scan.cjs (dividido pela guarda de tamanho, 0.11.17).
 * O arquivo principal junta as partes.
 */

const DWORD_MAX = 0xffffffff;
const HIVES = { HKCU: 'HKCU', HKLM: 'HKLM', POWER: 'POWER' };
const SAFE_KEY = /^[A-Za-z0-9 _\\.\-()]+$/;
const SAFE_NAME = /^[A-Za-z0-9 _\-.]+$/;
const SAFE_STRING = /^[A-Za-z0-9 _.\-=;]{0,200}$/;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_CHANGES = 160;

const GROUPS = {
  jogos: 'Jogos e captura',
  agendador: 'Agendador e prioridades',
  energia: 'Energia',
  disco: 'Disco e arquivos',
  interface: 'Interface',
  entrada: 'Mouse e teclado',
  memoria: 'Memória e sistema',
  navegadores: 'Navegadores e segundo plano',
  rede: 'Rede (TCP/IP)',
  plano: 'Plano de energia ativo (na tomada)',
  servicos: 'Serviços'
};
const EVIDENCE = {
  medido: 'efeito medido',
  varia: 'depende do PC',
  controverso: 'controverso',
  mito: 'quase mito'
};

/** def: o valor que o Windows usa quando a entrada não existe (para reconhecer o padrão). */
const e = (hive, key, name, type = 'dword', def = null) => ({ hive, key, name, type, def });
/** Configuração do plano de energia ATIVO (powercfg /setacvalueindex scheme_current), sem permissão especial. */
const pw = (sub, setting) => ({ hive: 'POWER', kind: 'power', sub, setting, key: `${sub}\\${setting}`, name: setting, type: 'dword', def: null });
/**
 * Serviço do Windows (valor Start: 2 automático, 3 manual, 4 desativado). Só aparece se existir no PC.
 * O padrão (def) é o de uma instalação limpa do Windows 11.
 */
function svc(name, label, what, def, { risk = 'moderado', evidence = 'varia', id = null } = {}) {
  const base = [[2, 'Automático'], [3, 'Manual (abre só quando algum programa pede)'], [4, 'Desativado']];
  return {
    id: id || `svc-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, group: 'servicos', label, risk, evidence, reboot: 'reiniciar', requiresExisting: true, what,
    entries: [e('HKLM', `SYSTEM\\CurrentControlSet\\Services\\${name}`, 'Start', 'dword', def)],
    options: base.map(([value, text]) => (value === def ? { values: [value], label: `${text} (padrão)`, kind: 'padrao' } : { values: [value], label: text, kind: 'alternativa' }))
  };
}
const MMCSS = 'SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile';

module.exports = {
  DWORD_MAX, EVIDENCE, GROUPS, GUID, HIVES, MAX_CHANGES, MMCSS, SAFE_KEY, SAFE_NAME, SAFE_STRING, e, pw, svc
};
