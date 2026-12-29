/*
 * Os ajustes do laboratório no Linux além do perfil de energia (v0.11.21, itens 13 e 18): ler o que este PC tem, mudar
 * pela mesa (linux/mesa.cjs, com a senha da pessoa), adotar e desfazer. Um valor que não está na tabela é o "do jeito que
 * estava" (COMO_ESTAVA): voltar a ele escreve de novo exatamente o que foi lido.
 *
 *   createAjustesLinux({ fs, run, mesa, gamemode, memoria, aperto, temPerfis, pasta }) → {
 *     ler()                    → { id: { available, current, values, senha } }
 *     aplicar(id, valor)       liga um valor; recusado vira erro
 *     voltar()                 devolve tudo e confere
 *     adotar(config)           → [{ arquivo|disco|gamemode, antes, depois, ficava }] do que mudou de verdade
 *     mudou(itens), desfazer(itens) }
 */
'use strict';

const { linuxTool } = require('../system-path.cjs');
const { escolhido, MGLRU, CLUSTER } = require('./zram-mglru.cjs');
const { GUARDADO, RECEITA_DO_ZRAM } = require('./mesa-casca.cjs');

const COMO_ESTAVA = 9;
const POLITICAS = '/sys/devices/system/cpu/cpufreq';
const AGENDADORES = ['none', 'mq-deadline', 'kyber', 'bfq'];
const COMPRESSAO = ['lz4', 'zstd'];
/** Quem já cuida do processador: com um deles ligado, o Nexo muda o perfil dele, e não o processador por baixo. */
const GERENTES = ['power-profiles-daemon', 'tuned', 'tlp', 'auto-cpufreq'];
/** valor → [governador, preferência de energia]; sem a preferência, o governador do meio é o que o núcleo tiver. */
const MODOS = [['powersave', 'power'], ['powersave', 'balance_power'], ['powersave', 'balance_performance'], ['performance', null]];
const DO_MEIO = ['schedutil', 'ondemand', 'conservative'];
const PRAZO_MS = 5000;

const indice = (lista, valor) => { const i = lista.indexOf(valor); return i < 0 ? COMO_ESTAVA : i; };

