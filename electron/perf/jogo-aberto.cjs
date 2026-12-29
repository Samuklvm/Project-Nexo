/*
 * O PC arrumado para o jogo aberto (v0.11.20, item 62): os núcleos certos para o jogo, os programas de fundo no modo de
 * eficiência (e, desde a 0.11.21, as páginas que ninguém vê e as peças escondidas do Nexo: perf/ecoqos.cjs) e o modo de
 * energia no máximo. Um programa de criação na frente (perf/tipos-de-app.cjs) recebe o mesmo, menos os núcleos. Tudo temporário: volta quando o jogo fecha, e o coletor desfaz sozinho se o
 * Nexo cair (sensor-host/JogoAberto.cs).
 *
 * Um programa que não deixa ser ajustado (acesso negado, o jeito de vários anti-cheats) é anotado pelo número do processo
 * e nunca é perguntado de novo. Com um anti-cheat aberto, o processo do jogo nem é tocado.
 *
 *   createJogoAberto({ eventos, ligado, ocupado, aoMudar }) → { comecou(jogo), terminou(), pecas(), aoSair(), ultimo() }
 *     eventos   → win-events-s1.cjs (a conversa com o coletor)
 *     ocupado() → um teste do Nexo está medindo o PC agora: nada muda
 *     silencio() → é hora de silêncio (perf/silencio.cjs): o modo de energia fica como a pessoa deixou
 *     memoria   → { ligada(), cuidar(lida, pid) } de perf/memoria-de-espera.cjs
 *     pecasDoNexo() → os números das peças do Nexo que podem andar devagar agora; pecas() manda a lista de novo
 *     aoMudar(resumo) → { nome, em, aberto, nucleos, fundo, abas, energia, memoria }: memoria em bytes soltos neste jogo
 */
const { FUNDO, escolherNucleos } = require('./topology-scheduler.cjs');
const { MELHOR_DESEMPENHO, porqueNao } = require('./power-overlay.cjs');
const { PAGINAS } = require('./ecoqos.cjs');

const ESPERA_MS = 5000;
const RONDA_MS = 2 * 60000; // um atualizador que abriu no meio do jogo também entra
const ACESSO_NEGADO = 5;
const MAX_NEGADOS = 200;
const SAIDA_MS = 1500;

