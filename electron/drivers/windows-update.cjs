/*
 * Os drivers que o Windows Update tem para este PC (v0.11.21, item 53), até os opcionais. Quem procura é o coletor
 * ("Nexo.SensorHost.exe --wu-drivers", sensor-host/WindowsUpdateDrivers.cs), e o link do arquivo vem do Catálogo do Microsoft
 * Update, pelo mesmo código. Nada é instalado por aqui: o arquivo segue o mesmo caminho dos outros drivers.
 *
 * createWindowsUpdate({ coletor, linkDe, ler, gravar, now }) → { lookup({ force }), settled() }
 *   coletor: async () => a linha em JSON; linkDe: async (id) => endereço do .cab ou null; ler()/gravar(v): a última busca boa.
 *   lookup() responde na hora, com o que já se sabe: { pending, at, erro: null|'desligado'|'falhou', drivers: [{ id, hwid,
 *   title, model, version, date, provider, cls, bytes, falhas, url }] }. A busca leva de segundos a minutos e corre em segundo plano.
 */
'use strict';

const TTL = 6 * 3600 * 1000;
const FALHA_TTL = 30 * 60 * 1000;
const DE_NOVO_MS = 60 * 1000; // "conferir de novo" logo depois de uma busca usa a mesma
const MAX = 60;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** O serviço do Windows Update desativado, ou barrado por regra do PC. */
const DESLIGADO = new Set(['0x80070422', '0x8024002E']);
const texto = (v, max) => (typeof v === 'string' ? v.replaceAll(/\p{Cc}+/gu, ' ').trim().slice(0, max) : '');

/** O Windows Update só escreve a versão no fim do título: "Intel - net - 23.60.1.2" ou "Realtek Driver Update (6.0.1.2)". */
function versaoDoTitulo(titulo) {
  const achadas = titulo.match(/\d{1,6}(?:\.\d{1,6}){1,3}/g);
  return achadas ? achadas.at(-1) : null;
}

function umDriver(d) {
  const id = String(d?.id ?? '').toLowerCase();
  const title = texto(d?.titulo, 160);
  const hwid = texto(d?.aparelho, 200).toUpperCase();
  // Firmware e BIOS também chegam por aqui, e esses o Nexo nunca instala.
  if (!GUID.test(id) || !title || !hwid || hwid.startsWith('UEFI\\') || /^firmware$/i.test(String(d.classe))) return null;
  return {
    id, hwid, title, model: texto(d.modelo, 90) || null, version: versaoDoTitulo(title), date: /^\d{4}-\d{2}-\d{2}$/.test(String(d.data)) ? d.data : null,
    provider: texto(d.provedor, 60) || null, cls: texto(d.classe, 40).toUpperCase(), bytes: Number.isSafeInteger(d.bytes) && d.bytes > 0 ? d.bytes : null,
    falhas: (Array.isArray(d.falhas) ? d.falhas : []).filter((c) => /^CVE-\d{4}-\d{4,7}$/.test(c)).slice(0, 10), url: null
  };
}

function doColetor(stdout) {
  let lido;
  try { lido = JSON.parse(String(stdout)); } catch { return { erro: 'falhou' }; }
  if (lido?.resultado !== 2 && lido?.resultado !== 3) return { erro: DESLIGADO.has(String(lido?.erro).toUpperCase().replace('0X', '0x')) ? 'desligado' : 'falhou' };
  return { drivers: (Array.isArray(lido.drivers) ? lido.drivers : []).slice(0, MAX).map(umDriver).filter(Boolean) };
}

function createWindowsUpdate({ coletor, linkDe = async () => null, ler = () => null, gravar = () => {}, now = () => Date.now() }) {
  let ultima; // { at, erro, drivers }
  let emCurso = null;
  function lembrar() {
    if (ultima !== undefined) return;
    const g = ler();
    ultima = Number.isFinite(g?.at) && g.at <= now() && Array.isArray(g.drivers) ? { at: g.at, erro: null, drivers: g.drivers } : null;
  }
  async function procurar() {
    let lido;
    try { lido = doColetor(await coletor()); } catch { lido = { erro: 'falhou' }; }
    if (lido.erro) return { at: now(), erro: lido.erro, drivers: [] };
    // Um de cada vez: são poucos, e o Catálogo corta quem pede muito de uma vez.
    for (const driver of lido.drivers) driver.url = await linkDe(driver.id).catch(() => null); // eslint-disable-line no-await-in-loop
    return { at: now(), erro: null, drivers: lido.drivers };
  }
  return {
    lookup({ force = false } = {}) {
      lembrar();
      const idade = ultima ? now() - ultima.at : Infinity;
      if (!emCurso && idade >= (force ? DE_NOVO_MS : ultima?.erro ? FALHA_TTL : TTL)) {
        emCurso = procurar().then((r) => { ultima = r; if (!r.erro) gravar({ at: r.at, drivers: r.drivers }); }).finally(() => { emCurso = null; });
      }
      return { pending: emCurso !== null, at: ultima?.at ?? null, erro: ultima?.erro ?? null, drivers: ultima?.drivers ?? [] };
    },
    settled: () => Promise.resolve(emCurso)
  };
}

module.exports = { createWindowsUpdate, doColetor, versaoDoTitulo };
