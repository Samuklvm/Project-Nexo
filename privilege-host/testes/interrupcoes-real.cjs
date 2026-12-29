/*
 * Como a placa chama o processador, pelo serviço instalado num Windows de verdade (só no CI,
 * .github/workflows/privilege-host.yml): o que ele grava e devolve fica idêntico no Registro, o que a placa não aceita é
 * recusado sem deixar rastro, e uma mudança que ninguém confirmou volta sozinha quando o serviço abre.
 */
const assert = require('node:assert/strict');
const net = require('node:net');
const path = require('node:path');
const { execFile, execFileSync } = require('node:child_process');
const { CHAVE, createBroker } = require('../../electron/broker/broker-client.cjs');
const { APARELHO, NOMES } = require('../../electron/windows/irq-msix.cjs');

const SYSTEM32 = path.join(process.env.SystemRoot, 'System32');
const REG = path.join(SYSTEM32, 'reg.exe');
const run = (file, args) => new Promise((resolve) => { execFile(file, args, (error, stdout) => resolve({ code: error ? 1 : 0, stdout: String(stdout || '') })); });
const espera = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const sc = (acao) => run(path.join(SYSTEM32, 'sc.exe'), [acao, 'NexoBroker']);
const reg = (acao, ...resto) => execFileSync(REG, [acao, ...resto, '/reg:64'], { stdio: 'pipe' }).toString();
const broker = createBroker({ net, run });
const guarda = (action) => broker.pedir('irq-guard', { action });
const parametros = (id) => `HKLM\\SYSTEM\\CurrentControlSet\\Enum\\${id}\\Device Parameters`;
/** Tudo o que há embaixo do aparelho, com nome, tipo e bytes: duas fotos iguais são o mesmo Registro. */
const foto = (id) => reg('query', parametros(id), '/s');

async function parar() {
  await sc('stop');
  for (let i = 0; i < 40 && !/STOPPED/.test((await sc('query')).stdout); i += 1) await espera(250);
}
async function abrir() {
  await sc('start');
  for (let i = 0; i < 60; i += 1) { try { return await guarda('status'); } catch { await espera(250); } }
  throw new Error('o serviço não voltou');
}

