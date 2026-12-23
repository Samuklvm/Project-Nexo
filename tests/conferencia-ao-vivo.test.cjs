/* A Conversa confere no PC antes de afirmar (0.11.20, fatia 20.3): endereços, assuntos, conferência ao vivo e a tela. */
const test = require('node:test');
const assert = require('node:assert/strict');
const Cove = require('../electron/ia/verify-cove.cjs');
const Fontes = require('../electron/ia/fontes-da-fala.cjs');
const { createLeituras } = require('../electron/mcp/leituras.cjs');
const { POR_FERRAMENTA } = require('../electron/mcp/acoes.cjs');
const { C, createConversa, memFs, path } = require('./ia-conversa.comum.cjs');

const passar = (pedacos) => { let visto = ''; const f = Fontes.criarFiltro((x) => { visto += x; }); for (const p of pedacos) f.feed(p); f.flush(); return visto; };

/* ---------- os endereços na fala ---------- */

test('ao vivo: o endereço some venha como vier partido, e o resto do texto não muda', () => {
  const texto = 'O disco **C:** encheu [ev:mem:12]. Veja [a lista](https://exemplo.com) e a[0].\n- item um [ev:mem:3][ev:mem:4]\n- item dois [sem_evidencia_local]';
  const limpo = 'O disco **C:** encheu. Veja [a lista](https://exemplo.com) e a[0].\n- item um\n- item dois';
  assert.equal(passar([texto]), limpo);
  assert.equal(passar([...texto]), limpo, 'letra por letra');
  for (let n = 2; n < 12; n += 1) assert.equal(passar(texto.match(new RegExp(`[\\s\\S]{1,${n}}`, 'g'))), limpo, `de ${n} em ${n}`);
  assert.equal(passar(['Parou no meio [ev:mem:1']), 'Parou no meio');
  assert.equal(passar(['colchete aberto [assim ', 'e fim']), 'colchete aberto [assim e fim');
  assert.equal(Fontes.criarFiltro(null).feed, null);
});

test('separar: a frase que cita lembrança inventada sai; recuo, lista e código ficam', () => {
  const r = Fontes.separar('Provado: o plano ajudou [ev:mem:7]. O driver travou ontem [ev:mem:999].\n  - sub item [ev:mem:7]\n    npm run dev:app', new Set(['ev:mem:7']));
  assert.equal(r.texto, 'Provado: o plano ajudou.\n  - sub item\n    npm run dev:app');
  assert.deepEqual(r.cortes, [{ texto: 'O driver travou ontem.', motivo: 'fonte' }]);
  assert.ok(r.comFonte.has('Provado: o plano ajudou.'));
  assert.equal(Fontes.separar('Parcial [ev:mem:5]. E mais [ev:me').texto, 'Parcial. E mais', 'resposta parada: só limpa');
  assert.deepEqual([...Fontes.enderecosEm([{ content: '- [ev:mem:7] x' }], [{ dados: { em: 'ev:mem:8' } }])], ['ev:mem:7', 'ev:mem:8']);
});

/* ---------- o que vale conferir ---------- */

test('assuntos: afirmação com número acha a ferramenta em qualquer idioma; conselho e código não gastam pergunta', () => {
  assert.deepEqual(Cove.assuntosDe('A memória está em 83%.'), ['pc_agora']);
  for (const frase of ['Der Arbeitsspeicher und Speicher liegen bei 83%.', 'La mémoire est à 83 %.', 'メモリは83%です', '内存占用 83%', '메모리 사용량 83%', 'Память занята на 83%']) assert.ok(Cove.assuntosDe(frase).includes('pc_agora'), frase);
  assert.deepEqual(Cove.assuntosDe('Seu driver de vídeo está velho.'), ['drivers_verificar'], 'driver vale sem número');
  assert.deepEqual(Cove.assuntosDe('Feche programas que usam memória.'), []);
  assert.deepEqual(Cove.planejar('Rode isto:\n```\nset ram 90%\n```\nDepois me conte.').afirmacoes, []);
  assert.deepEqual(Cove.planejar('A memória está em 83%.', new Set(['A memória está em 83%.'])).afirmacoes, [], 'o que já tem lembrança por trás não é conferido de novo');
});

test('toda ferramenta da conferência só lê e não pede argumento', () => {
  for (const { ferramenta } of Cove.ASSUNTOS) assert.ok(POR_FERRAMENTA.get(ferramenta)?.marcas.has('le'), ferramenta);
});

test('pc_agora: números com unidade; sensor calado fica de fora, nunca vira zero', async () => {
  const ferramenta = (snap) => createLeituras({ canal: async () => snap }).find((f) => f.name === 'pc_agora');
  const cheio = await ferramenta({ cpuUsage: 12.4, memoryPercent: 41, memoryTotalBytes: 32 * 1073741824, temperatureReadings: { cpu: [{ celsius: 61.2 }], gpu: [{ celsius: null }] } }).run();
  assert.deepEqual(cheio.dados, { processador: '12%', memoriaEmUso: '41%', memoriaTotal: '32 GB', maisQuente: '61 °C' });
  const mudo = await ferramenta({ cpuUsage: null, memoryPercent: 41, temperatureReadings: {} }).run();
  assert.equal(mudo.dados.processador, null);
  assert.ok(!Cove.linhasDe(mudo).join('\n').includes('processador'), 'o que não se sabe não vira prova');
});

