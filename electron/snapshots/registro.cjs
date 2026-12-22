/*
 * Cópia rápida antes de mudar: a parte do registro (v0.11.18, item 60). Funções puras.
 *
 *  - lerReg(saida, nome)       o que o "reg query <chave>" respondeu sobre um valor → { type, value } | null (não existia)
 *                              | undefined (existe, mas é de um tipo que o Nexo não sabe devolver)
 *  - doRaioX(id, antes, visto) um ajuste do catálogo do Raio-X → { valores, energia }
 *  - daRede(id)                os valores que uma correção de rede vai mexer
 *  - deRegistros(registros)    os registros do otimizador (com o `before` de cada um) → { valores, energia, outros }
 *  - texto(valores)            um .reg que devolve exatamente esses valores: abre com dois cliques, sem o Nexo
 *
 * valor = { hive: 'HKCU' | 'HKLM', key, name, type: 'dword' | 'qword' | 'sz' | 'expand' | 'bin', value, visto }.
 *   qword vai como o texto que o Windows mostra ('0x1f'): 64 bits não cabem num número do JavaScript, nem no JSON.
 *   value null      = "não existia" (o .reg apaga);
 *   value undefined = "ainda não li": copias.cjs lê; se não der, usa `visto` (a última leitura que o Nexo tinha).
 * O que ninguém conseguiu ler nunca entra no .reg: escrever "não existia" sem ter certeza apagaria um ajuste bom.
 * O .reg leva só os valores que o Nexo vai mexer, nunca a chave inteira: importar não desfaz mais nada.
 */
'use strict';

const Actions = require('../optimizer-actions.cjs');
const { TWEAKS } = require('../system-scan/ajustes.cjs');

const HIVES = { HKCU: 'HKEY_CURRENT_USER', HKLM: 'HKEY_LOCAL_MACHINE' };
const TIPOS = { REG_DWORD: 'dword', REG_QWORD: 'qword', REG_SZ: 'sz', REG_EXPAND_SZ: 'expand', REG_BINARY: 'bin' };
const TWEAK = new Map(TWEAKS.map((tweak) => [tweak.id, tweak]));

function lerReg(saida, nome) {
  const procurado = String(nome).toLowerCase();
  for (const linha of String(saida || '').split(/\r?\n/)) {
    const [, achado, tipo, bruto = ''] = /^ {4}(.+?) {4}(REG_[A-Z_]+)(?: {4}(.*))?$/.exec(linha) || [];
    if (!achado || achado.toLowerCase() !== procurado) continue;
    const type = TIPOS[tipo];
    if (!type) return undefined;
    return { type, value: type === 'dword' ? Number.parseInt(bruto, 16) : bruto };
  }
  return null;
}

/** 'HKCU\\Software\\X' ou 'HKLM:\\...' → { hive, key } */
function partes(caminho) {
  const [, hive, key] = /^(HKCU|HKLM):?\\(.+)$/.exec(String(caminho)) || [];
  if (!hive) throw new Error('chave do registro desconhecida');
  return { hive, key };
}

function doRaioX(id, antes, visto) {
  const out = { valores: [], energia: [] };
  const tweak = TWEAK.get(id);
  if (!tweak) return out;
  tweak.entries.forEach((entry, i) => {
    if (entry.kind === 'power') out.energia.push({ sub: entry.sub, setting: entry.setting, value: (antes || visto)?.[i] });
    else out.valores.push({ hive: entry.hive, key: entry.key, name: entry.name, type: entry.type === 'dword' ? 'dword' : 'sz', value: antes?.[i], visto: visto?.[i] });
  });
  return out;
}

const INTERNET = String.raw`Software\Microsoft\Windows\CurrentVersion\Internet Settings`;
const PROXY = { hive: 'HKCU', key: INTERNET, name: 'ProxyEnable', type: 'dword' };
const AUTODETECT = { hive: 'HKCU', key: `${INTERNET}\\Connections`, name: 'DefaultConnectionSettings', type: 'bin' };
const IPV6 = { hive: 'HKLM', key: String.raw`SYSTEM\CurrentControlSet\Services\Tcpip6\Parameters`, name: 'DisabledComponents', type: 'dword' };
const REDE = { 'desligar-proxy': PROXY, 'proxy-voltar': PROXY, 'desligar-autodetect': AUTODETECT, 'autodetect-voltar': AUTODETECT, 'preferir-ipv4': IPV6, 'ipv4-voltar': IPV6 };
const daRede = (id) => (Object.hasOwn(REDE, id) ? [{ ...REDE[id] }] : []);

const DE_REGISTRO = {
  startup: ({ target }) => (target.source === 'packaged'
    ? { ...partes(Actions.packagedKey(target.name)), name: 'State', type: 'dword' }
    : { ...partes(Actions.approvedKey(target.source)), name: target.name, type: 'bin' }),
  'gpu-pref': ({ target }) => ({ ...partes(Actions.GPU_PREFS_KEY), name: target.exe, type: 'sz' }),
  priority: ({ target }) => ({ ...partes(`${Actions.IFEO_BASE}\\${target.exe}\\PerfOptions`), name: 'CpuPriorityClass', type: 'dword' })
};

/** `reler`: ao desfazer, o `before` é só o que o Nexo gravou da outra vez; o valor de agora é lido de novo. */
function deRegistros(registros, { reler = false } = {}) {
  const out = { valores: [], energia: [], outros: [] };
  for (const r of registros) {
    const antes = reler ? undefined : r.before ?? null;
    if (r.kind === 'scan') {
      const { valores, energia } = doRaioX(r.target.id, reler ? undefined : r.before, r.before);
      out.valores.push(...valores);
      out.energia.push(...energia);
    } else if (DE_REGISTRO[r.kind]) out.valores.push({ ...DE_REGISTRO[r.kind](r), value: antes, visto: r.before ?? null });
    else out.outros.push({ tipo: r.kind, alvo: r.target, antes: r.before ?? null }); // placa de rede, QoS, memória virtual e plano
  }
  return out;
}

const aspas = (t) => `"${String(t).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
function dado({ type, value }) {
  if (value === null) return '-';
  if (type === 'dword') return `dword:${(Number(value) >>> 0).toString(16).padStart(8, '0')}`;
  if (type === 'qword') return `hex(b):${(BigInt(value).toString(16).padStart(16, '0').match(/../g) || []).reverse().join(',')}`;
  if (type === 'expand') return `hex(2):${[...Buffer.from(`${value}\0`, 'utf16le')].map((b) => b.toString(16).padStart(2, '0')).join(',')}`;
  if (type === 'bin') return `hex:${(String(value).match(/../g) || []).join(',').toLowerCase()}`;
  return aspas(value);
}

function texto(valores) {
  const chaves = new Map();
  for (const v of valores) {
    if (v.value === undefined) throw new Error('valor sem leitura');
    if (/[\r\n]/.test(`${v.key}${v.name}${v.value}`)) throw new Error('valor com quebra de linha');
    const chave = `${HIVES[v.hive]}\\${v.key}`;
    if (!chaves.has(chave)) chaves.set(chave, new Map());
    const nomes = chaves.get(chave);
    if (!nomes.has(v.name)) nomes.set(v.name, `${aspas(v.name)}=${dado(v)}`); // repetido: o primeiro lido é o original
  }
  const blocos = [...chaves].map(([chave, nomes]) => [`[${chave}]`, ...nomes.values()].join('\r\n'));
  return ['Windows Registry Editor Version 5.00', ...blocos, ''].join('\r\n\r\n');
}

module.exports = { lerReg, doRaioX, daRede, deRegistros, texto };