function createJogoAberto({ eventos, ligado = () => true, ocupado = () => false, silencio = () => false, memoria = null, pecasDoNexo = () => [], aoMudar = () => {}, agora = Date.now, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let conversa = null;
  let pergunta = null; // { fato, responder }
  let relogio = null;
  let resumo = null;
  let fila = Promise.resolve();
  const negados = new Set();
  const emFila = (tarefa) => { const feita = fila.then(tarefa); fila = feita.catch(() => {}); return feita; };

  function parar() {
    clearTimer(relogio);
    relogio = null;
    conversa = null;
    pergunta?.responder(null);
    if (resumo?.aberto) { resumo.aberto = false; aoMudar(contar()); }
  }
  /** Uma pergunta por vez; sem resposta no prazo, null. */
  function pedir(fato, resto = '') {
    if (!conversa) return Promise.resolve(null);
    return new Promise((resolve) => {
      const prazo = setTimer(() => pergunta?.responder(null), ESPERA_MS);
      pergunta = { fato, responder: (dado) => { clearTimer(prazo); pergunta = null; resolve(dado); } };
      conversa.pedir(`${fato}${resto && ` ${resto}`}`);
    });
  }
  const abrir = () => eventos.abrir({ jogo: true, aoLer: (lida) => { if (lida.fato === pergunta?.fato || lida.fato === 'erro') pergunta?.responder(lida.fato === 'erro' ? null : lida); }, aoSair: parar });

  const total = async (fato, nomes) => (await pedir(fato, nomes.join(';')))?.total;
  const pecas = () => pedir('nexo', pecasDoNexo().join(','));

  async function nucleos({ pid, tipo }, pc) {
    if (tipo) return 'nao-e-jogo';
    if (pc.antiCheat) return 'anti-cheat';
    if (negados.has(pid)) return 'negado';
    const { motivo, ids } = escolherNucleos(pc);
    if (!ids.length) return motivo;
    const feito = await pedir('nucleos', `${pid} ${ids.join(',')}`);
    if (feito?.erro === 0) return motivo;
    if (feito?.erro !== ACESSO_NEGADO) return 'recusado';
    if (negados.size >= MAX_NEGADOS) negados.clear();
    negados.add(pid);
    return 'negado';
  }
  async function energia(lida) {
    const nao = porqueNao(lida);
    if (nao) return nao;
    if (silencio()) return 'silencio';
    return (await pedir('energia', MELHOR_DESEMPENHO))?.ok ? 'subiu' : 'recusado';
  }
  /** Ao abrir o jogo e a cada ronda. Quem olha se o jogo está na frente é o cuidar(). */
  async function espera() {
    if (!memoria?.ligada() || resumo.nucleos === 'nao-e-jogo') return 0;
    const lida = await pedir('memoria');
    return lida ? memoria.cuidar(lida, resumo.pid) : 0;
  }
  function contar({ pid: _pid, ...visto } = resumo) { return visto; }
  function rondar() {
    relogio = setTimer(() => {
      void emFila(async () => {
        if (!conversa) return;
        const [antes, antesAbas] = [resumo.fundo, resumo.abas];
        resumo.fundo = (await total('fundo', FUNDO)) ?? antes;
        resumo.abas = (await total('abas', PAGINAS)) ?? antesAbas;
        const solta = await espera();
        if (resumo.fundo !== antes || resumo.abas !== antesAbas || solta) {
          resumo.memoria += solta;
          aoMudar(contar());
        }
        if (conversa) rondar();
      });
    }, RONDA_MS);
    relogio?.unref?.();
  }

  async function arrumar(jogo) {
    if (conversa) await desfazer(); // outro jogo abriu, ou o mesmo depois de uma queda do observador
    if (!ligado() || ocupado() || !eventos?.disponivel()) return null;
    conversa = abrir();
    const pc = await pedir('ler');
    if (!pc) { await desfazer(); return null; }
    const fundo = (await total('fundo', FUNDO)) || 0;
    const abas = (await total('abas', PAGINAS)) || 0;
    await pecas();
    resumo = { pid: jogo.pid, nome: String(jogo.name || '').slice(0, 80), em: agora(), aberto: true, nucleos: await nucleos(jogo, pc), fundo, abas, energia: await energia(pc.energia), memoria: 0 };
    resumo.memoria = await espera();
    if (conversa) rondar(); else resumo.aberto = false; // o coletor caiu no meio
    aoMudar(contar());
    return contar();
  }
  async function desfazer() {
    if (!conversa) return;
    const aberta = conversa;
    clearTimer(relogio);
    await pedir('fim'); // só fecha depois da resposta: o último a fechar encerra o coletor, e ele precisa desfazer antes
    parar();
    aberta.fechar();
  }

  return {
    comecou: (jogo) => emFila(() => arrumar(jogo)),
    terminou: () => emFila(desfazer),
    /** A janela do Nexo entrou ou saiu da frente. */
    pecas: () => emFila(async () => { if (conversa) await pecas(); }),
    /** O Nexo está fechando, e o coletor cai junto com ele: null se não há o que desfazer, ou a espera (curta) por isso. */
    aoSair() {
      if (!conversa) return null;
      aoMudar = () => {};
      let prazo;
      return Promise.race([emFila(desfazer), new Promise((resolve) => { prazo = setTimer(resolve, SAIDA_MS); })]).finally(() => clearTimer(prazo));
    },
    ultimo: () => (resumo ? contar() : null)
  };
}

module.exports = { createJogoAberto };