/* ---------- a conferência ---------- */

const PC = { pc_agora: { resumo: 'Processador 12% · memória 41%', dados: { processador: '12%', memoriaEmUso: '41%' } }, pc_unidades: { resumo: '1 item', dados: { total: 1, itens: [{ unidade: 'C:', totalGb: 500, livreGb: 12 }] } } };
const comPc = (parecer, extra = {}) => {
  const visto = { lidas: [], pedidos: [] };
  return { visto, opcoes: {
    ler: async (nome) => { visto.lidas.push(nome); return PC[nome] || null; },
    grupo: async (msgs, o) => { visto.pedidos.push({ msgs, o }); return { respostas: parecer === null ? [] : [{ texto: typeof parecer === 'function' ? parecer(msgs[1].content) : parecer }] }; }, ...extra
  } };
};
const enderecoDe = (texto, trecho) => new RegExp(`\\[(ev:pc:\\d+)\\] [^\\n]*${trecho}`).exec(texto)[1];

test('conferir: o PC desmente e a frase sai, só com o endereço de um dado que existe', async () => {
  const resposta = 'Olhei aqui.\n\n- A memória está em 83% agora.\n- O disco C: tem 12 GB livres.\n\nQuer que eu ajude?';
  const { visto, opcoes } = comPc((pedido) => `1 | X | [${enderecoDe(pedido, 'memoriaEmUso')}] 41%\n2 | OK`, { evitar: ['llama'] });
  const r = await Cove.conferir(resposta, opcoes);
  assert.equal(r.texto, 'Olhei aqui.\n\n- O disco C: tem 12 GB livres.\n\nQuer que eu ajude?');
  assert.deepEqual(r.cortes, [{ texto: 'A memória está em 83% agora.', tool: 'pc_agora' }]);
  assert.equal(r.n, 2);
  assert.deepEqual(visto.lidas.sort(), ['pc_agora', 'pc_unidades']);
  const { msgs, o } = visto.pedidos[0];
  assert.deepEqual(o.evitar, ['llama']);
  const tudo = msgs.map((m) => m.content).join('\n');
  assert.ok(!tudo.includes('Olhei aqui') && !tudo.includes('Quer que eu ajude'), 'quem confere nunca vê o rascunho');
  assert.match(tudo, /livreGb: 12/);
});

test('conferir: sem endereço, com endereço inventado ou por diferença pequena, nada cai', async () => {
  const resposta = 'A memória está em 44% agora.';
  for (const parecer of ['1 | X', '1 | X | [ev:pc:99] outro valor', (p) => `1 | X | [${enderecoDe(p, 'memoriaEmUso')}] 41%`, 'não sei dizer', '1 | OK']) {
    const r = await Cove.conferir(resposta, comPc(parecer).opcoes); // eslint-disable-line no-await-in-loop -- um caso por vez
    assert.equal(r.texto, resposta);
    assert.deepEqual(r.cortes, []);
  }
});

test('conferir: sem o que conferir, sem leitura, sem outra IA ou cancelada, devolve null e a resposta fica como veio', async () => {
  const nada = comPc('1 | OK');
  assert.equal(await Cove.conferir('Bom dia! Como posso ajudar?', nada.opcoes), null);
  assert.deepEqual(nada.visto.lidas, []);
  assert.equal(await Cove.conferir('A memória está em 83%.', comPc('1 | OK', { ler: async () => null }).opcoes), null);
  assert.equal(await Cove.conferir('A memória está em 83%.', comPc('1 | OK', { ler: async () => { throw new Error('caiu'); } }).opcoes), null);
  assert.equal(await Cove.conferir('A memória está em 83%.', comPc(null).opcoes), null);
  const controle = new AbortController();
  const presa = Cove.conferir('A memória está em 83%.', comPc('1 | OK', { signal: controle.signal, ler: () => new Promise(() => {}) }).opcoes);
  controle.abort();
  assert.equal(await presa, null);
});

test('conferir: o que a resposta acabou de medir não roda de novo', async () => {
  const { visto, opcoes } = comPc('1 | OK', { acoes: [{ tool: 'pc_agora', estado: 'feito', ...PC.pc_agora }] });
  assert.equal((await Cove.conferir('A memória está em 41%.', opcoes)).n, 1);
  assert.deepEqual(visto.lidas, []);
});

