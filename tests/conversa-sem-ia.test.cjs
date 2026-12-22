'use strict';
// 0.11.19 (itens 40 e 49): a queda Online → IA local → sem IA. O quadro offline responde com o que foi medido, sem
// inventar, e a Conversa nunca mostra uma linha de erro porque as IAs caíram.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Offline = require('../src/ia/offline-blackboard.js');
const { path, C, createConversa, I18n, NOW, memFs } = require('./ia-conversa.comum.cjs');
const { comIdiomaFalso } = require('./idioma-falso.cjs');

const DIA = 86400000;
const CTX = {
  pc: { os: 'Windows 11 Pro', cpu: 'AMD Ryzen 7 5800X3D', threads: 16, ramGb: 31.9, cpuUse: 23, memUse: 91, tempMax: 71.4 },
  stats: { provadas: 2 }, aprendizado: { days: 48 },
  investigacoes: [
    { at: NOW - 3 * DIA, sintoma: 'travadas curtas', status: 'concluida', veredito: 'apoiada', vencedor: 'a memória cheia' },
    { at: NOW - DIA, sintoma: 'o processador no limite', status: 'aberta' }
  ],
  culpados: [{ name: 'chrome.exe', events: 12, minutes: 40 }],
  propostas: [{ title: 'Prioridade do jogo', status: 'provada' }, { title: 'Timer de alta resolução', status: 'sem-ganho' }],
  imunidade: { at: NOW, avisos: [], ssd: ['Samsung 980: 96%'], telasAzuis: 0 },
  sismografo: { temp: { p50: 62, p99: 81.5, n: 900 }, regimes: [{ at: NOW - 5 * DIA, antes: 66, depois: 74, dir: 'sobe' }] },
  incidentes: [{ at: NOW - 2 * DIA, jogo: true, sinais: ['A memória chegou a 97%.'] }],
  lembrancas: [{ at: NOW - 4 * DIA, texto: 'Fechar o navegador antes do jogo ajudou.' }]
};
const diz = (pergunta, ctx = CTX, anterior = '') => Offline.responder({ ctx, pergunta, anterior }).text;

test('assunto: sai das palavras da pergunta, no começo da palavra, e das sugestões da tela', () => {
  assert.deepEqual(Offline.temasDe('Tá ESQUENTANDO muito?'), ['temperatura']);
  assert.deepEqual(Offline.temasDe('meu ping subiu'), ['internet']);
  assert.ok(!Offline.temasDe('abre um programa').includes('memoria'), '"ram" dentro de "programa" não é memória');
  for (const [id, tema] of Object.entries({ descobriu: 'sabe', lento: 'lentidao', proposta: 'propostas', investigando: 'investigando' })) assert.deepEqual(Offline.temasDe(I18n.t(`cortex.conversa.ideia.${id}`)), [tema]);
  assert.deepEqual(Offline.temasDe('oi, tudo bem?'), []);
});

test('resposta: o que mais pesa vem primeiro, com os números medidos, e muda quando a medição muda', () => {
  assert.match(diz('Por que o meu PC ficou lento?'), /^A memória está 91% ocupada/);
  const folgado = { ...CTX, pc: { ...CTX.pc, memUse: 40 } };
  assert.doesNotMatch(diz('Por que o meu PC ficou lento?', folgado), /91%|ocupada agora/);
  const quente = diz('ele tá esquentando?');
  assert.match(quente, /66 °C para 74 °C/); assert.match(quente, /71,4 °C/);
  assert.match(quente, /pista, não prova/);
  assert.match(quente, /Sessões/, 'termina com a sala que mede isso');
  assert.match(diz('o chrome atrapalha?'), /^chrome\.exe .*12 lentidões/);
  assert.match(diz('teve tela azul?'), /^Nenhuma tela azul/);
});

test('regra de ouro: "provei" só para o que um teste provou; sem dado, diz que não tem', () => {
  assert.match(diz('trava no jogo'), /^Travadas curtas: provei em .* a causa era a memória cheia/);
  const suspeita = { investigacoes: [{ ...CTX.investigacoes[0], veredito: 'correlacionada' }] };
  assert.match(diz('trava no jogo', suspeita), /ainda não provei/);
  assert.match(diz('minha internet caiu'), /^Ainda não medi nada sobre a internet/);
  assert.doesNotMatch(diz('minha internet caiu'), /navegador/, 'lembrança de outro assunto não entra para encher');
  assert.match(diz('oi', {}), /^Acabei de começar a observar/);
  assert.match(diz('oi'), /^Sem uma IA/);
});

