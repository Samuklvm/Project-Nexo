/*
 * Voltar atrás na conversa (v0.11.19, fatia 19.3, item 50): a pessoa escolhe uma pergunta e a conversa recomeça dali.
 *
 *  - Nada se perde na hora: o trecho que saiu vira um ponto guardado por 30 dias (conversa-pontos.json, só neste PC), e
 *    "Trazer de volta" troca um pelo outro. Editar a última pergunta também guarda a versão anterior.
 *  - Voltar a conversa não mexe no PC: um ajuste feito no trecho que saiu continua valendo até a pessoa clicar em
 *    desfazer. Enquanto vale, a próxima IA fica sabendo dele (acoesDe entra no quadro da conversa).
 *  - Apagar a conversa apaga os pontos dela.
 *
 * ponto: { id, conv, de, antes, at, msgs }. de é a posição da conversa em que o trecho se encaixa; antes, a hora da fala
 * logo antes dele. Se a conversa seguiu por outro caminho, essa fala é outra e o trecho não tem onde voltar.
 */
'use strict';

const Conversa = require('../src/ia/conversa.js');

const DIAS = 30;
const VALE_MS = DIAS * 86400000;
const MAX = 60;

function createPontos({ fs, path, dir, now = Date.now, log = () => {} }) {
  const FILE = () => path.join(dir, 'conversa-pontos.json');
  let pontos = [];
  let lido = false;
  let seq = 0;
  let escrevendo = Promise.resolve();

  const vale = (p) => p.msgs.length && now() - p.at < VALE_MS;
  const limpar = () => {
    pontos = pontos.filter(vale);
    if (pontos.length > MAX) { const teto = pontos.map((p) => p.at).sort((a, b) => b - a)[MAX - 1]; pontos = pontos.filter((p) => p.at >= teto).slice(0, MAX); }
  };
  function conferir(p) {
    if (!p || typeof p.id !== 'string' || typeof p.conv !== 'string' || !Number.isInteger(p.de) || p.de < 0 || !Number.isFinite(p.at)) return null;
    return { id: p.id.slice(0, 40), conv: p.conv.slice(0, 40), de: p.de, antes: Number.isFinite(p.antes) ? p.antes : 0, at: p.at, msgs: Conversa.cleanHistory(p.msgs) };
  }
  async function carregar() {
    if (lido) return;
    lido = true;
    try { pontos = (JSON.parse(await fs.readFile(FILE(), 'utf8')).pontos || []).map(conferir).filter(Boolean); } catch { pontos = []; }
    limpar();
  }
  function gravar() {
    limpar();
    const dados = JSON.stringify({ v: 1, pontos });
    escrevendo = escrevendo.then(async () => {
      await fs.writeFile(`${FILE()}.tmp`, dados, 'utf8');
      await fs.rename(`${FILE()}.tmp`, FILE());
    }).catch((e) => log('conversa', `não gravou os pontos da conversa: ${e && e.message}`, 'aviso'));
    return escrevendo;
  }

  const da = (conv) => pontos.filter((p) => p.conv === conv && vale(p));
  const antesDe = (c, de) => c.msgs[de - 1]?.at || 0;
  const encaixa = (c, p) => p.de <= c.msgs.length && antesDe(c, p.de) === p.antes;
  /** Tira da conversa tudo a partir de `de` e guarda. */
  function cortar(c, de) {
    const msgs = c.msgs.slice(de);
    c.msgs = c.msgs.slice(0, de);
    if (c.resumoAte > de) delete c.resumoAte;
    if (!msgs.length) return null;
    seq += 1;
    const ponto = { id: `p${now().toString(36)}${seq.toString(36)}`, conv: c.id, de, antes: antesDe(c, de), at: now(), msgs };
    pontos.unshift(ponto);
    return ponto;
  }
  /** O trecho guardado volta para o lugar dele. O que estava ali fica no fim da fila: clicar de novo passa por todas as versões. */
  function trazer(c, id) {
    const p = da(c.id).find((x) => x.id === id);
    if (!p || !encaixa(c, p)) return false;
    const saiu = cortar(c, p.de);
    c.msgs = [...c.msgs, ...p.msgs];
    pontos = [...pontos.filter((x) => x !== p && x !== saiu), ...(saiu ? [saiu] : [])];
    return true;
  }
  /** A conversa perdeu as `n` falas mais antigas (passou do teto): os pontos descem junto. */
  function deslocar(conv, n) {
    if (n > 0) pontos = pontos.map((p) => (p.conv === conv ? { ...p, de: p.de - n } : p)).filter((p) => p.de >= 0);
  }
  const apagarDa = (conv) => { pontos = pontos.filter((p) => p.conv !== conv); };

  const acoes = (p) => p.msgs.flatMap((m) => m.acoes || []);
  const temVolta = (a) => a.estado === 'feito' && Boolean(a.desfazer);
  /** O que foi feito no PC em trechos que saíram e continua valendo, do mais antigo ao mais novo. */
  const acoesDe = (conv) => da(conv).flatMap(acoes).sort((a, b) => a.at - b.at).filter((a) => a.estado === 'feito' && a.classe !== 'leitura');
  /** Desfaz os ajustes de um trecho guardado, do último para o primeiro. -> { feitos, falhas } */
  async function desfazer(conv, id, responder) {
    const p = da(conv).find((x) => x.id === id);
    const alvos = p ? acoes(p).filter(temVolta).reverse() : [];
    let feitos = 0;
    for (const a of alvos) {
      const depois = await responder(a, 'desfazer').catch(() => a); // eslint-disable-line no-await-in-loop -- um por vez, na ordem
      if (depois.estado === 'desfeito') feitos += 1;
      p.msgs = p.msgs.map((m) => (m.acoes?.includes(a) ? { ...m, acoes: m.acoes.map((x) => (x === a ? depois : x)) } : m));
    }
    if (p) p.msgs = Conversa.cleanHistory(p.msgs);
    return { feitos, falhas: alvos.length - feitos };
  }

  /** O que a tela mostra: a próxima versão de cada lugar da conversa. */
  function resumo(c) {
    const vistos = new Set();
    return da(c.id).filter((p) => encaixa(c, p) && !vistos.has(p.de) && vistos.add(p.de))
      .map((p) => ({ id: p.id, de: p.de, n: p.msgs.length, ate: p.at + VALE_MS, ajustes: acoes(p).filter(temVolta).length }));
  }
  return { acoesDe, apagarDa, carregar, cortar, desfazer, deslocar, gravar, resumo, trazer };
}

module.exports = { DIAS, MAX, createPontos };
