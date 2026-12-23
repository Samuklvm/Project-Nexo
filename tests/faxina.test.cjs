// Faxina de memória: quando a tela devolve a memória de desenho, e o que a janela precisa para saber que está escondida.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const F = require('../electron/lifecycle/faxina.cjs');

function montar({ pode = () => true, limpar } = {}) {
  let marcado = null;
  let limpezas = 0;
  const guardou = [];
  const faxina = F.createFaxina({
    limpar: limpar || ((tudo) => { limpezas += 1; guardou.push(tudo); }), podeLimpar: pode,
    agendar: (fn, ms) => { marcado = { fn, ms }; return marcado; }, cancelar: (r) => { if (r === marcado) marcado = null; }
  });
  const passa = async () => { const r = marcado; marcado = null; r.fn(); await new Promise((ok) => { setImmediate(ok); }); };
  return { faxina, passa, prazo: () => marcado?.ms ?? null, limpezas: () => limpezas, guardou };
}

test('faxina: abriu, escondeu, saiu de foco e voltou, cada um no seu prazo; depois, a rotina', async () => {
  const m = montar();
  m.faxina.abriu();
  assert.equal(m.prazo(), F.ABRIU_MS);
  m.faxina.saiu();
  assert.equal(m.prazo(), F.FORA_DE_FOCO_MS);
  m.faxina.escondeu();
  assert.equal(m.prazo(), F.ESCONDIDA_MS);
  await m.passa();
  assert.equal(m.limpezas(), 1);
  assert.equal(m.prazo(), F.REPETE_MS);
  m.faxina.voltou();
  assert.equal(m.prazo(), F.REPETE_MS);
  assert.equal(m.limpezas(), 1, 'voltar não limpa nada na cara da pessoa');
});

test('faxina: escondida, o "perdeu o foco" que vem junto não atrasa a limpeza', () => {
  const m = montar();
  m.faxina.escondeu();
  m.faxina.saiu();
  assert.equal(m.prazo(), F.ESCONDIDA_MS);
});

test('faxina: ganhar o foco logo ao abrir não cancela a limpeza da abertura', async () => {
  const m = montar();
  m.faxina.abriu();
  m.faxina.voltou();
  assert.equal(m.prazo(), F.ABRIU_MS);
  await m.passa();
  assert.equal(m.prazo(), F.REPETE_MS);
  m.faxina.voltou();
  assert.equal(m.prazo(), F.REPETE_MS);
});

test('faxina: sai da RAM ao abrir (uma vez), de lado e escondida; com a pessoa usando, só a limpeza leve', async () => {
  const m = montar();
  m.faxina.abriu();
  await m.passa();
  await m.passa();
  m.faxina.saiu();
  await m.passa();
  m.faxina.escondeu();
  await m.passa();
  await m.passa();
  m.faxina.voltou();
  await m.passa();
  assert.deepEqual(m.guardou, [true, false, true, true, true, false]);
});

test('faxina: guarda cada processo do Nexo uma vez, e a falta da peça nativa não quebra nada', () => {
  const pedidos = [];
  const peca = { guardar: (pid) => { pedidos.push(pid); if (pid === 7) throw new Error('saiu'); return pid !== 9; } };
  assert.equal(F.guardarNexo({ carregar: () => peca, pids: [4, 7, 9, 4, null, undefined, 0, 12] }), 2);
  assert.deepEqual(pedidos, [4, 7, 9, 12]);
  assert.equal(F.guardarNexo({ carregar: () => { throw new Error('não compilada'); }, pids: [4] }), 0);
  assert.equal(F.guardarNexo({ carregar: () => ({}), pids: [4] }), 0, 'peça de uma versão antiga');
});

test('faxina: com um teste rodando ela espera, e uma falha não chega a ninguém', async () => {
  let testando = true;
  const m = montar({ pode: () => !testando });
  m.faxina.escondeu();
  await m.passa();
  assert.equal(m.limpezas(), 0);
  assert.equal(m.prazo(), F.OCUPADO_MS);
  testando = false;
  await m.passa();
  assert.equal(m.limpezas(), 1);
  const ruim = montar({ limpar: () => Promise.reject(new Error('fechou')) });
  ruim.faxina.escondeu();
  await ruim.passa();
  assert.equal(ruim.prazo(), F.REPETE_MS);
});

test('faxina: a porta de depuração sempre fecha, e não briga com as ferramentas de desenvolvedor', async () => {
  const feito = [];
  const tela = ({ aberta = false, falha = false } = {}) => ({
    isDestroyed: () => false,
    debugger: {
      isAttached: () => aberta, attach: () => feito.push('abre'), detach: () => feito.push('fecha'),
      sendCommand: async (nome, dados) => { feito.push(`${nome} ${dados.level}`); if (falha) throw new Error('x'); }
    }
  });
  assert.equal(await F.limparTela(tela()), true);
  assert.deepEqual(feito.splice(0), ['abre', 'Memory.simulatePressureNotification critical', 'fecha']);
  assert.equal(await F.limparTela(tela({ falha: true })), false);
  assert.equal(feito.splice(0).at(-1), 'fecha');
  assert.equal(await F.limparTela(tela({ aberta: true })), false);
  assert.equal(await F.limparTela(null), false);
  assert.deepEqual(feito, []);
});

test('janela: a tela sabe quando está escondida, sem perder o ritmo das medições', () => {
  const janela = fs.readFileSync(path.join(__dirname, '..', 'electron/ipc/janela.cjs'), 'utf8');
  assert.doesNotMatch(janela.replace(/\/\*[\s\S]*?\*\//g, ''), /backgroundThrottling/, 'com ela desligada, document.hidden nunca vira true');
  assert.match(janela, /appendSwitch\('disable-background-timer-throttling'\)/);
  assert.match(janela, /appendSwitch\('disable-renderer-backgrounding'\)/);
  assert.match(janela, /paintWhenInitiallyHidden: !nx\.startHidden/);
});