/** Uma placa interna de verdade: de vídeo ou de rede, se houver; senão, qualquer uma. Nada aqui a reinicia. */
function escolher() {
  const script = "Get-PnpDevice -PresentOnly | Where-Object { $_.InstanceId -like 'PCI\\*' } | Sort-Object { $_.Class -notin 'Display','Net' } | ForEach-Object { $_.InstanceId }";
  const ids = execFileSync(path.join(SYSTEM32, 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-Command', script]).toString().split(/\r?\n/).filter((id) => APARELHO.test(id));
  console.log('placas internas:', ids);
  return ids.find((id) => { try { foto(id); return true; } catch { return false; } });
}

async function principal() {
  const device = escolher();
  if (!device) throw new Error('este PC não tem nenhuma placa PCI para o teste');
  const mudar = async (mais) => { const r = await broker.pedir('optimizer-set', { changes: [{ id: 'c1', kind: 'irq', device, ...mais }] }); console.log(JSON.stringify(mais), JSON.stringify(r)); return r; };
  const antes = foto(device);
  console.log(antes);

  // Aplicar: a placa que não precisa ou não aceita fica como está; a que aceita volta idêntica.
  for (const what of ['msi', 'nucleos']) {
    const r = await mudar({ what });
    if (r.done.length) {
      assert.notEqual(foto(device), antes);
      assert.deepEqual((await guarda('status')).waiting, [{ device, what }]);
      assert.deepEqual((await mudar({ what, back: r.backups.c1 })).done, ['c1']);
    } else assert.deepEqual(r.failed, ['c1']);
    assert.equal(foto(device), antes, `${what}: idêntico ao que era`);
    assert.deepEqual((await guarda('status')).waiting, []);
  }

  // A volta grava tipo e bytes do jeito que vieram, até os estranhos, e apaga o que não existia.
  const chave = { msi: 'MessageSignaledInterruptProperties', nucleos: 'Affinity Policy' };
  const estranhos = { msi: { MSISupported: { type: 3, hex: 'DEADBEEF01' } }, nucleos: { DevicePolicy: { type: 4, hex: '05000000' }, AssignmentSetOverride: { type: 3, hex: 'FC' } } };
  const lugar = (what) => `${parametros(device)}\\Interrupt Management\\${chave[what]}`;
  const REG_TIPOS = { REG_DWORD: 4, REG_BINARY: 3 };
  const ler = (what, nome) => {
    let texto;
    try { texto = reg('query', lugar(what), '/v', nome); } catch { return null; }
    const [, tipo, valor] = /(REG_\w+)\s+(\S*)/.exec(texto);
    if (tipo !== 'REG_DWORD') return { type: REG_TIPOS[tipo], hex: valor };
    const bytes = Buffer.alloc(4);
    bytes.writeUInt32LE(Number(valor));
    return { type: 4, hex: bytes.toString('hex').toUpperCase() };
  };
  const chaves = (what) => [`${parametros(device)}\\Interrupt Management`, lugar(what)].filter((k) => { try { reg('query', k); return true; } catch { return false; } }).length;
  const agora = (what) => ({ keys: chaves(what), values: Object.fromEntries(NOMES[what].map((nome) => [nome, ler(what, nome)])) });
  const originais = { msi: agora('msi'), nucleos: agora('nucleos') };
  console.log('de verdade:', JSON.stringify(originais));
  const devolver = async (what) => { assert.deepEqual((await mudar({ what, back: originais[what] })).done, ['c1']); };
  try {
    for (const what of ['msi', 'nucleos']) {
      await mudar({ what, back: { keys: 2, values: estranhos[what] } });
      assert.deepEqual(agora(what).values, estranhos[what]);
      await devolver(what);
      assert.equal(foto(device), antes, `${what}: a volta deixou igual`);
    }

    // Como se o PC tivesse mudado, reiniciado, caído e aberto de novo sem ninguém confirmar: a marca do início some, como no Windows.
    await mudar({ what: 'msi', back: { keys: 2, values: estranhos.msi } });
    await parar();
    const espera = { boots: 0, clean: false, waiting: [{ device, what: 'msi', back: originais.msi }], returned: [] };
    reg('add', CHAVE, '/v', 'Interrupcoes', '/t', 'REG_SZ', '/d', JSON.stringify(espera), '/f');
    const novoInicio = () => { try { reg('delete', `${CHAVE}\\NesteInicio`, '/f'); } catch { /* ainda não existia */ } };
    novoInicio();
    const primeiro = await abrir();
    console.log('primeiro início:', JSON.stringify(primeiro));
    assert.deepEqual([primeiro.boots, primeiro.waiting.length], [1, 1]);
    assert.notEqual(foto(device), antes, 'no primeiro início a mudança ainda vale');
    // Morto na hora e reaberto pelo Windows no mesmo início: não é queda do PC.
    await run(path.join(SYSTEM32, 'taskkill.exe'), ['/F', '/IM', 'Nexo.PrivilegeHost.exe']);
    const reaberto = await abrir();
    assert.deepEqual([reaberto.boots, reaberto.waiting.length], [1, 1], 'o serviço reaberto no mesmo início não conta');
    await run(path.join(SYSTEM32, 'taskkill.exe'), ['/F', '/IM', 'Nexo.PrivilegeHost.exe']);
    novoInicio();
    const segundo = await abrir();
    console.log('segundo início, depois de cair:', JSON.stringify(segundo));
    assert.deepEqual([segundo.waiting, segundo.returned], [[], [{ device, what: 'msi' }]]);
    assert.equal(foto(device), antes, 'o serviço devolveu sozinho, idêntico');
    assert.deepEqual((await guarda('seen')).returned, []);
  } finally {
    for (const what of ['msi', 'nucleos']) await devolver(what);
  }
  assert.equal(foto(device), antes);
  console.log('ok');
}

principal().then(() => process.exit(0), (erro) => { console.error(erro); process.exit(1); });
