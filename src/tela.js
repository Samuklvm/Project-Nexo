/*
 * O caminho do quadro até a tela (v0.11.20, itens 43 a 45, 48 e 49). Funções puras, usadas pelo medidor de FPS, pela
 * Caixa-Preta e pelo relatório da sessão.
 *
 *   limites(hz)                       o que é um quadro ruim NESTE monitor: em 240 Hz, 20 ms já são cinco telas perdidas
 *   caminho(modo)                     PresentMode do PresentMon → 'direto' (o jogo entrega à tela) ou 'composto' (passa pelo Windows)
 *   sobreposicoes(nomes)              programas abertos que desenham por cima do jogo
 *   voltas({ samples, probes, jogo }) cada ida e volta do Alt+Tab, com a fluidez de antes e de depois
 *   achados(sessao)                   os quatro assuntos acima e os dois blocos do processador, no formato de session.js
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./i18n.js'));
  else root.NexoTela = factory(root.NexoI18n);
})(typeof self !== 'undefined' ? self : this, function ({ t, tp, fmtNumber, fmtList }) {
  const finite = (v) => typeof v === 'number' && Number.isFinite(v);
  const entre = (v, min, max) => Math.min(max, Math.max(min, v));
  const inteiro = (v) => fmtNumber(v, { maximumFractionDigits: 0 });

  /* ---------- 48: a régua é o monitor ---------- */
  const HZ_COMUM = 60;
  /** Em 60 Hz, os valores de sempre; quanto mais rápido o monitor, menor a falha que se nota. */
  function limites(hz) {
    const passo = 1000 / entre(finite(hz) ? hz : HZ_COMUM, HZ_COMUM, 360);
    return {
      engasgoMs: entre(3 * passo, 12, 30), // dentro da média da sessão
      olhoMs: entre(4 * passo, 16, 40), // a pessoa apertou "Travou agora!": o que ela pode ter visto
      travadaMs: entre(15 * passo, 80, 250) // vira incidente sozinho
    };
  }

  /* ---------- 44: direto na tela ou pelo compositor ---------- */
  const lidos = new Map(); // seis textos possíveis, centenas de quadros por segundo
  function classe(texto) {
    if (/^hardware/i.test(texto)) return 'direto';
    return /^composed/i.test(texto) ? 'composto' : null;
  }
  function caminho(modo) {
    const texto = String(modo ?? '').trim();
    if (!lidos.has(texto)) {
      if (lidos.size > 32) lidos.clear();
      lidos.set(texto, classe(texto));
    }
    return lidos.get(texto);
  }

  /* ---------- 45: quem desenha por cima ---------- */
  // certo: aberto = desenhando. talvez: o programa fica aberto mesmo com a sobreposição desligada.
  const POR_CIMA = [
    { nome: 'RivaTuner (RTSS)', certo: true, processos: ['rtss'] },
    { nome: 'Steam', certo: true, processos: ['gameoverlayui', 'gameoverlayui64'] },
    { nome: 'NVIDIA', certo: true, processos: ['nvidia overlay', 'nvidia share'] },
    { nome: 'Epic Games', certo: true, processos: ['eosoverlayrenderer-win64-shipping'] },
    { nome: 'Overwolf', certo: true, processos: ['overwolf'] },
    { nome: 'Discord', certo: false, processos: ['discord', 'discordptb', 'discordcanary'] },
    { nome: 'AMD', certo: false, processos: ['amdrsserv'] }
  ];
  const PROCESSOS_POR_CIMA = POR_CIMA.flatMap((p) => p.processos);
  function sobreposicoes(nomes) {
    const abertos = new Set((Array.isArray(nomes) ? nomes : []).map((n) => String(n).toLowerCase().replace(/\.exe$/, '')));
    return POR_CIMA.filter((p) => p.processos.some((nome) => abertos.has(nome))).map(({ nome, certo }) => ({ nome, certo }));
  }
  /** Empilhadas: duas que com certeza desenham, ou três contando as que talvez. */
  const empilhadas = (lista) => lista.filter((p) => p.certo).length >= 2 || lista.length >= 3;

  /* ---------- 49: depois do Alt+Tab ---------- */
  const ANTES_MS = 60000;
  const ACOMODA_MS = 10000; // o jogo recarrega texturas ao voltar: isso passa e não conta
  const MINIMO = 20; // segundos medidos de cada lado
  const CAIU = 0.85;
  const PIOROU = 1.5;
  const mediana = (xs) => { const s = xs.filter(finite).sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
  const media = (xs) => { const s = xs.filter(finite); return s.length ? s.reduce((a, v) => a + v, 0) / s.length : null; };
  const lado = (lista) => ({ n: lista.filter((s) => finite(s.fps)).length, fps: mediana(lista.map((s) => s.fps)), piorMs: mediana(lista.map((s) => s.piorMs)), composto: media(lista.map((s) => s.composto)) });

  function voltas({ samples = [], probes = [], jogo = null, hz = null }) {
    if (!jogo) return [];
    const saidas = [];
    let naFrente = null; // desde a última leitura com o jogo na frente
    let fora = null;
    for (const p of probes) {
      if (!p.fg?.name) continue; // sem leitura não é saída
      if (p.fg.name !== jogo) { if (naFrente !== null && fora === null) fora = naFrente; continue; }
      if (fora !== null) { saidas.push({ saiu: fora, voltou: p.t }); fora = null; }
      naFrente = p.t;
    }
    return saidas.flatMap(({ saiu, voltou }, i) => {
      const inicio = Math.max(saiu - ANTES_MS, i ? saidas[i - 1].voltou + ACOMODA_MS : -Infinity);
      const fim = Math.min(voltou + ACOMODA_MS + ANTES_MS, saidas[i + 1]?.saiu ?? Infinity);
      const antes = lado(samples.filter((s) => s.t > inicio && s.t <= saiu));
      const depois = lado(samples.filter((s) => s.t > voltou + ACOMODA_MS && s.t <= fim));
      if (antes.n < MINIMO || depois.n < MINIMO) return [];
      const engasgou = finite(antes.piorMs) && finite(depois.piorMs) && depois.piorMs >= PIOROU * antes.piorMs && depois.piorMs >= limites(hz).engasgoMs;
      const mudouCaminho = finite(antes.composto) && finite(depois.composto) && antes.composto < 0.2 && depois.composto > 0.8;
      return [{ saiu, voltou, antes, depois, caiu: depois.fps <= CAIU * antes.fps || engasgou, mudouCaminho }];
    });
  }

  /* ---------- Os achados do relatório ---------- */
  function daTela(fps, camadas) {
    const composto = fps?.tela?.composto;
    if (!(composto >= 0.3)) return null;
    return { id: 'tela-composta', severity: 'info', title: t('cortex.tela.composta'), detail: t('cortex.tela.compostaDetalhe'),
      evidence: [t('cortex.tela.compostaParte', { parte: inteiro(composto * 100) }), ...(camadas.length ? [t('cortex.tela.porCimaAbertos', { lista: fmtList(camadas.map((p) => p.nome)) })] : [])],
      limits: [t('cortex.tela.compostaLimite')], confidence: 85 };
  }
  function dasCamadas(camadas, fps) {
    if (!empilhadas(camadas)) return null;
    const engasga = fps && fps.p1LowFps < 0.6 * fps.avgFps;
    const talvez = camadas.filter((p) => !p.certo).map((p) => p.nome);
    return { id: 'sobreposicoes', severity: engasga ? 'warn' : 'info', title: tp('cortex.tela.empilhadas', camadas.length), detail: t('cortex.tela.empilhadasDetalhe'),
      evidence: [t('cortex.tela.porCimaAbertos', { lista: fmtList(camadas.map((p) => p.nome)) })],
      limits: talvez.length ? [t('cortex.tela.talvezDesligada', { lista: fmtList(talvez) })] : [], confidence: engasga ? 60 : 50 };
  }
  function doAltTab(idas) {
    const pioraram = idas.filter((v) => v.caiu);
    if (!pioraram.length || pioraram.length * 2 < idas.length) return null;
    const certeza = pioraram.length >= 2 || pioraram.some((v) => v.mudouCaminho);
    const [pior] = pioraram.slice().sort((a, b) => a.depois.fps / a.antes.fps - b.depois.fps / b.antes.fps);
    const evidence = [t('cortex.tela.altTabFps', { antes: inteiro(pior.antes.fps), depois: inteiro(pior.depois.fps) })];
    if (finite(pior.antes.piorMs) && finite(pior.depois.piorMs)) evidence.push(t('cortex.tela.altTabPior', { antes: inteiro(pior.antes.piorMs), depois: inteiro(pior.depois.piorMs) }));
    if (pioraram.some((v) => v.mudouCaminho)) evidence.push(t('cortex.tela.altTabCaminho'));
    evidence.push(tp('cortex.tela.altTabVezes', idas.length, { pioraram: inteiro(pioraram.length) }));
    return { id: 'alt-tab', severity: certeza ? 'warn' : 'info', title: t('cortex.tela.altTab'), detail: t('cortex.tela.altTabDetalhe'), evidence,
      limits: certeza ? [] : [t('cortex.tela.altTabLimite')], confidence: certeza ? 72 : 45 };
  }
  const MINIMO_BLOCOS = 60;
  function dosBlocos(samples) {
    const lidas = samples.map((s) => s.blocos).filter(Boolean);
    if (lidas.length < MINIMO_BLOCOS) return null;
    const parte = (campo) => lidas.filter((b) => b[campo] === true).length / lidas.length;
    const [espalhado, foraDoCache] = [parte('espalhado'), parte('foraDoCache')];
    if (foraDoCache >= 0.5) {
      return { id: 'bloco-sem-cache', severity: 'warn', title: t('cortex.tela.foraDoCache'), detail: t('cortex.tela.foraDoCacheDetalhe'),
        evidence: [t('cortex.tela.foraDoCacheParte', { parte: inteiro(foraDoCache * 100) })], limits: [t('cortex.tela.blocosLimite')], confidence: 70 };
    }
    if (espalhado < 0.5) return null;
    return { id: 'dois-blocos', severity: 'info', title: t('cortex.tela.doisBlocos'), detail: t('cortex.tela.doisBlocosDetalhe'),
      evidence: [t('cortex.tela.doisBlocosParte', { parte: inteiro(espalhado * 100) })], limits: [t('cortex.tela.blocosLimite')], confidence: 60 };
  }

  /** samples: as leituras de 1 s ({ t, fps, piorMs, composto, blocos }); active: só as do jogo na frente. */
  function achados({ samples = [], active = samples, probes = [], jogo = null, fps = null, hz = null }) {
    if (!jogo) return [];
    const camadas = sobreposicoes(probes.filter((p) => p.fg?.name === jogo).flatMap((p) => p.camadas || []));
    return [dosBlocos(active), doAltTab(voltas({ samples, probes, jogo, hz })), dasCamadas(camadas, fps), daTela(fps, camadas)].filter(Boolean);
  }

  return { POR_CIMA, PROCESSOS_POR_CIMA, achados, caminho, empilhadas, limites, sobreposicoes, voltas };
});
