/*
 * Os drivers perigosos conhecidos (v0.11.21, item 60): a lista pública do projeto LOLDrivers, comparada só pela impressão digital
 * do arquivo ou pelo Authentihash, nunca pelo nome (um driver bom e um ruim podem se chamar igual).
 *
 * createPerigosos({ baixar, resumir, coletor, fs, path, pasta, now, porque }) →
 *   conferir(impressoes) → [{ nome, driver, malicioso }] só dos que estão na lista, ou null sem lista nenhuma
 *   emUso()              → o mesmo, para os drivers que o Windows está usando agora; null se não deu para saber
 *   doPacote(pasta)      → o mesmo, para os .sys de um pacote já aberto
 *   baixar({ etag }) → { status, bytes, etag }; resumir(bytes) → o resumo de electron/workers/drivers.cjs
 *   porque() → 'medida' | 'jogo' | '' (internet com limite: vale a lista guardada)
 * A lista é pedida no máximo uma vez por dia, e só baixa de novo se mudou no site.
 */
'use strict';

const ENDERECO = 'https://www.loldrivers.io/api/drivers.json';
const DIA = 24 * 3600 * 1000;
const FALHA_MS = 3600 * 1000;
const SHA256 = /^[0-9a-f]{64}$/i;

const valida = (lista) => Array.isArray(lista?.drivers) && lista.drivers.length > 0 && typeof lista.impressoes === 'object' && lista.impressoes !== null;

function procurar(lista, impressoes) {
  const achados = [];
  for (const { nome, sha256, authentihash } of impressoes) {
    const posicao = [sha256, authentihash].filter((h) => SHA256.test(String(h ?? ''))).map((h) => lista.impressoes[h.toLowerCase()]).find(Number.isInteger);
    const driver = lista.drivers[posicao];
    if (driver) achados.push({ nome: String(nome), driver: driver[0], malicioso: driver[1] === true });
  }
  return achados;
}

function createPerigosos({ baixar, resumir, coletor, fs, path, pasta, now = Date.now, porque = async () => '' }) {
  const arquivo = () => path.join(pasta(), 'drivers-perigosos.json');
  let guardada = null;
  let leitura = null; // uma leitura só do disco: uma segunda, atrasada, apagaria da memória a lista que acabou de chegar
  let falhou = -Infinity;
  let emCurso = null;

  async function doDisco() {
    leitura ??= fs.readFile(arquivo(), 'utf8').then((texto) => { const lida = JSON.parse(texto); if (valida(lida)) guardada = lida; }).catch(() => {});
    await leitura;
    return guardada;
  }
  async function guardar(lista) {
    guardada = lista;
    await fs.mkdir(pasta(), { recursive: true });
    await fs.writeFile(`${arquivo()}.novo`, JSON.stringify(lista));
    await fs.rename(`${arquivo()}.novo`, arquivo());
  }
  async function atualizar(antiga) {
    if (await porque()) return antiga;
    try {
      const { status, bytes, etag } = await baixar({ endereco: ENDERECO, etag: antiga?.etag ?? null });
      const nova = status === 304 && antiga ? { ...antiga, at: now() } : { ...(await resumir(bytes)), etag: etag ?? null, at: now() };
      if (!valida(nova)) throw new Error('formato');
      await guardar(nova).catch(() => {}); // disco cheio: vale a da memória
      return nova;
    } catch { falhou = now(); return antiga; }
  }
  /** Lista de ontem ou de hoje: responde na hora. Mais velha: confere no site antes; sem internet, vale a velha. */
  async function lista() {
    const antiga = await doDisco();
    const idade = antiga ? now() - antiga.at : Infinity;
    if ((idade >= 0 && idade < DIA) || now() - falhou < FALHA_MS) return antiga;
    emCurso ??= atualizar(antiga).finally(() => { emCurso = null; });
    return emCurso;
  }
  async function conferir(impressoes) {
    const atual = await lista();
    return atual && Array.isArray(impressoes) ? procurar(atual, impressoes) : null;
  }
  async function ler(args) {
    try { const lido = JSON.parse(String(await coletor(args))); return Array.isArray(lido) ? lido.filter((d) => d && typeof d === 'object') : null; } catch { return null; }
  }
  return { conferir, doPacote: async (dir) => conferir(await ler(['--sys', dir])), emUso: async () => { const lidos = await ler(['--sys']); return lidos?.length ? conferir(lidos) : null; } };
}

module.exports = { createPerigosos, ENDERECO };
