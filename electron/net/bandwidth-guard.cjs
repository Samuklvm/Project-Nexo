/*
 * Download grande espera a hora certa (v0.11.21, A11): numa internet medida (celular, plano com limite) ou com um jogo
 * aberto, ele para e continua sozinho depois. A pessoa pode mandar baixar assim mesmo.
 *
 *   createGuarda({ lerMedida, jogoAberto }) →
 *     porque(id)                              → Promise<'' | 'medida' | 'jogo'>
 *     esperar(id, { parou, aoEsperar })       → Promise   volta quando pode baixar, ou quando parou() é verdade
 *     esperarJogo({ parou, aoEsperar })       → Promise   só o jogo segura, e sem "mesmo assim": instalar driver com jogo aberto apaga a tela dele
 *     jogo()                                  → true com um jogo aberto
 *     seguir(id) / largar(id) / acordar()     "baixar assim mesmo"; fim do download; quem espera olha de novo agora
 *     vigiar(id, { parou, pausar, continuar }) → Promise   para o download que o Electron faz
 *     criarVigia(id)                          → () => ''|motivo   para dentro do laço do download: nunca espera nada
 *
 *   lerMedidaDoWindows(coletor) / lerMedidaDoLinux(run, achar) → Promise<true | false | null>   null: não deu para saber
 */
'use strict';

const VALE_MS = 15000;
const OLHAR_MS = 5000;

function createGuarda({ lerMedida, jogoAberto, now = Date.now, olharMs = OLHAR_MS, valeMs = VALE_MS }) {
  const liberados = new Set();
  const dormindo = new Set();
  let lido = { em: -Infinity, medida: null };
  let lendo = null;

  async function medida() {
    if (now() - lido.em < valeMs) return lido.medida === true;
    lendo ||= Promise.resolve().then(lerMedida).catch(() => null).then((valor) => { lido = { em: now(), medida: valor }; lendo = null; });
    await lendo;
    return lido.medida === true;
  }
  async function porque(id) {
    if (liberados.has(id)) return '';
    if (await medida()) return liberados.has(id) ? '' : 'medida';
    return jogoAberto() && !liberados.has(id) ? 'jogo' : '';
  }
  const dormir = () => new Promise((pronto) => {
    const fim = () => { clearTimeout(relogio); dormindo.delete(fim); pronto(); };
    const relogio = setTimeout(fim, olharMs);
    dormindo.add(fim);
  });
  const acordar = () => { for (const fim of [...dormindo]) fim(); };

  const jogo = () => Boolean(jogoAberto());
  async function esperarAte(lerMotivo, { parou = () => false, aoEsperar = () => {} } = {}) {
    let dito = '';
    while (!parou()) {
      const motivo = await lerMotivo();
      if (!motivo || parou()) return;
      if (motivo !== dito) aoEsperar(motivo);
      dito = motivo;
      await dormir();
    }
  }
  const esperar = (id, opcoes) => esperarAte(() => porque(id), opcoes);
  const esperarJogo = (opcoes) => esperarAte(async () => (jogo() ? 'jogo' : ''), opcoes);
  /** Para um download que outro programa faz (o do Electron): pausa e continua até acabar. */
  async function vigiar(id, { parou, pausar, continuar }) {
    while (!parou()) {
      let pausado = false;
      await esperar(id, { parou, aoEsperar: (motivo) => { pausado = true; pausar(motivo); } });
      if (parou()) return;
      if (pausado) continuar();
      await dormir();
    }
  }
  function criarVigia(id) {
    let olhou = now();
    let motivo = '';
    return () => {
      if (now() - olhou >= olharMs) { olhou = now(); porque(id).then((novo) => { motivo = novo; }, () => {}); }
      return motivo;
    };
  }
  return { acordar, criarVigia, esperar, esperarJogo, jogo, largar: (id) => { liberados.delete(id); acordar(); }, medida, porque, seguir: (id) => { liberados.add(id); acordar(); }, vigiar };
}

/** NLM_CONNECTION_COST: 1 = sem limite. Medida: 2 (franquia), 4 (paga pelo uso), 0x10000 (passou do limite), 0x40000 (roaming). */
const MEDIDA = 0x2 | 0x4 | 0x10000 | 0x40000;
async function lerMedidaDoWindows(coletor) {
  const custo = Number(JSON.parse(await coletor(['--net-cost'])));
  return Number.isInteger(custo) && custo > 0 ? (custo & MEDIDA) !== 0 : null;
}

/** NetworkManager, propriedade Metered: 1 sim, 2 não, 3 parece que sim, 4 parece que não, 0 não sabe. */
async function lerMedidaDoLinux(run, achar) {
  const busctl = achar('busctl');
  if (!busctl) return null;
  const r = await run(busctl, ['get-property', 'org.freedesktop.NetworkManager', '/org/freedesktop/NetworkManager', 'org.freedesktop.NetworkManager', 'Metered'], 4000);
  const n = /^u (\d)\s*$/.exec(String(r?.stdout || ''))?.[1];
  return n === '1' || n === '3' ? true : n === '2' || n === '4' ? false : null;
}

module.exports = { createGuarda, lerMedidaDoLinux, lerMedidaDoWindows };