test('"e agora?" continua no assunto da pergunta de antes', () => {
  assert.match(diz('e agora?', CTX, 'ele tá esquentando?'), /°C/);
});

test('memória torta ou hostil: nada quebra e nada vira marca na tela', () => {
  assert.doesNotThrow(() => diz('lento', { pc: 'x', investigacoes: [null, 3], culpados: {}, propostas: [{}], incidentes: [{ at: 'ontem' }], imunidade: { at: 1, avisos: [7] }, sismografo: { temp: {} }, lembrancas: [null] }));
  const out = diz('o que você já descobriu?', { investigacoes: [{ at: NOW, sintoma: '**x** [a](https://mau.example) <b>`y`</b>', status: 'aberta' }] });
  assert.doesNotMatch(out, /\*\*|\]\(|<b>|`/);
});

test('idiomas: nenhuma frase fixa; tudo sai das chaves', () => comIdiomaFalso(() => {
  for (const q of ['fps', 'cpu', 'ssd', 'ping', 'ram', 'bsod', 'gpu', '?']) {
    const texto = diz(q);
    assert.match(texto, /‹cortex\.offline\./);
    assert.equal(texto.replace(/‹[^›]*›/g, '').replace(/[\s-]/g, ''), '', `texto fixo em "${q}": ${texto}`);
  }
}));

const falha = (kind, message) => async () => { throw Object.assign(new Error(message), kind ? { kind } : {}); };
function abrir(ask, extra = {}) {
  const logs = [];
  let t = NOW;
  const disk = memFs();
  const conv = createConversa({ fs: disk, path, dir: '/dados', ia: { ask, ...extra }, context: async () => CTX, now: () => (t += 1000), log: (...a) => logs.push(a) });
  return { conv, disk, logs };
}

test('Conversa: qualquer queda das IAs vira resposta, com o motivo guardado; nenhuma linha de erro', async () => {
  for (const [kind, motivo] of [['desconectado', 'desconectado'], ['cota-diaria', 'cota'], ['sem-credito', 'cota'], ['ocupado', 'ocupado'], ['por-minuto', 'ocupado'], ['chave', 'chave'], [null, 'outro']]) {
    const { conv, disk, logs } = abrir(falha(kind, 'Detalhe do que houve.'));
    const { reply } = await conv.send(null, 'Por que o meu PC ficou lento?');
    assert.deepEqual([reply.role, reply.via, reply.motivo, reply.detalhe], ['assistant', 'offline', motivo, 'Detalhe do que houve.']);
    assert.match(reply.text, /91%/);
    assert.equal(logs.length, kind ? 0 : 1, 'falha sem nome vai para o registro (pode ser defeito nosso)');
    const salvo = JSON.parse(disk.files.get(path.join('/dados', 'conversa.json')));
    assert.equal(C.cleanHistory(salvo.convs[0].msgs)[1].motivo, motivo, 'o motivo sobrevive ao disco');
  }
});

test('Conversa: cancelar continua cancelando, e imagem que ninguém leu continua dizendo isso', async () => {
  let largar;
  const { conv } = abrir((_m, { signal }) => new Promise((_ok, no) => { largar = () => no(new Error('abort')); signal.addEventListener('abort', largar); }));
  const indo = conv.send(null, 'lento');
  while (!largar) await new Promise((r) => setImmediate(r)); // eslint-disable-line no-await-in-loop -- espera a pergunta sair
  conv.cancel();
  assert.equal((await indo).reply.kind, 'cancelada');
  const img = abrir(falha('ocupado', 'x'), { verImagem: falha('imagem', 'Nenhuma IA conseguiu olhar.') });
  const { reply } = await img.conv.send(null, 'o que é isso?', { imagem: 'data:image/png;base64,AAAA' });
  assert.deepEqual([reply.role, reply.kind], ['erro', 'imagem']);
});

test('exportar diz que a resposta saiu sem IA', () => {
  const md = C.toMarkdown({ titulo: 'T', msgs: [{ role: 'user', text: 'oi', at: 1 }, { role: 'assistant', via: 'offline', text: 'medi', at: 2 }] }, 3);
  assert.match(md, /\*\*Cortex \(sem IA\)\*\*/);
});

test('tela: sem IA ligada a sala continua aberta, com a nota do motivo e a saída', () => {
  const ler = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
  const pensamento = ler('src/view-conversa/pensamento.js');
  assert.match(pensamento, /room\.hidden = !ready;/);
  assert.match(pensamento, /ctx\.connected === false \? convite\(\)/);
  const base = ler('src/view-conversa/base.js');
  assert.match(base, /cortex\.offline\.motivo\./);
  assert.match(base, /data-cv="conectar"/);
});
