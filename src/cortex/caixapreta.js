/*
 * Caixa-preta forte (fase 4, 0.11.16). Puro: quem chama dá o relógio e as leituras; nada de disco aqui.
 *
 *  - criarAnel(cap): um anel PRÉ-ALOCADO (um TypedArray por campo). Gravar uma amostra não cria objeto nenhum, então a
 *    caixa-preta pode ficar ligada o tempo todo sem lixo de memória (o coletor de lixo do Electron não acorda por ela).
 *  - criarCaixaPreta({ now }): junta as duas fontes (a sonda a cada 4 s e o FPS a cada 1 s) num estado só e grava no
 *    anel; detecta a travada (FPS caindo à metade da mediana, um quadro de mais de 250 ms ou a sonda que parou de
 *    responder porque o PC congelou) e devolve o incidente: os últimos 2 minutos do anel + o que eles mostram.
 *    Sem sessão gravando, o pulso do PC mantém o anel cheio (0.11.20): a caixa fica sempre armada, só em memória.
 *    "Travou agora!" ancora a travada no pior quadro dos últimos segundos, não no instante do atalho.
 *  - analisar(amostras, ctx): as correlações da fase 4, cada uma com o porquê em português:
 *      VRAM estourando para a RAM (memória compartilhada da placa subindo no jogo com a dedicada cheia);
 *      compositor (DWM) pesando no jogo; áudio estalando (tempo de DPC/interrupção acima de 2%, o limiar que costuma
 *      dar estalo); mouse USB em 8 kHz (interrupções por segundo subindo quando a pessoa mexe); cache de shader (travadas
 *      nas primeiras aberturas depois de um driver de vídeo novo: recompilando, tende a sumir).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoCaixaPreta = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  const { t: txt, fmtDate, fmtNumber } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const { limites } = typeof module === 'object' && module.exports ? require('../tela.js') : self.NexoTela;
  const CAMPOS = ['t', 'fps', 'worstMs', 'cpu', 'gpu', 'dwmCpu', 'dwmGpu', 'dpc', 'intr', 'intrSeg', 'vramDed', 'vramShr', 'vramFora', 'jogo', 'ocioso'];
  const CAP = 900; // 15 min a 1 Hz (com o FPS) ou 1 h a cada 4 s (só a sonda)
  const JANELA_MS = 120000; // o incidente guarda os últimos 2 minutos
  const ESPERA_MS = 60000; // um incidente por minuto, no máximo
  const CONGELOU_MS = 20000; // a sonda fala a cada 4 s: 20 s em silêncio com ela ligada = o PC parou de responder
  const QUADRO_RUIM_MS = 250; // um quadro de 1/4 de segundo é uma travadinha que todo mundo vê
  const REACAO_MS = 10000; // entre a travada e a pessoa apertar o atalho
  const VEZES_O_NORMAL = 3;
  const VEZES_SOZINHO = 5; // num jogo a 30 quadros, 80 ms ainda não é travada
  const SONDA_FALOU_MS = 10000; // com a sonda falando, o pulso só confere o silêncio
  const CARENCIA_SHADER = 5; // as mesmas 5 aberturas da Imunidade
  const finite = (v) => typeof v === 'number' && Number.isFinite(v);
  const num = (v) => (finite(v) ? v : Number.NaN);
  const comma = (v, d = 0) => fmtNumber(v, { minimumFractionDigits: d, maximumFractionDigits: d });

  function criarAnel(cap = CAP) {
    const n = Math.max(16, Math.min(100000, Math.floor(cap) || CAP));
    const col = {};
    for (const c of CAMPOS) col[c] = c === 't' ? new Float64Array(n) : new Float32Array(n);
    let head = 0;
    let size = 0;
    /** Grava sem alocar: campo ausente vira NaN. */
    function push(s) {
      for (let k = 0; k < CAMPOS.length; k += 1) {
        const c = CAMPOS[k];
        const v = s[c];
        col[c][head] = c === 'jogo' ? (v === true || v === 1 ? 1 : v === false || v === 0 ? 0 : Number.NaN) : num(v);
      }
      head = (head + 1) % n;
      if (size < n) size += 1;
    }
    /** Cópia em objetos (do mais antigo ao mais novo), só na hora de guardar o incidente. */
    function copia({ desde = -Infinity } = {}) {
      const out = [];
      for (let k = 0; k < size; k += 1) {
        const i = (head - size + k + n) % n;
        if (col.t[i] < desde) continue;
        const o = {};
        for (const c of CAMPOS) { const v = col[c][i]; if (!Number.isNaN(v)) o[c] = c === 'jogo' ? v === 1 : c === 't' ? v : Math.round(v * 100) / 100; }
        out.push(o);
      }
      return out;
    }
    const ultimo = (c) => (size ? col[c][(head - 1 + n) % n] : Number.NaN);
    /** Mediana de um campo nos últimos ms (sem alocar além de um vetor pequeno reaproveitado). */
    const tmp = new Float64Array(n);
    function mediana(c, ms, agora) {
      let m = 0;
      for (let k = 0; k < size; k += 1) {
        const i = (head - 1 - k + n) % n;
        if (agora - col.t[i] > ms) break;
        const v = col[c][i];
        if (!Number.isNaN(v)) { tmp[m] = v; m += 1; }
      }
      if (!m) return Number.NaN;
      const arr = tmp.subarray(0, m).sort();
      return m % 2 ? arr[(m - 1) / 2] : (arr[m / 2 - 1] + arr[m / 2]) / 2;
    }
    return { push, copia, ultimo, mediana, size: () => size, capacidade: n, campos: CAMPOS.slice() };
  }

  /* ---------------- correlações (itens 24 a 28) ---------------- */

  const media = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : Number.NaN);
  const quantil = (xs, q) => { if (!xs.length) return Number.NaN; const s = xs.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))]; };
  const col = (amostras, c, filtro = () => true) => amostras.filter((a) => filtro(a) && finite(a[c])).map((a) => a[c]);

  const quantoSubiu = (xs) => Math.max(...xs) - quantil(xs.slice(0, Math.max(1, Math.ceil(xs.length / 4))), 0);
  function vram(amostras) {
    const jogo = amostras.filter((a) => a.jogo);
    // vramFora é a memória de vídeo só do jogo que está na RAM: com ela, não é preciso adivinhar pelo PC inteiro.
    const fora = col(jogo, 'vramFora');
    if (fora.length >= 3) {
      if (quantoSubiu(fora) < 400) return null;
      return { id: 'vram', nivel: 'aviso', texto: txt('cortex.caixaPreta.vramDoJogoNaRam', { fora: comma(Math.max(...fora) / 1024, 1), subiu: comma(quantoSubiu(fora) / 1024, 1) }), valor: Math.round(quantoSubiu(fora)) };
    }
    const shr = col(jogo, 'vramShr');
    const ded = col(jogo, 'vramDed');
    if (shr.length < 3 || ded.length < 3) return null;
    const subiu = quantoSubiu(shr);
    const cheia = quantil(ded, 0.9) >= Math.max(...ded) * 0.95;
    if (subiu < 400 || !cheia) return null;
    return { id: 'vram', nivel: 'aviso', texto: txt('cortex.caixaPreta.memoriaPlacaVideoEncheuJogo', { subiu: comma(subiu / 1024, 1) }), valor: Math.round(subiu) };
  }
  function dwm(amostras) {
    const jogo = amostras.filter((a) => a.jogo);
    const cpu = media(col(jogo, 'dwmCpu'));
    const gpu = media(col(jogo, 'dwmGpu'));
    if (!(cpu >= 4) && !(gpu >= 15)) return null;
    const [usaCpu, usaGpu] = [finite(cpu) && cpu >= 4, finite(gpu) && gpu >= 15];
    const chave = usaCpu && usaGpu ? 'dwm' : usaCpu ? 'dwmCpu' : 'dwmGpu';
    return { id: 'dwm', nivel: 'info', texto: txt(`cortex.caixaPreta.${chave}`, { cpu: usaCpu ? comma(cpu, 1) : '', gpu: usaGpu ? comma(gpu) : '' }), valor: Math.round(Math.max(cpu || 0, gpu || 0)) };
  }
  function audio(amostras) {
    const altos = amostras.filter((a) => (finite(a.dpc) && a.dpc >= 2) || (finite(a.intr) && a.intr >= 2));
    if (altos.length < 2) return null;
    const pico = Math.max(...altos.map((a) => Math.max(a.dpc || 0, a.intr || 0)));
    return { id: 'audio', nivel: 'aviso', texto: txt('cortex.caixaPreta.processadorGastouAteTempoAtendendo', { pico: comma(pico, 1) }), valor: Math.round(pico * 10) / 10 };
  }
  function mouse8k(amostras) {
    const parado = col(amostras, 'intrSeg', (a) => finite(a.ocioso) && a.ocioso >= 30);
    const mexendo = col(amostras, 'intrSeg', (a) => finite(a.ocioso) && a.ocioso < 2);
    if (mexendo.length < 3) return null;
    const base = parado.length >= 2 ? quantil(parado, 0.5) : quantil(col(amostras, 'intrSeg'), 0.1);
    const subida = quantil(mexendo, 0.5) - base;
    if (!(subida >= 6000)) return null;
    return { id: 'mouse8k', nivel: 'info', texto: txt('cortex.caixaPreta.mouse8k', { subida: comma(Math.round(subida / 1000) * 1000) }), valor: Math.round(subida) };
  }
  /** ctx: { driverMudouEm, aberturasDesde }. Travada de jogo nas primeiras aberturas depois de driver novo. */
  function shader(incidente, ctx = {}) {
    if (!incidente || !incidente.jogo || !['fps', 'travadinha', 'manual'].includes(incidente.motivo)) return null;
    if (!finite(ctx.driverMudouEm) || incidente.at < ctx.driverMudouEm) return null;
    if (finite(ctx.aberturasDesde) && ctx.aberturasDesde >= CARENCIA_SHADER) return null;
    return { id: 'shader', nivel: 'info', texto: txt('cortex.caixaPreta.driverVideoMudouEstaPrimeiras', { driverMudouEm: fmtDate(ctx.driverMudouEm, { day: '2-digit', month: '2-digit' }) }), valor: finite(ctx.aberturasDesde) ? ctx.aberturasDesde : null };
  }
  function analisar(amostras, incidente = null, ctx = {}) {
    const a = Array.isArray(amostras) ? amostras : [];
    return [vram(a), dwm(a), audio(a), mouse8k(a), shader(incidente, ctx)].filter(Boolean);
  }

  /* ---------------- a caixa-preta viva ---------------- */

  /**
   * sonda(sample, { ocioso }): a amostra normalizada da sonda (electron/probe.cjs), com sys = { dpc, intr, intrSeg,
   * vramDedMB, vramShrMB } e dwm = { cpu, gpu } quando o Windows dá. fps(payload): o fps:update (1 Hz).
   * Cada chamada devolve o incidente quando a travada acabou de acontecer (ou null).
   */
  /** anel: um anel pronto com a mesma interface (o de memória compartilhada, src/blackbox-ring.js); sem ele, criarAnel. */
  function criarCaixaPreta({ now = Date.now, cap = CAP, anel: pronto = null, hz = () => null } = {}) {
    const anel = pronto && typeof pronto.push === 'function' ? pronto : criarAnel(cap);
    const estado = { fps: Number.NaN, worstMs: Number.NaN, cpu: Number.NaN, gpu: Number.NaN, dwmCpu: Number.NaN, dwmGpu: Number.NaN, dpc: Number.NaN, intr: Number.NaN, intrSeg: Number.NaN, vramDed: Number.NaN, vramShr: Number.NaN, vramFora: Number.NaN, jogo: false, ocioso: Number.NaN, t: 0 };
    let ultimaSonda = 0;
    let ultimoPulso = 0;
    let ultimoIncidente = -Infinity;
    let fpsEm = 0;
    let baixos = 0;
    // Os últimos segundos de FPS (as vagas são reaproveitadas): onde a marcação da pessoa procura o quadro ruim.
    const recentes = new Array(12).fill(null);
    const recentesEm = new Float64Array(12);
    let vaga = 0;
    function incidente(motivo, extra = {}) {
      const at = now();
      if (motivo !== 'manual' && at - ultimoIncidente < ESPERA_MS) return null;
      ultimoIncidente = at;
      const amostras = anel.copia({ desde: at - JANELA_MS });
      return { at, motivo, jogo: estado.jogo === true, amostras, ...extra };
    }
    function gravar() { estado.t = now(); anel.push(estado); }
    /** O pior quadro dos últimos segundos, se foi ruim a ponto de a pessoa notar: { quadroMs, quadroEm, quadro }. */
    function ancora() {
      const t = now();
      let pior = null;
      for (let k = 0; k < recentes.length; k += 1) if (recentes[k] && t - recentesEm[k] <= REACAO_MS && finite(recentes[k].worstMs) && !(pior && pior.worstMs >= recentes[k].worstMs)) pior = recentes[k];
      const normal = 1000 / anel.mediana('fps', 30000, t);
      if (!pior || pior.worstMs < Math.max(limites(hz()).olhoMs, finite(normal) ? VEZES_O_NORMAL * normal : 0)) return {};
      return { quadroMs: Math.round(pior.worstMs), ...(finite(pior.worstEm) ? { quadroEm: pior.worstEm } : {}), ...(pior.quadro ? { quadro: pior.quadro } : {}) };
    }
    function sonda(s, { ocioso = null } = {}) {
      if (!s || typeof s !== 'object') return null;
      const t = now();
      const gap = ultimaSonda ? t - ultimaSonda : 0;
      ultimaSonda = t;
      const top = Array.isArray(s.cpu) ? s.cpu : [];
      estado.cpu = top.reduce((n, p) => n + (finite(p && p.cpu) ? p.cpu : 0), 0);
      const g = Array.isArray(s.gpu) ? s.gpu : [];
      const sys = s.sys && typeof s.sys === 'object' ? s.sys : {};
      estado.gpu = g.length ? Math.max(...g.map((p) => (finite(p && p.util) ? p.util : 0))) : num(sys.gpu);
      estado.dpc = num(sys.dpc); estado.intr = num(sys.intr); estado.intrSeg = num(sys.intrSeg);
      estado.vramDed = num(sys.vramDedMB); estado.vramShr = num(sys.vramShrMB); estado.vramFora = num(sys.vramForaMB);
      const d = s.dwm && typeof s.dwm === 'object' ? s.dwm : {};
      estado.dwmCpu = num(d.cpu); estado.dwmGpu = num(d.gpu);
      estado.jogo = Boolean(s.fg && s.fg.isGame === true);
      estado.ocioso = num(ocioso);
      if (t - fpsEm > 5000) { estado.fps = Number.NaN; estado.worstMs = Number.NaN; } // o FPS parou de chegar
      gravar();
      if (gap > CONGELOU_MS) return incidente('congelou', { silencioMs: gap });
      return null;
    }
    function fps(p) {
      if (!p || !finite(p.fps)) return null;
      const t = now();
      fpsEm = t;
      recentes[vaga] = p; recentesEm[vaga] = t; vaga = (vaga + 1) % recentes.length;
      estado.fps = p.fps; estado.worstMs = num(p.worstMs);
      const med = anel.mediana('fps', 30000, t);
      gravar();
      if (!estado.jogo) { baixos = 0; return null; }
      if (finite(estado.worstMs) && estado.worstMs >= ruimSozinho(med)) return incidente('travadinha', { quadroMs: Math.round(estado.worstMs), ...(finite(p.worstEm) ? { quadroEm: p.worstEm } : {}), ...(p.quadro ? { quadro: p.quadro } : {}) });
      baixos = finite(med) && med >= 30 && p.fps < med * 0.5 ? baixos + 1 : 0;
      if (baixos >= 2) { baixos = 0; return incidente('fps', { de: Math.round(med), para: Math.round(p.fps) }); }
      return null;
    }
    /** De quanto em diante um quadro vira incidente sem ninguém marcar: pela tela e pelo ritmo deste jogo, nunca acima de 250 ms. */
    function ruimSozinho(fpsNormal) {
      const doJogo = finite(fpsNormal) && fpsNormal > 0 ? (VEZES_SOZINHO * 1000) / fpsNormal : QUADRO_RUIM_MS;
      return Math.min(QUADRO_RUIM_MS, Math.max(limites(hz()).travadaMs, doJogo));
    }
    /** "Travou agora!": a pessoa marca o momento; sempre guarda (sem a espera de 1 min). */
    const marcar = () => incidente('manual', ancora());
    /** linha: a leitura do pulso (src/cortex/aneis.cjs), uma por segundo; onde: a posição de cada campo nela; seguida: não houve pausa antes dela. */
    function pulso(linha, onde, seguida = true) {
      const t = now();
      const gap = seguida && ultimoPulso ? t - ultimoPulso : 0;
      ultimoPulso = t;
      if (ultimaSonda && t - ultimaSonda < SONDA_FALOU_MS) return null;
      for (const c of ['cpu', 'gpu', 'dwmCpu', 'dwmGpu', 'dpc', 'intr', 'intrSeg', 'vramDed', 'vramShr', 'ocioso']) estado[c] = linha[onde[c]];
      estado.vramFora = Number.NaN;
      estado.jogo = linha[onde.jogo] === 1;
      if (t - fpsEm > 5000) { estado.fps = Number.NaN; estado.worstMs = Number.NaN; }
      gravar();
      return estado.jogo && gap > CONGELOU_MS ? incidente('congelou', { silencioMs: gap }) : null;
    }
    /** A sonda parou de propósito (sessão acabou) ou o PC dormiu: o silêncio que vem não é congelamento. */
    const pausar = () => { ultimaSonda = 0; ultimoPulso = 0; baixos = 0; };
    return { anel, sonda, fps, pulso, marcar, pausar, estado: () => ({ ...estado }) };
  }

  const MOTIVO = {
    get congelou() { return txt('cortex.caixaPreta.motivo.congelou'); }, get fps() { return txt('cortex.caixaPreta.motivo.fps'); },
    get travadinha() { return txt('cortex.caixaPreta.motivo.travadinha'); }, get manual() { return txt('cortex.caixaPreta.motivo.manual'); }
  };

  return { CAMPOS, CAP, JANELA_MS, ESPERA_MS, CONGELOU_MS, QUADRO_RUIM_MS, REACAO_MS, CARENCIA_SHADER, MOTIVO, criarAnel, criarCaixaPreta, analisar, vram, dwm, audio, mouse8k, shader };
});
