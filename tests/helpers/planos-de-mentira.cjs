'use strict';

/*
 * Os planos de energia de um Windows de mentira, pelos dois caminhos: `nativo` responde como o coletor (--power) e
 * `powercfg` escreve como o powercfg.exe. Os dois mexem no mesmo estado.
 */

const EQUILIBRADO = '381b4222-f694-41f0-9685-ff5bb260df2e';
const USB = '2a737441-1930-4402-8d77-b2bebba308a3/48e6b7a6-50f5-4782-a5d4-53bb8f07e226';
const ACORDAR = '238c9fa8-0aad-41ed-83f4-97be242c8f20/bd3b718a-0680-4d9d-8ab2-e1d2b4ac806d';
const DISCO = '0012ee47-9041-4b5d-9b77-535fba8b1442/6738e2c4-e8a5-4a42-b16a-e040e769756e';
const DE_FABRICA = { [USB]: { ac: 1, dc: 1, indexes: [0, 1] }, [ACORDAR]: { ac: 1, dc: 1, indexes: [0, 1] }, [DISCO]: { ac: 1200, dc: 600, min: 0, max: 0xffffffff } };

function planosDeMentira() {
  const estado = { ativo: EQUILIBRADO, planos: new Map([[EQUILIBRADO, { name: 'Equilibrado', valores: structuredClone(DE_FABRICA) }]]), pedidos: [], recusar: new Set(), erro: null };
  let proximo = 1;
  const copiar = (origem, name) => {
    const guid = `aaaaaaaa-0000-0000-0000-${String(proximo++).padStart(12, '0')}`;
    estado.planos.set(guid, { name, valores: structuredClone(estado.planos.get(origem).valores) });
    return guid;
  };
  const hex = (n) => `0x${n.toString(16).padStart(8, '0')}`;

  async function nativo([verbo, ...resto]) {
    estado.pedidos.push([verbo, ...resto]);
    const responder = (o) => ({ code: 0, stdout: JSON.stringify(o) });
    if (estado.erro) return responder({ erro: estado.erro });
    if (verbo === 'ativo') return responder({ guid: estado.ativo });
    if (verbo === 'planos') return responder([...estado.planos].map(([guid, { name }]) => ({ guid, name, active: guid === estado.ativo })));
    if (verbo === 'ler') return responder(estado.planos.get(resto[0])?.valores || {});
    if (verbo === 'copiar') return responder({ guid: copiar(resto[0], resto[1]) });
    if (verbo === 'ativar') { estado.ativo = resto[0]; return responder({ guid: estado.ativo }); }
    const { name, valores } = estado.planos.get(resto[0]);
    if (!name.startsWith('Nexo')) return responder({ erro: 'alheio' });
    const recusados = [];
    for (const [onde, numeros] of resto.slice(1).map((v) => v.split('='))) {
      if (estado.recusar.has(onde)) { recusados.push(onde); continue; }
      const [ac, dc] = numeros.split(',').map(Number);
      Object.assign(valores[onde], { ac }, dc === undefined ? {} : { dc });
    }
    return responder({ recusados });
  }

  async function powercfg([verbo, plano, ...resto]) {
    estado.pedidos.push([verbo, plano, ...resto]);
    const ok = (stdout = '') => ({ code: 0, stdout });
    if (verbo === '/getactivescheme') return ok(`GUID do Esquema de Energia: ${estado.ativo}  (x)`);
    if (verbo === '/list') return ok([...estado.planos].map(([guid, { name }]) => `GUID do Esquema de Energia: ${guid}  (${name})${guid === estado.ativo ? ' *' : ''}`).join('\r\n'));
    if (verbo === '/duplicatescheme') return ok(`GUID: ${copiar(plano, 'x')}  (x)`);
    if (verbo === '/changename') { estado.planos.get(plano).name = resto[0]; return ok(); }
    if (verbo === '/setactive') { estado.ativo = plano; return ok(); }
    if (verbo === '/setacvalueindex' || verbo === '/setdcvalueindex') {
      const onde = `${resto[0]}/${resto[1]}`;
      if (estado.recusar.has(onde)) return { code: 1, stdout: '' };
      estado.planos.get(plano).valores[onde][verbo === '/setacvalueindex' ? 'ac' : 'dc'] = Number(resto[2]);
      return ok();
    }
    if (verbo !== '/qh') return { code: 2, stdout: '' };
    const linhas = [`Power Scheme GUID: ${plano}  (x)`];
    for (const [onde, v] of Object.entries(estado.planos.get(plano).valores)) {
      const [sub, ajuste] = onde.split('/');
      linhas.push(`  Subgroup GUID: ${sub}  (x)`, `    Power Setting GUID: ${ajuste}  (x)`);
      if (v.indexes) linhas.push(...v.indexes.map((i) => `      Possible Setting Index: ${String(i).padStart(3, '0')}`));
      else linhas.push(`      Minimum Possible Setting: ${hex(v.min)}`, `      Maximum Possible Setting: ${hex(v.max)}`, '      Possible Settings increment: 0x00000001');
      linhas.push(`    Current AC Power Setting Index: ${hex(v.ac)}`, `    Current DC Power Setting Index: ${hex(v.dc)}`);
    }
    return ok(linhas.join('\r\n'));
  }
  return { estado, nativo, powercfg, plano: (guid = estado.ativo) => estado.planos.get(guid) };
}

module.exports = { ACORDAR, DISCO, EQUILIBRADO, USB, planosDeMentira };
