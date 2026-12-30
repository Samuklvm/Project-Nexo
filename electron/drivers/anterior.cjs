/*
 * O driver que estava antes (v0.11.21, item 52): logo antes de instalar um driver novo, o Nexo guarda o que a peça usa, com os
 * pacotes que o completam (extensões e componentes), e deixa voltar a ele com um clique.
 *  - Guardar: dentro da própria janela de administrador da instalação ("pnputil /export-driver"), em Documentos\Nexo\Drivers
 *    anteriores. Fica só o último de cada cartão. Sem espaço no disco, a instalação segue sem a cópia (e com o ponto de
 *    restauração de sempre).
 *  - Voltar: o Windows recusa um driver mais antigo que o atual, então a volta usa a instalação forçada que ele oferece
 *    (driverRestoreBody com `forcar`, em electron/driver-backup.cjs). Depois dela, a versão que saiu fica segurada: o cartão
 *    não chama mais de "atualização" até o fabricante publicar outra.
 *  - Placa de vídeo: se a tela apagar logo depois da instalação, a volta é automática (electron/elevate/vigia-da-tela.cjs).
 */
'use strict';
const { stampName, validName, META } = require('../driver-backup.cjs');
const { t } = require('../../src/i18n.js');

const OEM = /^oem\d{1,5}\.inf$/i;
const ESPACO = 5 * 1024 ** 3; // um driver de vídeo passa de 1 GB
const MAX_PACOTES = 24;
const texto = (valor, max = 200) => (typeof valor === 'string' ? valor.slice(0, max) : '');

/** Os pacotes de fora do Windows que as peças usam: o do driver, as extensões ("oem7.inf:…") e os dos componentes delas. */
function pacotesDas(lista, nomes) {
  const donos = new Set();
  lista.forEach((aparelho, i) => { if (nomes.includes(aparelho.nome)) donos.add(i); });
  const deles = lista.filter((aparelho, i) => donos.has(i) || (donos.has(aparelho.pai) && /^softwarecomponent$/i.test(String(aparelho.classe))));
  const infs = deles.flatMap((aparelho) => [aparelho.inf, ...(aparelho.extensoes || []).map((extensao) => String(extensao).split(':')[0])]);
  return [...new Set(infs.map((inf) => String(inf ?? '').toLowerCase()).filter((inf) => OEM.test(inf)))].slice(0, MAX_PACOTES);
}
const versoesDas = (lista, nomes) => Object.fromEntries(lista.filter((a) => nomes.includes(a.nome) && a.versao && OEM.test(String(a.inf))).map((a) => [a.nome, a.versao]));

