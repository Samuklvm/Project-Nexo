const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { PEDACO, lerDireto } = require('../electron/perf/leitura-direta.cjs');

const MB = 1024 * 1024;
const sha = (dados) => crypto.createHash('sha256').update(dados).digest('hex');
async function conferir(fsp, arquivo, opcoes) {
  const soma = crypto.createHash('sha256');
  let maior = 0;
  const r = await lerDireto(fsp, arquivo, (pedaco) => { soma.update(pedaco); maior = Math.max(maior, pedaco.length); }, opcoes);
  return { ...r, hash: soma.digest('hex'), maior };
}

test('leitura direta: o conteúdo é o mesmo em qualquer tamanho, em pedaços de até 5 MB', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-leitura-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const arquivo = path.join(dir, 'pacote.bin');
  for (const tamanho of [0, 1, 4095, 4096, PEDACO - 1, PEDACO, PEDACO + 1, 2 * PEDACO, 9 * MB + 77]) {
    const dados = crypto.randomBytes(tamanho);
    fs.writeFileSync(arquivo, dados);
    const r = await conferir(fs.promises, arquivo);
    assert.deepEqual([r.bytes, r.hash], [tamanho, sha(dados)], String(tamanho));
    assert.ok(r.maior <= 5 * MB);
    if (process.platform === 'win32') assert.equal(r.direto, true, 'num disco do Windows a leitura tem que ser direta');
    // Só o começo, como na continuação de um download: nem um byte a mais.
    const ate = Math.floor(tamanho / 2) + 1;
    const parte = await conferir(fs.promises, arquivo, { ate });
    assert.deepEqual([parte.bytes, parte.hash], [Math.min(ate, tamanho), sha(dados.subarray(0, ate))], `até ${ate}`);
  }
});

test('leitura direta: onde o sistema não aceita, lê do jeito comum; erro de verdade aparece', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-leitura-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const arquivo = path.join(dir, 'pacote.bin');
  const dados = crypto.randomBytes(5 * MB);
  fs.writeFileSync(arquivo, dados);
  let abertos = 0;
  const contar = async (mao, ler) => { abertos += 1; return { read: ler, close: async () => { abertos -= 1; await mao.close(); } }; };
  const recusa = (codigo, flagsComuns) => ({ open: async (a, flags) => {
    const mao = await fs.promises.open(a, 'r');
    return contar(mao, flags === 'r' && flagsComuns ? (...p) => mao.read(...p) : async () => { throw Object.assign(new Error(codigo), { code: codigo }); });
  } });
  assert.deepEqual(await conferir(recusa('EINVAL', true), arquivo), { bytes: dados.length, direto: false, hash: sha(dados), maior: PEDACO });
  assert.equal(abertos, 0, 'a primeira tentativa foi fechada');
  await assert.rejects(conferir(recusa('EIO', false), arquivo), { code: 'EIO' });
  assert.equal(abertos, 0, 'nem o erro deixa o arquivo aberto');
  await assert.rejects(conferir(fs.promises, path.join(dir, 'nada')), { code: 'ENOENT' });
});

test('leitura direta: no Linux, o arquivo lido não fica guardado na memória', { skip: process.platform !== 'linux' }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexo-leitura-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const arquivo = path.join(dir, 'pacote.bin');
  fs.writeFileSync(arquivo, crypto.randomBytes(64 * MB));
  // Quantos bytes este processo tirou do disco: o que já está guardado na memória não conta.
  const doDisco = async (ler) => { const conta = () => Number(/^read_bytes: (\d+)/m.exec(fs.readFileSync('/proc/self/io', 'utf8'))[1]); const antes = conta(); await ler(); return conta() - antes; };
  const comum = () => fs.readFileSync(arquivo);
  // Esvazia a memória, faz a leitura e devolve quanto uma leitura comum ainda precisou tirar do disco depois dela.
  const faltou = async (ler) => {
    require('node:child_process').execFileSync('dd', [`of=${arquivo}`, 'oflag=nocache', 'conv=notrunc,fdatasync', 'count=0'], { stdio: 'ignore' });
    await ler();
    return doDisco(comum);
  };
  // O dd só pede para esvaziar, e o sistema pode não atender. A leitura direta conta como disco dos dois jeitos, então
  // ela não serve de prova: quem prova que esvaziou é a leitura comum. Por isso cada rodada repete o pedido, e uma
  // rodada limpa basta, porque uma leitura que guardasse o arquivo deixaria ele na memória em todas.
  const melhorDe5 = async (ler) => { let maior = 0; for (let i = 0; i < 5 && maior <= 60 * MB; i += 1) maior = Math.max(maior, await faltou(ler)); return maior; };
  try {
    const { direto } = await conferir(fs.promises, arquivo);
    if (!direto || await melhorDe5(async () => {}) <= 60 * MB) return t.skip('a pasta temporária não aceita leitura direta, ou não dá para esvaziar a memória');
  } catch { return t.skip('sem dd ou sem /proc/self/io'); }
  const restou = await melhorDe5(() => conferir(fs.promises, arquivo));
  assert.ok(restou > 60 * MB, `depois da leitura direta, nada ficou guardado (só ${restou} bytes vieram do disco)`);
  assert.ok(await melhorDe5(async () => { comum(); }) < MB, 'a prova enxerga uma leitura que guarda o arquivo');
  assert.ok(await doDisco(comum) < MB, 'a leitura comum deixa o arquivo inteiro na memória');
});
