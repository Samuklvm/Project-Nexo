/*
 * A Caixa de Vidro no processo principal (v0.11.18, fatia 18.5d). A linha do tempo (src/cortex/live-stream.js) mora aqui
 * porque aqui se encontram as três fontes: o Cortex (neste processo ou no auxiliar), a IA e a Conversa com o barramento
 * MCP. A tela recebe por uma MessagePort só dela, em lotes; sem tela aberta, nada é enviado e nenhum relógio roda.
 *
 * criarMenteViva({ MessageChannelMain, testando, now }) →
 *   ver, contar          contar algo na linha do tempo; ler um assunto inteiro (para a Conversa)
 *   raciocinar(t, ask)   chama a IA com o raciocínio ao vivo no trace t, e com um cancelar que funciona
 *   conversa()           os avisos de uma pergunta na Conversa: { lembrou, agiu, conferindo, cortou, fim }
 *   abrir(webContents) / fechar()          a porta da tela
 *   saiu() / voltou()    a pessoa saiu e voltou: na volta, a tela ganha o "Enquanto você estava fora"
 */
'use strict';

const { createLiveStream } = require('../../src/cortex/live-stream.js');

const FORA_MIN_MS = 10 * 60 * 1000; // menos que isso não é "fora": é um café

/** O que saiu do barramento MCP → [estado, codigo]. Barrar e esperar a pessoa são a política conferindo. */
const ACOES = Object.freeze({
  feito: ['EXECUTANDO_FERRAMENTA', 'mcp.feito'], falhou: ['EXECUTANDO_FERRAMENTA', 'mcp.falhou'],
  bloqueado: ['VERIFICANDO_CRITICOS', 'mcp.barrado'], pendente: ['VERIFICANDO_CRITICOS', 'mcp.espera']
});

function criarMenteViva({ MessageChannelMain = null, testando = () => null, now = Date.now } = {}) {
  const linha = createLiveStream({ now });
  const pedidos = new Set(); // AbortController de cada pergunta dos ciclos à IA
  let porta = null; // { port, largar }
  let foraDesde = now(); // abrir o app conta como volta: ele pode ter ficado horas só na bandeja
  let seq = 0;

  /** Terminou o que estava à vista: volta a vigiar, ou ao teste que segue rodando por baixo. */
  const descansar = () => linha.ver({ estado: testando() ? 'TESTANDO_HIPOTESE' : 'VIGILANCIA_LOCAL' });

  async function raciocinar(trace, perguntar) {
    const id = trace || `ia-app-${(seq += 1)}`;
    if (!trace) linha.ver({ estado: 'RACIOCINANDO_LIVRE', codigo: 'ia.metodo', trace: id });
    const controle = new AbortController();
    pedidos.add(controle);
    try {
      return await perguntar({ signal: controle.signal, onThought: (pedaco) => linha.pensar(id, pedaco) });
    } finally { pedidos.delete(controle); linha.fechar(id); }
  }
  /** Corta as perguntas dos ciclos que ainda esperam a IA. → quantas eram */
  function cancelar() {
    const n = pedidos.size;
    for (const c of pedidos) c.abort();
    return n;
  }

  /**
   * A Conversa aparece pelo que faz, nunca pelo que diz: a pergunta e a resposta ficam só nela. A exceção é a frase que
   * a conferência tirou da resposta (0.11.20).
   */
  function conversa() {
    const trace = `conversa-${(seq += 1)}`;
    linha.ver({ estado: 'RACIOCINANDO_LIVRE', codigo: 'conversa.pensando', trace });
    return {
      lembrou: (n) => linha.ver({ estado: 'RECUPERANDO_MEMORIA', codigo: 'conversa.lembrou', trace, dados: { n } }),
      agiu: (acao) => {
        const [estado, codigo] = ACOES[acao?.estado] || ['EXECUTANDO_FERRAMENTA', null]; // sem estado ainda: começou agora
        linha.ver({ estado, codigo, trace, cortes: acao?.estado === 'bloqueado' ? [acao.resumo] : null, dados: { acao: acao?.tool } });
      },
      conferindo: () => linha.ver({ estado: 'VERIFICANDO_CRITICOS', codigo: 'conversa.conferindo', trace }),
      cortou: (cortes) => linha.ver({ estado: 'VERIFICANDO_CRITICOS', codigo: 'ia.cortou', trace, cortes }),
      fim: descansar
    };
  }

  function mandar(msg) { try { porta?.port.postMessage(msg); } catch { fechar(); } }

  function mandarFora() {
    if (!porta || foraDesde === null || now() - foraDesde < FORA_MIN_MS) return;
    const resumo = linha.resumo(foraDesde);
    foraDesde = null;
    if (resumo.total) mandar({ tipo: 'fora', resumo });
  }

  /** Uma porta por vez: a tela que reabre (ou recarrega) toma o lugar da anterior. */
  function abrir(webContents) {
    if (!MessageChannelMain || !webContents || webContents.isDestroyed?.()) return false;
    fechar();
    const { port1, port2 } = new MessageChannelMain();
    const minha = { port: port1, largar: () => {} };
    porta = minha;
    port1.on('message', (e) => { if (e?.data?.tipo === 'mais') mandar({ tipo: 'pagina', ...linha.pagina(Number(e.data.antes) || 0) }); });
    port1.on('close', () => { if (porta === minha) fechar(); });
    port1.start();
    webContents.postMessage('mente:porta', null, [port2]);
    minha.largar = linha.conectar(mandar);
    mandarFora();
    return true;
  }
  function fechar() {
    const antiga = porta;
    porta = null;
    if (!antiga) return false;
    antiga.largar();
    try { antiga.port.close(); } catch { /* já fechou do outro lado */ }
    return true;
  }

  const saiu = () => { if (foraDesde === null) foraDesde = now(); };
  /** Voltou logo: não conta como ausência. Voltou depois: espera a tela da Caixa de Vidro abrir para mostrar. */
  const voltou = () => { if (foraDesde !== null && now() - foraDesde < FORA_MIN_MS) foraDesde = null; else mandarFora(); };

  /** Para a linha discreta da Conversa: o estado e, fora da vigia, o que ele está fazendo. */
  function agora() {
    const { nome, desde } = linha.estado();
    const e = linha.ultimo();
    return { estado: nome, desde, evento: nome !== 'VIGILANCIA_LOCAL' && e?.estado === nome ? { n: e.n, codigo: e.codigo, dados: e.dados } : null };
  }

  return { abrir, agora, cancelar, contar: linha.contar, conversa, fechar, raciocinar, saiu, ver: linha.ver, voltou };
}

module.exports = { FORA_MIN_MS, criarMenteViva };
