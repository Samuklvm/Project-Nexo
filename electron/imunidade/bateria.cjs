/*
 * A saúde da bateria (v0.11.21, itens 35 e 36), só leitura e sem administrador.
 *   Windows: o coletor pergunta ao driver da bateria (sensor-host/BateriaDoPc.cs, "--battery").
 *   Linux: /sys/class/power_supply. Mouse e fone sem fio também aparecem lá, com scope "Device": ficam de fora.
 *
 *   createBateria({ platform, coletor, readDir, readFile }) → ler() → [{ saude, ciclos, quimica, temp, paraEm, estado }]
 *   saude: quanto ela guarda hoje do que guardava nova (0 a 1,2). paraEm: a carga máxima escolhida, em %, se for menor que 100.
 *   PC de mesa: lista vazia. Não deu para ler: null.
 */
'use strict';

const entre = (v, min, max) => { const n = typeof v === 'string' && v.trim() === '' ? Number.NaN : Number(v ?? Number.NaN); return Number.isFinite(n) && n >= min && n <= max ? n : null; };
/** Uma bateria nova passa um pouco do projeto; muito acima disso é o fabricante que informou errado. */
function proporcao(cheia, projeto) {
  return cheia > 0 && projeto > 0 && cheia / projeto <= 1.2 ? Math.round((cheia / projeto) * 1000) / 1000 : null;
}
const QUIMICA = /^[\w+-]{1,12}$/;

/** A linha do coletor ("--battery") → a lista, ou null quando a resposta não tem a forma esperada. */
function doColetor(stdout) {
  let lidas;
  try { lidas = JSON.parse(String(stdout).trim()); } catch { return null; }
  if (!Array.isArray(lidas)) return null;
  return lidas.slice(0, 4).filter((b) => b && typeof b === 'object').map((b) => ({
    saude: proporcao(entre(b.cheia, 1, 1e9), entre(b.projeto, 1, 1e9)), ciclos: entre(b.ciclos, 1, 100000),
    quimica: QUIMICA.test(b.quimica) ? b.quimica : null, temp: entre(b.temperatura, -40, 120), paraEm: null, estado: null
  }));
}

/** O "health" do kernel que merece aviso; "Good", "Unknown" e os outros não dizem nada de novo. */
const ESTADOS = Object.freeze({ Dead: 'morta', Overheat: 'quente', 'Unspecified failure': 'falha', 'Over voltage': 'falha' });

function createBateria({ platform = process.platform, coletor = async () => null, readDir, readFile } = {}) {
  async function linux() {
    const raiz = '/sys/class/power_supply';
    let fontes;
    try { fontes = await readDir(raiz); } catch { return []; }
    const out = [];
    for (const fonte of fontes.slice(0, 24)) {
      const ler = async (nome) => { try { return String(await readFile(`${raiz}/${fonte}/${nome}`, 'utf8')).trim(); } catch { return null; } };
      if (await ler('type') !== 'Battery' || await ler('scope') === 'Device') continue;
      const par = async (tipo) => proporcao(entre(await ler(`${tipo}_full`), 1, 1e12), entre(await ler(`${tipo}_full_design`), 1, 1e12));
      const temp = entre(await ler('temp'), -400, 1200); // décimos de grau
      const quimica = await ler('technology');
      out.push({
        saude: await par('energy') ?? await par('charge'), ciclos: entre(await ler('cycle_count'), 1, 100000),
        quimica: quimica !== 'Unknown' && QUIMICA.test(quimica) ? quimica : null, temp: temp === null ? null : temp / 10,
        paraEm: entre(await ler('charge_control_end_threshold'), 20, 99), estado: ESTADOS[await ler('health')] || null
      });
    }
    return out.slice(0, 4);
  }
  return {
    async ler() {
      if (platform === 'linux') return linux();
      const texto = platform === 'win32' ? await coletor().catch(() => null) : null;
      return texto === null ? null : doColetor(texto);
    }
  };
}

module.exports = { createBateria, doColetor };
