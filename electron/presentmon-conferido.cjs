/*
 * Qual PresentMon o Nexo pode abrir (v0.11.20, item 32). O SHA-256 fixado em third-party/presentmon.lock.json já era
 * conferido ao montar o instalador; agora também antes de abrir o programa, no PC da pessoa:
 *
 *   o que veio com o Nexo  só abre se ainda for, byte a byte, o arquivo original da Intel
 *   o que a pessoa escolheu  abre se ainda for o mesmo arquivo do dia em que ela escolheu; trocou, ela escolhe de novo
 *
 * createPresentMon({ fs, crypto, lock, anotado, embutido }) → { achar(), escolher(arquivo), esquecer() }
 *   achar() → { path, source: 'escolhido'|'embutido'|null, conferido, motivo: null|'mudou'|'falta' } (path null = não abrir)
 */
'use strict';

function createPresentMon({ fs, crypto, lock, anotado, embutido }) {
  const conhecido = String(lock.sha256 || '').toLowerCase();
  let ultima = null; // { chave, hash }: 1 MB lido uma vez, enquanto o arquivo não muda

  async function hashDe(arquivo) {
    const s = await fs.stat(arquivo).catch(() => null);
    if (!s?.isFile()) return null;
    const chave = [arquivo, s.size, s.mtimeMs, s.ino].join('|');
    if (ultima?.chave !== chave) ultima = { chave, hash: crypto.createHash('sha256').update(await fs.readFile(arquivo)).digest('hex') };
    return ultima.hash;
  }
  const anotar = (arquivo, hash) => fs.writeFile(anotado(), `${arquivo}\n${hash}\n`, 'utf8');
  const resposta = (path, source, conferido, motivo = null) => ({ path, source, conferido, motivo });

  async function achar() {
    const [arquivo, hash] = (await fs.readFile(anotado(), 'utf8').catch(() => '')).split(/\r?\n/).map((l) => l.trim());
    const atual = arquivo ? await hashDe(arquivo) : null;
    if (atual) {
      if (!hash) await anotar(arquivo, atual); // escolhido antes da 0.11.20: vale o arquivo de hoje
      if (hash && hash !== atual) return resposta(null, 'escolhido', false, 'mudou');
      return resposta(arquivo, 'escolhido', atual === conhecido);
    }
    const daCasa = await hashDe(embutido());
    if (!daCasa) return resposta(null, null, false, 'falta');
    return daCasa === conhecido ? resposta(embutido(), 'embutido', true) : resposta(null, 'embutido', false, 'mudou');
  }
  async function escolher(arquivo) {
    const hash = await hashDe(arquivo);
    if (!hash) throw new Error('ENOENT');
    await anotar(arquivo, hash);
  }
  return { achar, escolher, esquecer: () => fs.rm(anotado(), { force: true }) };
}

module.exports = { createPresentMon };
