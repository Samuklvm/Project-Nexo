/*
 * Snapshots em 2 camadas (v0.11.18, item 60).
 *
 * Camada A (aqui): antes de cada mudança, uma pasta em <userData>/copias com o valor anterior de tudo o que vai mudar,
 * em até 400 ms e sem pedir administrador. Serve quando o Diário não puder ajudar (o Nexo não abre, os dados do app se
 * perderam): o antes.reg volta com dois cliques e o LEIA-ME explica.
 * Camada B: o ponto de restauração do Windows, com administrador, nas mudanças de sistema (electron/elevate.cjs; já
 * passa por cima do limite de um ponto a cada 24 h).
 *
 * createCopias({ fs, path, dir, run, textos, registrar }) →
 *   guardar({ origem, valores, energia, outros, plano }) → { id, ms, arquivos } | null
 *       `valores` sem o campo value são lidos agora (veja registro.cjs); plano: true guarda também o plano de energia ativo.
 *   listar() → [{ id, at, origem, itens }]
 *
 * Uma cópia que falha nunca impede a mudança: o valor anterior continua indo para o Diário. A falha vai para o registro.
 */
'use strict';

const Registro = require('./registro.cjs');

const PRAZO_MS = 400;
const MANTER = 30;
const PARALELAS = 8;
const GUID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i;
const ID = /^\d{8}-\d{6}-\d{3}-[a-z-]{1,24}$/;
const BOM = '\ufeff';

function createCopias({ fs, path, dir, run, textos = () => '', registrar = () => {}, now = Date.now, prazoMs = PRAZO_MS, manter = MANTER }) {
  const idDe = (at, origem) => `${new Date(at).toISOString().replace(/[-:Z]/g, '').replace('T', '-').replace('.', '-')}-${String(origem).toLowerCase().replace(/[^a-z-]/g, '').slice(0, 24) || 'mudanca'}`;

  /**
   * Lê os valores que quem chamou não tinha: uma leitura por chave, poucos processos por vez, até o prazo. Devolve os
   * que dá para escrever no .reg e os que ninguém conseguiu ler (nem agora, nem na última leitura do Nexo).
   */
  async function completar(valores, ateMs) {
    const chaves = new Map();
    for (const v of valores) if (v.value === undefined) chaves.set(`${v.hive}\\${v.key}`, null);
    const fila = [...chaves.keys()];
    const lidas = new Map();
    let acabou = false;
    const trabalhar = async () => {
      let chave = fila.pop();
      while (chave) {
        const r = await run('reg', ['query', chave]); // eslint-disable-line no-await-in-loop -- fila com poucos trabalhadores
        // código 1 = a chave não existe; "não rodou" ou "passou do tempo" não provam nada
        if (r.rodou !== false && (r.code === 0 || r.code === 1)) lidas.set(chave, r.code === 0 ? r.stdout : '');
        chave = acabou ? null : fila.pop(); // o prazo passou: ninguém pega mais nada
      }
    };
    await ateOPrazo(Promise.all(Array.from({ length: Math.min(PARALELAS, fila.length) }, trabalhar)), ateMs);
    acabou = true;
    const out = { prontos: [], naoLidos: [] };
    for (const { visto, ...v } of valores) {
      if (v.value !== undefined) { out.prontos.push(v); continue; }
      const chave = `${v.hive}\\${v.key}`;
      const agora = lidas.has(chave) ? Registro.lerReg(lidas.get(chave), v.name) : undefined;
      if (agora !== undefined) out.prontos.push({ ...v, value: null, ...agora });
      else if (visto !== undefined) out.prontos.push({ ...v, value: visto, deAntes: true });
      else out.naoLidos.push({ hive: v.hive, key: v.key, name: v.name });
    }
    return out;
  }

  async function ateOPrazo(promessa, ateMs) {
    let relogio;
    const prazo = new Promise((resolve) => { relogio = setTimeout(resolve, Math.max(0, ateMs - now())); });
    await Promise.race([promessa, prazo]);
    clearTimeout(relogio);
  }

  /** O plano ativo: sempre o GUID; o arquivo .pow quando o Windows deixar (pode pedir administrador). */
  async function guardarPlano(pasta, plano) {
    plano.guid = GUID.exec((await run('powercfg', ['/getactivescheme'])).stdout || '')?.[0]?.toLowerCase() || null;
    if (plano.guid) plano.arquivo = (await run('powercfg', ['/export', path.join(pasta, 'plano.pow'), plano.guid])).code === 0;
  }

  async function podar() {
    const ids = (await fs.readdir(dir).catch(() => [])).filter((nome) => ID.test(nome)).sort();
    for (const id of ids.slice(0, Math.max(0, ids.length - manter))) await fs.rm(path.join(dir, id), { recursive: true, force: true }).catch(() => {}); // eslint-disable-line no-await-in-loop -- quase sempre uma só
  }

  async function guardar({ origem, valores = [], energia = [], outros = [], plano = false }) {
    if (!valores.length && !energia.length && !outros.length && !plano) return null;
    const at = now();
    const id = idDe(at, origem);
    const pasta = path.join(dir, id);
    try {
      await fs.mkdir(pasta, { recursive: true });
      const ativo = { guid: null, arquivo: false };
      const comPlano = plano || energia.length > 0;
      const exportar = comPlano ? guardarPlano(pasta, ativo).catch(() => {}) : Promise.resolve();
      const { prontos, naoLidos } = await completar(valores, at + prazoMs);
      // o plano pode demorar; passou do prazo, a mudança segue (os valores do plano que vão mudar estão no copia.json)
      if (comPlano) await ateOPrazo(exportar, at + prazoMs);
      const pow = ativo.arquivo;
      const arquivos = ['copia.json', 'LEIA-ME.txt'];
      if (prontos.length) {
        arquivos.unshift('antes.reg');
        await fs.writeFile(path.join(pasta, 'antes.reg'), BOM + Registro.texto(prontos), 'utf16le');
      }
      if (pow) arquivos.push('plano.pow');
      await fs.writeFile(path.join(pasta, 'copia.json'), JSON.stringify({ versao: 1, at, origem, valores: prontos, naoLidos, energia, outros, plano: comPlano ? { guid: ativo.guid, arquivo: pow } : null }, null, 2), 'utf8');
      await fs.writeFile(path.join(pasta, 'LEIA-ME.txt'), BOM + textos({ reg: prontos.length > 0, pow, at }), 'utf8');
      if (naoLidos.length) registrar(`a cópia de antes de ${origem} ficou sem ${naoLidos.length} de ${valores.length} valores (não deu para ler a tempo)`);
      const ms = now() - at;
      podar().catch(() => {});
      if (ms > prazoMs * 3) registrar(`a cópia de antes de ${origem} levou ${ms} ms`);
      return { id, ms, arquivos };
    } catch (erro) {
      registrar(`a cópia de antes de ${origem} falhou: ${erro?.message || erro}`);
      return null;
    }
  }

  async function listar() {
    const ids = (await fs.readdir(dir).catch(() => [])).filter((nome) => ID.test(nome)).sort().reverse();
    const lidas = await Promise.all(ids.map(async (id) => {
      try {
        const c = JSON.parse(await fs.readFile(path.join(dir, id, 'copia.json'), 'utf8'));
        return { id, at: c.at, origem: c.origem, itens: c.valores.length + c.energia.length + c.outros.length };
      } catch { return null; }
    }));
    return lidas.filter(Boolean);
  }

  return { dir, guardar, listar };
}

module.exports = { PRAZO_MS, MANTER, createCopias };
