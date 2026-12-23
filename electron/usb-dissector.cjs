/*
 * Quem está em qual porta USB (v0.11.20, item 8): os aparelhos de cada controlador, atrás de qual hub, e quantas vezes por
 * segundo o PC pergunta por cada um. Um mouse de 8 kHz pede atenção a cada 0,125 ms; dividindo hub ou controlador com uma
 * câmera ou um disco, ele espera a vez.
 *
 * createUsbDissector({ platform, fs, path, coletor }) → .ler() → { controladores, aparelhos: [{ id, pai, controlador,
 *   porta, nome, hub, tipos, hz }] }, ou null se não deu para ler. pai = o id do hub, null = direto numa porta do PC.
 *   coletor: async () => a linha de "Nexo.SensorHost.exe --usb-map" (sensor-host/MapaUsb.cs), só no Windows.
 *   No Linux vem de /sys, sem root. Nenhum número de série é lido nos dois.
 */
'use strict';

const MAX = 128;
const RAIZ = '/sys/bus/usb/devices';
/** As classes do Windows e as da norma USB (bInterfaceClass) → o que interessa aqui. */
const DO_WINDOWS = { mouse: 'mouse', keyboard: 'teclado', media: 'audio', camera: 'camera', image: 'camera', diskdrive: 'disco', scsiadapter: 'disco', net: 'rede', bluetooth: 'bluetooth', xnacomposite: 'controle', xboxcomposite: 'controle' };
const DA_NORMA = { '01': 'audio', '06': 'camera', '0e': 'camera', '08': 'disco', '02': 'rede', '0a': 'rede', e0: 'bluetooth' };
const TIPOS = new Set([...Object.values(DO_WINDOWS), ...Object.values(DA_NORMA)]);
const inteiro = (v, min, max) => (Number.isInteger(v) && v >= min && v <= max ? v : null);

/** Tudo conferido e cortado; aparelho sem hub conhecido conta como direto no PC. */
function limpar({ controladores, aparelhos } = {}) {
  if (!Array.isArray(aparelhos)) return null;
  const bons = aparelhos.slice(0, MAX).filter((a) => inteiro(a?.id, 1, 1e6) !== null && inteiro(a.controlador, 0, 63) !== null);
  const hubs = new Set(bons.filter((a) => a.hub === true).map((a) => a.id));
  return {
    controladores: inteiro(controladores, 0, 64) ?? 0,
    aparelhos: bons.map((a) => ({
      id: a.id, pai: hubs.has(a.pai) ? a.pai : null, controlador: a.controlador, porta: inteiro(a.porta, 1, 255),
      nome: String(a.nome ?? '').replaceAll(/\p{Cc}+/gu, ' ').trim().slice(0, 60) || null, hub: a.hub === true,
      tipos: [...new Set(a.tipos)].filter((tipo) => TIPOS.has(tipo)), hz: inteiro(a.hz, 1, 8000)
    }))
  };
}

function doColetor(stdout) {
  let lido;
  try { lido = JSON.parse(String(stdout)); } catch { return null; }
  const aparelhos = Array.isArray(lido?.aparelhos) ? lido.aparelhos.map((a) => ({ ...a, tipos: (Array.isArray(a?.classes) ? a.classes : []).map((c) => DO_WINDOWS[String(c).toLowerCase()]) })) : null;
  return limpar({ controladores: lido?.controladores, aparelhos });
}

function criarLinux({ fs, path }) {
  const ler = (...partes) => fs.readFile(path.join(RAIZ, ...partes), 'utf8').then((v) => v.trim(), () => null);
  const listar = (...partes) => fs.readdir(path.join(RAIZ, ...partes)).catch(() => []);

  /** "125us" ou "1ms" → vezes por segundo. Só o que o aparelho manda para o PC por interrupção. */
  async function ritmo(parte) {
    let hz = 0;
    for (const canal of (await listar(parte)).filter((nome) => /^ep_[89a-f]/.test(nome))) {
      const [tipo, intervalo] = await Promise.all([ler(parte, canal, 'type'), ler(parte, canal, 'interval')]);
      const [, n, unidade] = /^(\d+)(us|ms)$/.exec(intervalo ?? '') ?? [];
      if (tipo === 'Interrupt' && Number(n) > 0) hz = Math.max(hz, Math.round((unidade === 'us' ? 1e6 : 1000) / Number(n)));
    }
    return hz;
  }
  async function tipoDe(parte) {
    const [classe, protocolo] = await Promise.all([ler(parte, 'bInterfaceClass'), ler(parte, 'bInterfaceProtocol')]);
    return classe === '03' ? { '01': 'teclado', '02': 'mouse' }[protocolo] : DA_NORMA[classe];
  }

  return async () => {
    const nomes = await listar();
    if (!nomes.length) return null;
    // Um controlador USB 3 aparece como dois barramentos (o rápido e o de sempre): os dois têm o mesmo aparelho PCI por trás.
    const pecas = [];
    const doBarramento = new Map();
    for (const nome of nomes.filter((n) => /^usb\d+$/.test(n)).toSorted()) {
      const peca = path.dirname(await fs.realpath(path.join(RAIZ, nome)).catch(() => nome));
      if (!pecas.includes(peca)) pecas.push(peca);
      doBarramento.set(nome.slice(3), pecas.indexOf(peca));
    }
    const aparelhos = nomes.filter((n) => /^\d+-\d+(?:\.\d+)*$/.test(n)).toSorted((a, b) => a.length - b.length || a.localeCompare(b, 'en')).slice(0, MAX);
    const id = new Map(aparelhos.map((nome, i) => [nome, i + 1]));
    const lidos = await Promise.all(aparelhos.map(async (nome) => {
      const partes = nomes.filter((n) => n.startsWith(`${nome}:`));
      const [produto, marca, classe, tipos, ritmos] = await Promise.all([ler(nome, 'product'), ler(nome, 'manufacturer'), ler(nome, 'bDeviceClass'), Promise.all(partes.map(tipoDe)), Promise.all(partes.map(ritmo))]);
      return {
        id: id.get(nome), pai: id.get(nome.slice(0, nome.lastIndexOf('.'))) ?? null, controlador: doBarramento.get(nome.split('-')[0]),
        porta: Number(nome.split(/[-.]/).at(-1)), nome: produto || marca, hub: classe === '09', tipos, hz: Math.max(0, ...ritmos)
      };
    }));
    return limpar({ controladores: pecas.length, aparelhos: lidos });
  };
}

function createUsbDissector({ platform = process.platform, fs, path, coletor = async () => null }) {
  const doLinux = platform === 'linux' ? criarLinux({ fs, path }) : null;
  return {
    async ler() {
      try {
        if (doLinux) return await doLinux();
        return platform === 'win32' ? doColetor(await coletor()) : null;
      } catch { return null; }
    }
  };
}

module.exports = { createUsbDissector, doColetor, limpar };
