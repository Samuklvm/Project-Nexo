/*
 * Perfis por jogo (0.11.19, item 66): o plano de energia que a pessoa escolheu para um jogo vale só enquanto ele está
 * aberto. O plano de antes vai para o disco ANTES da troca; se o Nexo cair no meio, a próxima abertura devolve. Quem
 * trocar de plano no meio do jogo manda: o Nexo só desfaz o que ele mesmo fez. Nada aqui encosta no processo do jogo.
 * Entrada e saída são injetadas; quem liga no app é electron/ipc/perfis-jogo.cjs.
 */
const MAX_JOGOS = 200;
const MAX_TENTATIVAS = 5;

const texto = (v, max) => (typeof v === 'string' && v && v.length <= max ? v : null);

/** O que veio do disco, só com o que tem a forma certa. */
function sanear(cru) {
  const jogos = {};
  for (const [id, p] of Object.entries(cru?.jogos || {}).slice(0, MAX_JOGOS)) {
    if (texto(id, 80) && texto(p?.plano, 60)) jogos[id] = { nome: texto(p.nome, 80) || '', plano: p.plano, planoNome: texto(p.planoNome, 80) || '' };
  }
  const a = cru?.aberto;
  const aberto = texto(a?.id, 80) && texto(a.antes, 60) && texto(a.depois, 60)
    ? { id: a.id, nome: texto(a.nome, 80) || '', pid: Number(a.pid) || 0, antes: a.antes, depois: a.depois, antesNome: texto(a.antesNome, 80) || '', depoisNome: texto(a.depoisNome, 80) || '', em: Number(a.em) || 0, tentativas: Number(a.tentativas) || 0 }
    : null;
  return { jogos, aberto };
}

/**
 * `listar()` devolve [{ guid, name }]; `ativo()` o identificador do plano em uso (null quando não deu para ler);
 * `trocar(guid)` lança se o sistema recusar; `ocupado()` diz se um teste do Nexo está usando o plano agora.
 */
function createPerfis({ ler, gravar, listar, ativo, trocar, ocupado = () => false, vivo = () => true, aoMudar = () => {}, agora = Date.now }) {
  let estado = null;
  let fila = Promise.resolve();
  const cur = () => { estado ??= sanear(ler()); return estado; };
  const salvar = () => gravar(cur());
  /** Uma coisa por vez: o jogo pode fechar enquanto o plano ainda está sendo trocado. */
  const emFila = (tarefa) => { const feita = fila.then(tarefa); fila = feita.catch(() => {}); return feita; };
  const avisar = (tipo, aberto) => aoMudar({ tipo, id: aberto.id, nome: aberto.nome, antes: aberto.antesNome, depois: aberto.depoisNome });

  function largar(tipo) {
    const { aberto } = cur();
    estado.aberto = null;
    salvar();
    avisar(tipo, aberto);
    return tipo;
  }
  async function devolver() {
    const { aberto } = cur();
    if (!aberto) return 'nada';
    if (ocupado()) return 'ocupado';
    try {
      const agoraVale = await ativo();
      if (!agoraVale) throw new Error('plano-nao-lido');
      if (agoraVale !== aberto.depois) return largar('da-pessoa');
      await trocar(aberto.antes);
    } catch (error) {
      aberto.tentativas += 1;
      if (aberto.tentativas >= MAX_TENTATIVAS) return largar('nao-voltou');
      salvar();
      throw error;
    }
    return largar('voltou');
  }
  async function ligar(jogo) {
    const perfil = Object.hasOwn(cur().jogos, jogo.gameId || '') ? cur().jogos[jogo.gameId] : null;
    if (estado.aberto?.id === jogo.gameId) { estado.aberto.pid = jogo.pid; salvar(); return 'ja'; }
    if (estado.aberto && await devolver() === 'ocupado') return 'ocupado';
    if (!perfil) return 'sem-perfil';
    if (ocupado()) return 'ocupado';
    const planos = await listar();
    const alvo = planos.find((p) => p.guid === perfil.plano);
    if (!alvo) return 'sumiu';
    const antes = await ativo();
    if (!antes) return 'nao-lido';
    if (antes === alvo.guid) return 'ja';
    estado.aberto = { id: jogo.gameId, nome: perfil.nome || jogo.name || '', pid: Number(jogo.pid) || 0, antes, depois: alvo.guid, antesNome: planos.find((p) => p.guid === antes)?.name || '', depoisNome: alvo.name, em: agora(), tentativas: 0 };
    salvar();
    try { await trocar(alvo.guid); }
    catch (error) { estado.aberto = null; salvar(); throw error; }
    avisar('entrou', estado.aberto);
    return 'entrou';
  }

  return {
    temPerfil: () => Object.keys(cur().jogos).length > 0,
    ver: (id) => ({ perfil: Object.hasOwn(cur().jogos, id) ? { ...cur().jogos[id] } : null, valendo: cur().aberto?.id === id }),
    aberto: () => (cur().aberto ? { ...cur().aberto } : null),
    comecou: (jogo) => emFila(() => ligar(jogo)),
    terminou: () => emFila(devolver),
    /** Confere de tempos em tempos: o observador pode ter caído, ou um teste estava usando o plano quando o jogo fechou. */
    conferir: () => emFila(() => (cur().aberto && !vivo(cur().aberto.pid) ? devolver() : 'nada')),
    /** `plano` nulo tira o perfil. Com o jogo aberto, o plano de antes volta primeiro. */
    guardar: (jogo, plano) => emFila(async () => {
      if (plano && !Object.hasOwn(cur().jogos, jogo.id) && Object.keys(cur().jogos).length >= MAX_JOGOS) throw new Error('perfis-demais');
      if (cur().aberto?.id === jogo.id) await devolver();
      if (plano) estado.jogos[jogo.id] = { nome: String(jogo.name || '').slice(0, 80), plano: plano.guid, planoNome: String(plano.name || '').slice(0, 80) };
      else delete estado.jogos[jogo.id];
      salvar();
    }),
    /** O Nexo está fechando com o jogo aberto: devolve já, sem esperar (as duas funções são síncronas). */
    aoSair({ ativo: ativoJa, trocar: trocarJa }) {
      const aberto = estado?.aberto;
      if (!aberto || ocupado()) return false;
      try { if (ativoJa() === aberto.depois) trocarJa(aberto.antes); } catch { return false; } // fica anotado; a próxima abertura devolve
      estado.aberto = null;
      salvar();
      return true;
    }
  };
}

module.exports = { createPerfis, sanear, MAX_JOGOS, MAX_TENTATIVAS };
