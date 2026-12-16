/*
 * Anel da Caixa-Preta em memória compartilhada (v0.11.18, item 4 do Motor RAGE).
 *
 * Um único bloco de 1.311.232 bytes (~1,25 MiB), alocado uma vez e nunca mais:
 *   - cabeçalho de 512 B (Int32: [0] = contador de sequência, [1] = amostras gravadas, [2] = vagas, [3] = versão);
 *   - 16.384 vagas × 80 B, em colunas (SoA): o tempo em Float64 (8 B) e 18 campos em Float32 (72 B).
 *
 * Um só escritor (quem recebe a sonda e o FPS) e quantos leitores quiser (outra thread com o mesmo SharedArrayBuffer):
 * o escritor deixa a sequência ímpar enquanto grava e par quando termina (seqlock); o leitor relê se a sequência mudou
 * no meio. Gravar não cria objeto nenhum, então o coletor de lixo não acorda pela Caixa-Preta (zero pausas de GC).
 *
 * Sem SharedArrayBuffer (tela sem isolamento de origem), o mesmo anel roda num ArrayBuffer comum, só que sem leitores
 * em outras threads. A interface é a do criarAnel de src/cortex/caixapreta.js, para a Caixa-Preta trocar um pelo outro.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoBlackboxRing = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  const VAGAS = 16384;
  const BYTES_VAGA = 80;
  const CABECALHO = 512;
  const BYTES = CABECALHO + VAGAS * BYTES_VAGA; // 1.311.232
  const VERSAO = 1;
  // 18 campos de 4 bytes: os 13 da Caixa-Preta e 5 de sensores (para as próximas fatias não mudarem o formato).
  const CAMPOS_F32 = ['fps', 'worstMs', 'cpu', 'gpu', 'dwmCpu', 'dwmGpu', 'dpc', 'intr', 'intrSeg', 'vramDed', 'vramShr',
    'jogo', 'ocioso', 'cpuTemp', 'gpuTemp', 'mem', 'disk', 'reserva'];
  const CAMPOS = ['t', ...CAMPOS_F32];
  const SEQ = 0;
  const GRAVADAS = 1;
  const TENTATIVAS = 4;

  const temSAB = () => typeof SharedArrayBuffer === 'function';
  const finite = (v) => typeof v === 'number' && Number.isFinite(v);
  const num = (v) => (finite(v) ? v : Number.NaN);
  const jogoDe = (v) => {
    if (v === true || v === 1) return 1;
    if (v === false || v === 0) return 0;
    return Number.NaN;
  };

  /** Liga as vistas (colunas) a um bloco existente. Bloco de outro tamanho ou versão: erro, nada de ler lixo. */
  function vistas(buffer) {
    if (!buffer || buffer.byteLength !== BYTES) throw new Error(`anel da Caixa-Preta precisa de ${BYTES} bytes`);
    const cab = new Int32Array(buffer, 0, CABECALHO / 4);
    const col = { t: new Float64Array(buffer, CABECALHO, VAGAS) };
    let off = CABECALHO + VAGAS * 8;
    for (const c of CAMPOS_F32) { col[c] = new Float32Array(buffer, off, VAGAS); off += VAGAS * 4; }
    return { cab, col };
  }

  /**
   * criar({ compartilhado }) → anel novo. compartilhado: true (padrão) usa SharedArrayBuffer quando existe.
   * abrir(buffer) → o mesmo anel por cima de um bloco que veio de outra thread (para ler).
   */
  function criar({ compartilhado = true } = {}) {
    const shared = compartilhado && temSAB();
    const buffer = shared ? new SharedArrayBuffer(BYTES) : new ArrayBuffer(BYTES);
    const anel = montar(buffer, shared);
    anel.cabecalho[2] = VAGAS;
    anel.cabecalho[3] = VERSAO;
    return anel;
  }
  function abrir(buffer) {
    const shared = temSAB() && buffer instanceof SharedArrayBuffer;
    const anel = montar(buffer, shared);
    if (anel.cabecalho[3] !== VERSAO || anel.cabecalho[2] !== VAGAS) throw new Error('anel da Caixa-Preta de outra versão');
    return anel;
  }

  function montar(buffer, shared) {
    const { cab, col } = vistas(buffer);
    const ler = shared ? (i) => Atomics.load(cab, i) : (i) => cab[i];
    const somar = shared ? (i, v) => Atomics.add(cab, i, v) : (i, v) => { cab[i] += v; };
    const gravar = shared ? (i, v) => Atomics.store(cab, i, v) : (i, v) => { cab[i] = v; };
    const gravadas = () => ler(GRAVADAS);
    const tamanho = () => Math.min(gravadas(), VAGAS);

    /** Grava sem alocar: campo ausente vira NaN. Um só escritor por anel. */
    function push(s) {
      const n = gravadas();
      const i = n % VAGAS;
      somar(SEQ, 1); // ímpar: gravando
      col.t[i] = num(s.t);
      for (let k = 0; k < CAMPOS_F32.length; k += 1) {
        const c = CAMPOS_F32[k];
        col[c][i] = c === 'jogo' ? jogoDe(s[c]) : num(s[c]);
      }
      gravar(GRAVADAS, n + 1 >= 0x7fffffff ? VAGAS + (i + 1) : n + 1); // nunca transborda o Int32
      somar(SEQ, 1); // par: pronto
    }

    /** Lê com o seqlock: repete enquanto o escritor estiver no meio (no fim, aceita a última leitura). */
    function consistente(fn) {
      let out;
      for (let k = 0; k < TENTATIVAS; k += 1) {
        const antes = ler(SEQ);
        if (antes % 2) continue;
        out = fn();
        if (ler(SEQ) === antes) return out;
      }
      return out === undefined ? fn() : out;
    }

    const indice = (k, n, size) => (n - size + k) % VAGAS;

    /** Cópia em objetos (do mais antigo ao mais novo), só na hora de guardar um incidente. */
    function copia({ desde = -Infinity } = {}) {
      return consistente(() => {
        const n = gravadas();
        const size = Math.min(n, VAGAS);
        const out = [];
        for (let k = 0; k < size; k += 1) {
          const i = indice(k, n, size);
          if (col.t[i] < desde) continue;
          const o = {};
          for (const c of CAMPOS) {
            const v = col[c][i];
            if (Number.isNaN(v)) continue;
            if (c === 'jogo') o[c] = v === 1;
            else o[c] = c === 't' ? v : Math.round(v * 100) / 100;
          }
          out.push(o);
        }
        return out;
      });
    }

    function ultimo(c) {
      const n = gravadas();
      return n ? col[c][(n - 1) % VAGAS] : Number.NaN;
    }

    const tmp = new Float64Array(VAGAS);
    /** Mediana de um campo nos últimos ms (o vetor de trabalho é alocado uma vez, junto com o anel). */
    function mediana(c, ms, agora) {
      return consistente(() => {
        const n = gravadas();
        const size = Math.min(n, VAGAS);
        let m = 0;
        for (let k = 0; k < size; k += 1) {
          const i = (n - 1 - k) % VAGAS;
          if (agora - col.t[i] > ms) break;
          const v = col[c][i];
          if (!Number.isNaN(v)) { tmp[m] = v; m += 1; }
        }
        if (!m) return Number.NaN;
        const arr = tmp.subarray(0, m).sort((a, b) => a - b);
        return m % 2 ? arr[(m - 1) / 2] : (arr[m / 2 - 1] + arr[m / 2]) / 2;
      });
    }

    /** Cópia crua do bloco inteiro (para gravar em disco sem travar: electron/runtime/pg-streamer.cjs). */
    const exportar = () => consistente(() => new Uint8Array(buffer).slice());

    return {
      push, copia, ultimo, mediana, exportar, size: tamanho, gravadas, buffer, compartilhado: shared,
      capacidade: VAGAS, campos: CAMPOS.slice(), cabecalho: cab
    };
  }

  return { VAGAS, BYTES_VAGA, CABECALHO, BYTES, VERSAO, CAMPOS, CAMPOS_F32, criar, abrir };
});