function createAjustesLinux({ fs, run, mesa, gamemode, memoria, aperto, temPerfis = async () => false, pasta, achar = linuxTool }) {
  const ler = (arquivo) => fs.readFile(arquivo, 'utf8').then((v) => v.trim(), () => null);
  const originais = new Map(); // id → [{ arquivo, valor }] lidos antes da primeira mudança
  let base = {};

  // ---- processador ----
  async function politicas() {
    const nomes = (await fs.readdir(POLITICAS).catch(() => [])).filter((n) => /^policy\d+$/.test(n));
    return Promise.all(nomes.map(async (n) => {
      const [governador, energia, tem] = await Promise.all(['scaling_governor', 'energy_performance_preference', 'scaling_available_governors'].map((f) => ler(`${POLITICAS}/${n}/${f}`)));
      return { pasta: `${POLITICAS}/${n}`, governador, energia, tem: (tem || '').split(/\s+/) };
    }));
  }
  const modoDe = (valor, p) => {
    if (p.energia !== null) return MODOS[valor];
    if (valor === 1) return [DO_MEIO.find((g) => p.tem.includes(g)), null];
    return [valor === 3 ? 'performance' : undefined, null]; // sem ela, "powersave" prende na velocidade mínima
  };
  async function outroCuida() {
    if (await temPerfis()) return true;
    const systemctl = achar('systemctl');
    if (!systemctl) return false;
    const { stdout } = await run(systemctl, ['is-active', ...GERENTES], PRAZO_MS);
    return String(stdout).split('\n').some((l) => l.trim() === 'active');
  }
  async function processador() {
    const lista = await politicas();
    if (!lista.length || lista.some((p) => !p.governador) || await outroCuida()) return null;
    const cabe = (valor) => lista.every((p) => p.tem.includes(modoDe(valor, p)[0]));
    const ligado = (valor) => lista.every((p) => { const [g, e] = modoDe(valor, p); return p.governador === g && (e === null || p.energia === e); });
    const values = [0, 1, 2, 3].filter(cabe);
    return { current: values.find(ligado) ?? COMO_ESTAVA, values, arquivos: [...lista.map((p) => `${p.pasta}/scaling_governor`), ...lista.filter((p) => p.energia !== null).map((p) => `${p.pasta}/energy_performance_preference`)] };
  }

  // ---- disco ----
  /** O disco onde o laboratório mede: o da pasta do Nexo, mesmo atrás de criptografia ou de um volume. */
  async function disco() {
    const [findmnt, lsblk] = [achar('findmnt'), achar('lsblk')];
    if (!findmnt || !lsblk) return null;
    const fonte = String((await run(findmnt, ['-no', 'SOURCE', '-T', pasta], PRAZO_MS)).stdout).split('[')[0].trim();
    if (!fonte.startsWith('/dev/')) return null;
    const { stdout } = await run(lsblk, ['-nrso', 'NAME,TYPE', fonte], PRAZO_MS);
    const discos = [...new Set(String(stdout).split('\n').map((l) => l.trim().split(/\s+/)).filter((c) => c[1] === 'disk').map((c) => c[0]))];
    if (discos.length !== 1 || !/^[a-z][a-z0-9]*$/.test(discos[0])) return null;
    const arquivo = `/sys/block/${discos[0]}/queue/scheduler`;
    const { atual, todos } = escolhido(await ler(arquivo) || '');
    return atual ? { current: indice(AGENDADORES, atual), values: AGENDADORES.map((_, i) => i).filter((i) => todos.includes(AGENDADORES[i])), arquivos: [arquivo] } : null;
  }

  // ---- memória apertada ----
  async function daMemoria() {
    const [pode, agora] = await Promise.all([aperto.pode(), memoria.ler()]);
    if (!pode) return {};
    const tipos = COMPRESSAO.map((_, i) => i).filter((i) => agora.zram.tipos.includes(COMPRESSAO[i]));
    return {
      mglru: agora.mglru === null ? null : { current: agora.mglru, values: [0, 7], arquivos: [MGLRU] },
      pagecluster: agora.cluster === null ? null : { current: agora.cluster, values: [0, 1, 2, 3], arquivos: [CLUSTER] },
      zramtipo: agora.zram.porque ? null : { current: indice(COMPRESSAO, agora.zram.tipo), values: tipos, zram: { disco: agora.zram.disco, tipo: agora.zram.tipo }, arquivos: [] }
    };
  }

  async function tudo() {
    const [cpulinux, agendadordisco, apertada, jogo] = await Promise.all([processador(), disco(), daMemoria(), gamemode.tem() ? gamemode.ativo() : null]);
    // Com um jogo já segurando o GameMode, "desligado" não existe para comparar.
    return { cpulinux, agendadordisco, ...apertada, gamemode: jogo === false ? { current: 0, values: [0, 1], arquivos: [] } : null };
  }
  async function lerTudo() {
    const achados = await tudo();
    return Object.fromEntries(Object.entries(achados).filter(([, a]) => a && a.values.some((v) => v !== a.current))
      .map(([id, a]) => [id, { available: true, current: a.current, values: a.values, senha: id !== 'gamemode' }]));
  }

  /** Guarda o que cada arquivo tem agora, na ordem em que deve voltar. */
  async function comecar() {
    base = Object.fromEntries(Object.entries(await tudo()).filter(([, a]) => a));
    originais.clear();
    for (const [id, a] of Object.entries(base)) {
      // eslint-disable-next-line no-await-in-loop -- poucos arquivos, lidos uma vez
      originais.set(id, await Promise.all(a.arquivos.map(async (arquivo) => ({ arquivo, valor: escolhido(await ler(arquivo)).atual || await ler(arquivo) }))));
    }
    return Object.fromEntries(Object.entries(base).filter(([id]) => id === 'gamemode' || mesa.aberta()).map(([id, a]) => [id, a.current]));
  }

  async function escrever(pares) { for (const { arquivo, valor } of pares) await mesa.poe(arquivo, valor); } // eslint-disable-line no-await-in-loop -- a ordem importa
  async function paresDe(id, valor) {
    if (id === 'agendadordisco') return [{ arquivo: base[id].arquivos[0], valor: AGENDADORES[valor] }];
    if (id !== 'cpulinux') return [{ arquivo: base[id].arquivos[0], valor: String(valor) }];
    const lista = await politicas();
    return [...lista.map((p) => ({ arquivo: `${p.pasta}/scaling_governor`, valor: modoDe(valor, p)[0] })),
      ...lista.filter((p) => p.energia !== null && modoDe(valor, p)[1]).map((p) => ({ arquivo: `${p.pasta}/energy_performance_preference`, valor: modoDe(valor, p)[1] }))];
  }
  async function aplicar(id, valor) {
    const este = base[id];
    if (!este || (valor !== este.current && !este.values.includes(valor))) throw new Error('fora');
    if (id === 'gamemode') { if (!await (valor === 1 ? gamemode.segurar() : gamemode.soltar())) throw new Error('gamemode'); return; }
    if (id === 'zramtipo') { await mesa.zram(este.zram.disco, valor === este.current ? este.zram.tipo : COMPRESSAO[valor]); return; }
    if (valor === este.current) { await escrever(originais.get(id)); return; }
    // O governador muda a preferência de energia sozinho: as duas são guardadas antes de qualquer mudança.
    for (const arquivo of este.arquivos) await mesa.guarda(arquivo); // eslint-disable-line no-await-in-loop -- um pedido por vez
    await escrever(await paresDe(id, valor));
    if ((await tudo())[id]?.current === este.current) throw new Error('recusou');
  }

  async function voltar() {
    await gamemode.soltar();
    if (mesa.aberta()) await mesa.volta();
    const agora = await tudo();
    return Object.entries(base).every(([id, a]) => id === 'gamemode' || !agora[id] || agora[id].current === a.current);
  }

  const guardados = async () => (await ler(GUARDADO) || '').split('\n').filter((l) => l.startsWith('w ')).map((l) => l.split(' ')[1]);
  async function adotar(config) {
    const itens = [];
    const jaFicava = await guardados();
    for (const [id, valor] of Object.entries(config)) {
      const este = base[id];
      if (!este || valor === este.current) continue;
      if (id === 'gamemode') { itens.push({ gamemode: true, antes: false, depois: true }); continue; }
      await aplicar(id, valor); // eslint-disable-line no-await-in-loop -- um pedido por vez
      if (id === 'zramtipo') {
        const ficava = Boolean(await ler(RECEITA_DO_ZRAM)); // eslint-disable-line no-await-in-loop -- idem
        await mesa.zramFica(este.zram.disco); // eslint-disable-line no-await-in-loop -- idem
        itens.push({ disco: este.zram.disco, antes: este.zram.tipo, depois: COMPRESSAO[valor], ficava });
        continue;
      }
      for (const { arquivo, valor: antes } of originais.get(id)) {
        const agora = await ler(arquivo); // eslint-disable-line no-await-in-loop -- idem
        await mesa.fica(arquivo); // eslint-disable-line no-await-in-loop -- idem
        itens.push({ arquivo, antes, depois: escolhido(agora).atual || agora, ficava: jaFicava.includes(arquivo) });
      }
    }
    return itens;
  }

  const agoraDe = async (item) => { const v = await ler(item.disco ? `/sys/block/${item.disco}/comp_algorithm` : item.arquivo); return v === null ? null : escolhido(v).atual || v; };
  /** Alguém mudou um deles depois que o Nexo adotou? */
  async function mudou(itens) {
    const valores = await Promise.all(itens.filter((i) => !i.gamemode).map(async (i) => (await agoraDe(i)) === i.depois));
    return valores.includes(false);
  }
  async function desfazer(itens) {
    for (const item of itens.filter((i) => !i.gamemode)) {
      /* eslint-disable no-await-in-loop -- um pedido por vez à mesa */
      if (item.disco) { await mesa.zram(item.disco, item.antes); await mesa.zramFica(item.disco, item.ficava === true); continue; }
      // Uma preferência que o governador de antes já põe sozinho pode recusar a escrita: vale o que ficou.
      await mesa.poe(item.arquivo, item.antes).catch((error) => { if (error.motivo !== 'recusou') throw error; });
      if (await agoraDe(item) !== item.antes) throw new Error('voltar');
      await (item.ficava ? mesa.fica(item.arquivo) : mesa.solta(item.arquivo));
      /* eslint-enable no-await-in-loop */
    }
    return true;
  }

  return { ler: lerTudo, comecar, aplicar, voltar, adotar, mudou, desfazer };
}

const PALAVRA = /^[a-z0-9_-]{1,40}$/;
const ARQUIVO = /^\/(sys|proc)\/[A-Za-z0-9_/.-]{1,160}$/;
/** O formato que adotar() grava no Diário. */
function itemDoDiario(item) {
  if (!item || typeof item !== 'object') return false;
  if (item.gamemode === true) return typeof item.antes === 'boolean' && typeof item.depois === 'boolean';
  if (!PALAVRA.test(item.antes) || !PALAVRA.test(item.depois)) return false;
  return item.disco ? /^zram\d{1,2}$/.test(item.disco) : ARQUIVO.test(item.arquivo) && !String(item.arquivo).includes('..');
}

module.exports = { createAjustesLinux, itemDoDiario, COMO_ESTAVA, AGENDADORES, COMPRESSAO, MODOS };