function createAnteriores({ fs, path, raiz, pnp, cartao, pecasDe, ler, gravar, elevate, aoVoltar = () => {}, sistema = () => process.env.SystemRoot || 'C:\\Windows', now = () => Date.now() }) {
  const caminho = (nome) => { if (!validName(nome)) throw new Error(t('system.drivers.esseBackupNaoExiste')); return path.join(raiz(), nome); };
  const apagar = (nome) => fs.rm(caminho(nome), { recursive: true, force: true }).catch(() => {});

  /** O que guardar antes de instalar este cartão, ou null (peça sem driver, driver que já vem no Windows, disco cheio). */
  async function preparar(id) {
    const item = cartao(id);
    const pecas = item ? pecasDe(item) : [];
    const lista = pecas.length ? await pnp.ler() : null;
    const infs = lista ? pacotesDas(lista, pecas) : [];
    if (!infs.length) return null;
    await fs.mkdir(raiz(), { recursive: true });
    const cabe = async (pasta, bytes) => { const disco = await fs.statfs(pasta).catch(() => null); return !disco || disco.bavail * disco.bsize >= bytes; };
    if (!(await cabe(raiz(), ESPACO))) return null;
    // Vigiar a tela pede uma segunda cópia, passageira, no disco do Windows.
    const vigiar = lista.some((a) => pecas.includes(a.nome) && /^display$/i.test(String(a.classe))) && await cabe(sistema(), 2 * ESPACO);
    const base = stampName(new Date(now()));
    const usados = new Set(await fs.readdir(raiz()).catch(() => []));
    const nome = [base, ...Array.from({ length: 9 }, (_, i) => `${base} (${i + 2})`)].find((n) => !usados.has(n));
    if (!nome) return null;
    return { nome, dest: caminho(nome), root: raiz(), infs, vigiar, meta: { at: now(), cartao: id, nova: texto(item.latest?.version, 40), pecas, versoes: versoesDas(lista, pecas) } };
  }
  /** Instalou: a cópia fica, e a anterior do mesmo cartão sai. Não instalou: a cópia não serve para nada. */
  async function terminar(antes, resultado) {
    if (resultado?.voltou && antes?.meta.nova) segurar(antes.meta.cartao, antes.meta.nova, 'tela');
    if (resultado?.ok) soltar(antes?.meta.cartao ?? resultado.id);
    if (!antes) return;
    const copiados = (await fs.readdir(antes.dest, { recursive: true }).catch(() => [])).filter((nome) => /\.inf$/i.test(nome)).length;
    const serve = resultado?.ok || resultado?.voltou === false; // a volta automática falhou: a cópia fica para tentar de novo
    if (!serve || !copiados) { await apagar(antes.nome); return; }
    await fs.writeFile(path.join(antes.dest, META), JSON.stringify({ ...antes.meta, count: copiados }));
    for (const velho of await listar()) if (velho.cartao === antes.meta.cartao && velho.name !== antes.nome) await apagar(velho.name);
  }

  async function tamanho(pasta) {
    const nomes = await fs.readdir(pasta, { recursive: true }).catch(() => []);
    let bytes = 0;
    for (const nome of nomes) bytes += (await fs.stat(path.join(pasta, nome)).catch(() => null))?.size ?? 0;
    return bytes;
  }
  async function listar() {
    const guardados = [];
    for (const name of (await fs.readdir(raiz()).catch(() => [])).filter(validName)) {
      let meta = null;
      try { meta = JSON.parse(await fs.readFile(path.join(caminho(name), META), 'utf8')); } catch { continue; } // instalação em curso, ou pasta mexida
      const versoes = Object.fromEntries(Object.entries(meta?.versoes || {}).slice(0, 60).map(([peca, versao]) => [texto(peca), texto(versao, 40)]));
      if (!Number.isFinite(meta?.at) || !Object.keys(versoes).length) continue;
      guardados.push({ name, at: meta.at, cartao: texto(meta.cartao), nova: texto(meta.nova, 40), versoes, bytes: await tamanho(caminho(name)) });
    }
    return guardados.toSorted((a, b) => b.at - a.at);
  }

  const segurados = () => { const lido = ler(); return lido && typeof lido === 'object' ? lido : {}; };
  /** `como`: 'tela' (a tela apagou e a volta foi automática) ou 'voltou' (a pessoa pediu). */
  function segurar(id, versao, como) {
    gravar({ ...segurados(), [id]: versao });
    aoVoltar({ cartao: id, versao, como });
  }
  function soltar(id) {
    const { [id]: saiu, ...resto } = segurados();
    if (saiu) gravar(resto);
  }

  async function voltar(nome) {
    const guardado = (await listar()).find((g) => g.name === nome);
    if (!guardado) throw new Error(t('system.drivers.esseBackupNaoExiste'));
    let resposta;
    try { resposta = await elevate('driver-rollback', { dir: caminho(nome), root: raiz() }); } catch (erro) { return { ok: false, restart: false, note: texto(erro?.message) || t('system.drivers.naoConseguiRestaurar') }; }
    if (resposta?.declined) return { ok: false, restart: false, note: t('system.drivers.voceRecusouPermissaoAdministrador') };
    const r = resposta?.result;
    if (!r?.ok) return { ok: false, restart: false, note: texto(r?.note) || t('system.drivers.restauracaoNaoTerminou') };
    if (guardado.cartao && guardado.nova) segurar(guardado.cartao, guardado.nova, 'voltou');
    return { ok: true, restart: r.restart === true, cartao: guardado.cartao, note: '' };
  }
  async function limpar() {
    const todos = await listar();
    for (const { name } of todos) await apagar(name);
    return { ok: true, bytes: todos.reduce((soma, g) => soma + g.bytes, 0) };
  }
  return { preparar, terminar, listar, segurados, voltar, limpar };
}

module.exports = { createAnteriores, pacotesDas, versoesDas };
