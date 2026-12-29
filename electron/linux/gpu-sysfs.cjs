/*
 * A placa AMD pelo /sys (v0.11.20, item 10), sem root e sem abrir programa:
 *
 *  - memória dedicada em uso e a que transbordou para a RAM (GTT): o que trava o jogo quando a placa enche;
 *  - quanto da memória o processador enxerga de uma vez (Resizable BAR ligado = toda ela);
 *  - quantas vezes a conexão PCIe repetiu um pacote com erro: num PC saudável fica parado no zero.
 *
 *  - a conexão dela com a placa-mãe (.conexao(), item 35);
 *  - o limite de energia e as ventoinhas, para a Análise profunda (.limites(), item 33 da 0.11.21).
 *
 * Uma placa que o Linux pôs para dormir não é lida: perguntar o uso a acordaria (notebook com duas placas).
 *
 * createGpuSysfs({ fs, path }) → .ler() → { gpu, vramDedMB, vramTotalMB, vramShrMB, visivelMB, visivelTotalMB, rebar,
 * repeticoes, dormindo } (null em cada número = "não sei"), ou null sem placa AMD.
 */
'use strict';

const RAIZ = '/sys/class/drm';
const AMD = '0x1002';
const MB = 1048576;
const QUASE_TODA = 0.99;
/** GT/s → a geração do PCIe. */
const GERACAO = { 2.5: 1, 5: 2, 8: 3, 16: 4, 32: 5, 64: 6 };
const PONTE = '0x0604';

function createGpuSysfs({ fs, path }) {
  let placa; // undefined = ainda não procurei; null = este PC não tem uma
  const ler = async (arquivo) => {
    const texto = await fs.readFile(path.join(placa.pasta, arquivo), 'utf8').catch(() => '');
    return /^\d+\s*$/.test(texto) ? Number(texto) : null;
  };
  const emMB = async (arquivo) => { const n = await ler(arquivo); return n === null ? null : Math.round(n / MB); };

  /** Com mais de uma placa AMD (a do processador e a dedicada), vale a de mais memória própria. */
  async function achar() {
    const placas = [];
    for (const nome of await fs.readdir(RAIZ).catch(() => [])) {
      if (!/^card\d+$/.test(nome)) continue;
      const pasta = path.join(RAIZ, nome, 'device');
      if ((await fs.readFile(path.join(pasta, 'vendor'), 'utf8').catch(() => '')).trim() !== AMD) continue;
      const total = Number(await fs.readFile(path.join(pasta, 'mem_info_vram_total'), 'utf8').catch(() => 0));
      placas.push({ pasta, total: Number.isFinite(total) ? total : 0 });
    }
    return placas.reduce((maior, p) => (!maior || p.total > maior.total ? p : maior), null);
  }
  const dormindo = async () => /^suspend/.test(await fs.readFile(path.join(placa.pasta, 'power', 'runtime_status'), 'utf8').catch(() => ''));

  /**
   * A placa AMD traz uma ponte PCIe dentro dela, e a conexão "da placa" é a de dentro, sempre inteira. A do encaixe é a da
   * ponte mais de fora que ainda é da AMD (a do processador AMD é de outro fabricante no registro: 0x1022).
   */
  async function doEncaixe() {
    let pasta = await fs.realpath(placa.pasta).catch(() => placa.pasta);
    for (;;) {
      const acima = path.dirname(pasta);
      const [fabricante, classe] = await Promise.all(['vendor', 'class'].map((nome) => fs.readFile(path.join(acima, nome), 'utf8').catch(() => '')));
      if (fabricante.trim() !== AMD || !classe.startsWith(PONTE)) return pasta;
      pasta = acima;
    }
  }

  return {
    async conexao() {
      if (placa === undefined) placa = await achar();
      if (!placa || await dormindo()) return null;
      placa.encaixe ??= await doEncaixe();
      const linha = (nome) => fs.readFile(path.join(placa.encaixe, nome), 'utf8').catch(() => '');
      const [velocidade, largura, uso] = await Promise.all([linha('current_link_speed'), linha('current_link_width'), ler('gpu_busy_percent')]);
      return { modelo: 'AMD', gen: GERACAO[Number.parseFloat(velocidade)] ?? null, largura: Number(largura) || null, uso };
    },
    /** Energia em microwatts e giro de 0 a 255 no registro; pwm1_enable 1 é o giro travado pela pessoa. */
    async limites() {
      if (placa === undefined) placa = await achar();
      if (!placa || await dormindo()) return null;
      const [sensor] = await fs.readdir(path.join(placa.pasta, 'hwmon')).catch(() => []);
      if (!sensor) return null;
      const [limite, padrao, maximo, giro, modo] = await Promise.all(['power1_cap', 'power1_cap_default', 'power1_cap_max', 'pwm1', 'pwm1_enable'].map((nome) => ler(path.join('hwmon', sensor, nome))));
      const watts = (n) => (n === null ? null : n / 1e6);
      return { limite: watts(limite), padrao: watts(padrao), maximo: watts(maximo), ventoinha: giro === null ? null : Math.round((giro / 255) * 100), fixa: modo === null ? null : modo === 1 };
    },
    async ler() {
      if (placa === undefined) placa = await achar();
      if (!placa) return null;
      const dorme = await dormindo();
      const acordada = (leitura, arquivo) => (dorme ? null : leitura(arquivo));
      const [gpu, vramDedMB, vramTotalMB, vramShrMB, visivelMB, visivelTotalMB, repeticoes] = await Promise.all([
        acordada(ler, 'gpu_busy_percent'), emMB('mem_info_vram_used'), emMB('mem_info_vram_total'), emMB('mem_info_gtt_used'),
        emMB('mem_info_vis_vram_used'), emMB('mem_info_vis_vram_total'), acordada(ler, 'pcie_replay_count')
      ]);
      const rebar = vramTotalMB && visivelTotalMB ? visivelTotalMB >= vramTotalMB * QUASE_TODA : null;
      return { gpu, vramDedMB, vramTotalMB, vramShrMB, visivelMB, visivelTotalMB, rebar, repeticoes, dormindo: dorme };
    }
  };
}

module.exports = { createGpuSysfs };