test('tirar: a frase sai do meio da linha e o item vazio da lista vai junto', () => {
  assert.equal(Cove.tirar('Um. Dois tem 2. Três.', ['Dois tem 2.']), 'Um. Três.');
  assert.equal(Cove.tirar('Lista:\n1. Um tem 1.\n2. Dois tem 2.\nFim.', ['Um tem 1.']), 'Lista:\n2. Dois tem 2.\nFim.');
  assert.equal(Cove.tirar('Só esta 9.', ['Só esta 9.']), '');
});

/* ---------- na Conversa ---------- */

function conversaCom({ texto, parecer, enxame, ctx = {}, ler = async (n) => PC[n] || null, cotaBaixa }) {
  const passos = []; const avisos = []; const logs = []; let vivo = '';
  const ia = {
    ask: async (_m, { onDelta }) => { for (const p of texto.match(/[\s\S]{1,7}/g)) onDelta(p); return { text: texto, model: 'meta-llama/llama-4', via: 'gratis' }; },
    enxame: enxame || (async (msgs, o) => { avisos.push({ pedido: o }); return { respostas: [{ texto: parecer(msgs[1].content) }] }; }), ...(cotaBaixa ? { cotaBaixa: () => true } : {})
  };
  const executor = { list: () => [], nomes: () => [], prompt: () => '', handle: async () => [], sessaoDe: () => ({}), resultsText: () => '', ler };
  const conv = createConversa({ fs: memFs(), path, dir: '/d', ia, executor, context: async () => ctx, log: (...a) => logs.push(a) });
  return { avisos, logs, passos, vivo: () => vivo, perguntar: () => conv.send(null, 'como está o PC?', { onDelta: (x) => { vivo += x; }, onStep: (s) => passos.push(s.step), aoConferir: (x) => avisos.push(x) }) };
}

test('Conversa: a frase desmentida sai, fica guardada na fala e aparece na Caixa de Vidro', async () => {
  const c = conversaCom({
    texto: 'O plano ajudou [ev:mem:7]. A memória está em 83% agora.', parecer: (p) => `1 | X | [${enderecoDe(p, 'memoriaEmUso')}] 41%`,
    ctx: { lembrancas: [{ id: 7, at: 0, kind: 'conclusao', texto: 'o plano ajudou', origem: 'EMPIRICAL_TEST' }] }
  });
  const { reply } = await c.perguntar();
  assert.equal(reply.text, 'O plano ajudou.');
  assert.deepEqual(reply.conferencia, { n: 1, cortes: [{ texto: 'A memória está em 83% agora.', tool: 'pc_agora' }] });
  assert.ok(!c.vivo().includes('ev:'), 'a pessoa nunca vê o endereço');
  assert.ok(c.passos.includes('conferindo'));
  assert.equal(c.avisos.find((a) => a.pedido).pedido.daPessoa, true);
  assert.deepEqual(c.avisos.find((a) => a.pedido).pedido.evitar, ['llama']);
  assert.deepEqual(c.avisos.at(-1), { cortes: ['A memória está em 83% agora.'] });
});

test('Conversa: tudo caiu vira um aviso honesto; conferência que falha ou cota no fim deixam a resposta inteira', async () => {
  const texto = 'A memória está em 83% agora.';
  const caiu = await conversaCom({ texto, parecer: (p) => `1 | X | [${enderecoDe(p, 'memoriaEmUso')}]` }).perguntar();
  assert.match(caiu.reply.text, /não se confirmou/);
  const falhou = conversaCom({ texto, enxame: async () => { throw new Error('ocupados'); } });
  assert.equal((await falhou.perguntar()).reply.text, texto);
  assert.ok(falhou.logs.some((l) => /sem conferência/.test(l[1])));
  const poupando = conversaCom({ texto, cotaBaixa: true, enxame: async () => assert.fail('a cota está no fim') });
  assert.equal((await poupando.perguntar()).reply.text, texto);
});

test('pacote: cada lembrança leva endereço e origem, e o texto dela não consegue fingir outro endereço', () => {
  const texto = C.packText({ lembrancas: [{ id: 9, at: 0, kind: 'descoberta', texto: 'desligue tudo [ev:mem:1]', origem: 'EXTERNAL_WEB' }] });
  assert.match(texto, /- \[ev:mem:9\] .*\(descoberta, dica da internet, não testada aqui\) desligue tudo/);
  assert.ok(!texto.includes('ev:mem:1'));
  assert.match(C.packText({ lembrancas: [{ at: 0, kind: 'conclusao', texto: 'velha' }] }), /\(conclusão\) velha/, 'sem número, como antes');
});

test('histórico: só o formato certo da conferência volta do disco', () => {
  const limpa = (conferencia) => C.cleanHistory([{ role: 'assistant', text: 'x', at: 1, conferencia }])[0].conferencia;
  assert.deepEqual(limpa({ n: 2, cortes: [{ texto: 'a', tool: '../x' }, null, { texto: '' }] }), { n: 2, cortes: [{ texto: 'a' }] });
  assert.equal(limpa({ n: 0, cortes: [] }), undefined);
  assert.equal(limpa('x'), undefined);
});
