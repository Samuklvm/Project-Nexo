/* v0.11.18, item 59: a permissão única do "Testar sozinho" e as manutenções do Cortex pelo serviço de ajustes. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createManutencao } = require('../electron/broker/manutencao.cjs');
const { createModoSozinho } = require('../electron/broker/modo-sozinho.cjs');
const { TASKS } = require('../electron/elevate.cjs');

const SID = 'S-1-5-21-1-2-3-1001';
const LIGOU = { ok: true, settings: { permission: 'sozinho' } };
const DESLIGOU = { ok: true, settings: { permission: 'pedir' } };

/** O serviço e a janela do Windows: `aceita` diz o que a pessoa responde nela. */
function pc({ servico = true, aceita = true } = {}) {
  const estado = { valendo: false, janelas: [], agora: 0 };
  const broker = {
    status: async () => (servico ? { ligado: true, verbos: ['job-start'], sozinho: estado.valendo, conta: SID } : { ligado: false, verbos: [] }),
    pedir: async (verb) => { assert.equal(verb, 'solo-off'); estado.valendo = false; return { ok: true }; }
  };
  const elevate = async (task, args) => { estado.janelas.push([task, args]); if (aceita) estado.valendo = true; return { declined: !aceita }; };
  return { estado, modo: createModoSozinho({ broker, elevate, now: () => estado.agora }) };
}

test('ligar o modo abre uma janela só, e a permissão vale até desligar', async () => {
  const { estado, modo } = pc();
  assert.equal(await modo.liberado(), false);
  await modo.mudar({ permission: 'sozinho' }, async () => LIGOU);
  assert.deepEqual(estado.janelas, [['solo-mode', { sid: SID }]]);
  assert.equal(await modo.liberado(), true);
  await modo.mudar({ permission: 'sozinho' }, async () => LIGOU);
  await modo.liberar();
  assert.equal(estado.janelas.length, 1, 'já liberado não pergunta de novo');
  await modo.mudar({ permission: 'pedir' }, async () => DESLIGOU);
  assert.equal(estado.valendo, false);
  assert.equal(await modo.liberado(), false);
});

test('dois cliques juntos abrem uma janela só', async () => {
  const { estado, modo } = pc();
  await Promise.all([modo.liberar(), modo.liberar()]);
  assert.equal(estado.janelas.length, 1);
});

test('recusar a janela não desfaz a escolha, e dá para tentar de novo', async () => {
  const { estado, modo } = pc({ aceita: false });
  assert.equal(await modo.mudar({ permission: 'sozinho' }, async () => LIGOU), LIGOU);
  assert.deepEqual(await modo.liberar(), { servico: true, liberado: false, recusou: true });
  assert.equal(estado.janelas.length, 2);
});

test('nunca abre janela: sem o serviço, com a escolha recusada, ou mexendo em outra coisa', async () => {
  const semServico = pc({ servico: false });
  await semServico.modo.mudar({ permission: 'sozinho' }, async () => LIGOU);
  assert.deepEqual(await semServico.modo.liberar(), { servico: false, liberado: false, recusou: false });
  const { estado, modo } = pc();
  await modo.mudar({ permission: 'sozinho' }, async () => ({ ok: false }));
  await modo.mudar({ emUso: true }, async () => LIGOU);
  assert.equal(estado.janelas.length + semServico.estado.janelas.length, 0);
  const semBroker = createModoSozinho({ broker: null, elevate: async () => { throw new Error('não devia'); } });
  assert.deepEqual(await semBroker.estado(), { servico: false, liberado: false });
  await semBroker.mudar({ permission: 'pedir' }, async () => DESLIGOU);
});

test('a janela do Windows grava só a conta de quem pediu', () => {
  const corpo = TASKS['solo-mode']({ sid: SID });
  assert.match(corpo, /HKLM:\\SOFTWARE\\NexoDeviceCare\\Broker\\Sozinho/);
  assert.match(corpo, /-Name 'S-1-5-21-1-2-3-1001' -Value 1/);
  for (const ruim of ["S-1-5-21-1'; calc", 'S-1-1-0', '', undefined]) assert.throws(() => TASKS['solo-mode']({ sid: ruim }), /inválido/);
});

/** Um serviço de manutenção: `respostas` é a fila do job-status. */
function oficina(respostas) {
  const pedidos = [];
  const broker = { pedir: async (verb, args) => {
    pedidos.push([verb, args]);
    if (verb === 'job-start') return { ok: true, id: 'a1' };
    if (verb === 'job-stop') { respostas = [{ running: false, code: -1, output: '' }]; return { ok: true }; }
    const r = respostas.shift();
    if (r instanceof Error) throw r;
    return r;
  } };
  return { pedidos, m: createManutencao({ broker, esperar: () => new Promise((resolve) => { setImmediate(resolve); }) }) };
}
const saida = (texto) => Buffer.from(texto, 'utf16le').toString('base64');

test('manutenção: pergunta até acabar e lê a saída em UTF-16 do SFC', async () => {
  const texto = 'A Proteção de Recursos do Windows não encontrou nenhuma violação de integridade.';
  const { pedidos, m } = oficina([{ running: true }, new Error('o serviço do Nexo não respondeu a tempo'), { running: true }, { running: false, code: 0, output: saida(texto) }]);
  assert.deepEqual(await m.rodar('sfc'), { ok: true, code: 0, resumo: texto });
  assert.deepEqual(pedidos[0], ['job-start', { tool: 'sfc' }]);
  assert.equal(await m.parar(), false, 'nada rodando');
});

test('manutenção: parar corta o trabalho deste Nexo, mesmo se o começo ainda ia', async () => {
  const { pedidos, m } = oficina(Array.from({ length: 50 }, () => ({ running: true })));
  const rodando = m.rodar('otimizar-unidade', 'c');
  assert.equal(await m.parar(), true);
  assert.deepEqual(await rodando, { ok: false, cortada: true });
  assert.deepEqual(pedidos.slice(0, 2), [['job-start', { tool: 'defrag', drive: 'C' }], ['job-stop', { id: 'a1' }]]);
});

test('manutenção: o serviço reiniciou ou recusou → falha com o motivo, sem lançar', async () => {
  const { m } = oficina([Object.assign(new Error('trabalho desconhecido'), { recusado: true })]);
  assert.deepEqual(await m.rodar('sfc'), { ok: false, resumo: 'trabalho desconhecido' });
  assert.equal((await createManutencao({ broker: { pedir: async () => { throw new Error('falta a permissão'); } } }).rodar('sfc')).ok, false);
});

test('a CPU do trabalho do Windows sai de duas leituras; sem resposta, "não sei"', async () => {
  const leitura = (cpu) => ({ work: [{ id: 7, name: 'defrag', cpu, shared: false }] });
  assert.equal(await oficina([leitura(1), leitura(3.5)]).m.cpuUsada('otimizar-unidade'), 2.5);
  assert.equal(await oficina([new Error('x')]).m.cpuUsada('sfc'), null);
  assert.equal(await createManutencao({ broker: null }).cpuUsada('sfc'), null);
});
