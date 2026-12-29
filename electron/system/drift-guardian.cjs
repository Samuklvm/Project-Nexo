/*
 * O guardião contra o Windows Update (0.11.19, item 61). Uma atualização às vezes devolve ajustes ao padrão do Windows.
 * O Nexo confere só o que a pessoa adotou (o que está valendo no Diário e nas otimizações) e põe de volta o que a
 * atualização desfez. O que a PESSOA mudou depois é dela: sai da guarda e não é tocado.
 *
 * Como separar um do outro: o Windows avisa quando começa a instalar (43) e quando termina (19). O Nexo confere no
 * começo, no fim e quando o número da versão do Windows muda. Só é culpa da atualização o ajuste que estava certo até um
 * dia antes dela e depois apareceu com o valor de antes do Nexo ou com o padrão do Windows. Na dúvida, um cartão pergunta.
 *
 * Atualização de antivírus (todo dia) e de app da Loja não mexe em ajuste: contar essas faria toda mudança da pessoa
 * parecer culpa do Windows.
 *
 *   decidir({ ajustes, lidos, vistos, soltos, eventos, build, agora, desde, deFabrica })
 *     → { certos, sozinhos, duvidas, daPessoa }   listas de ajustes
 *   createDriftGuardian({ ler, gravar, adotados, lerAjustes, lerEventos, retidos, repor, podeSozinho, deFabrica, now })
 *     conferir()         → { repostos, aviso } ou null (nada mudou, ou não deu para ler)
 *     pedindo()          → o aviso que espera resposta
 *     resolver(id, ação) 'repor' | 'deixar'
 */
'use strict';

const { randomUUID } = require('node:crypto');

const DIA = 86400000;
const CERTEZA_MS = DIA;      // quanto tempo antes da atualização o ajuste precisa ter sido visto certo
const MAX_POR_VERSAO = 2;    // o Windows desfez de novo na mesma versão: em vez de teimar, pergunta
const MAX_AVISOS = 6;
const MAX_CHAVES = 400;
const TIPOS = { 19: 'instalou', 43: 'comecou', 44: 'baixou' };
/** Definições e motor do antivírus, ferramenta de remoção de malware e o app Segurança do Windows. */
const ANTIVIRUS = /\bKB(?:2267602|915597|4052623|890830|5007651)\b/i;
/** "9NBLGGH4NNS1-Microsoft.DesktopAppInstaller": app da Loja. */
const DA_LOJA = /^[0-9A-Z]{12}-/;

const SCRIPT = (desde) => String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$desde = [DateTimeOffset]::FromUnixTimeMilliseconds(${Math.trunc(desde)}).LocalDateTime
$o = @()
try {
  foreach ($e in @(Get-WinEvent -FilterHashtable @{ LogName = 'System'; ProviderName = 'Microsoft-Windows-WindowsUpdateClient'; Id = 19, 43; StartTime = $desde } -MaxEvents 300 -ErrorAction Stop)) {
    $n = @(([xml]$e.ToXml()).Event.EventData.Data) | Where-Object { $_.Name -eq 'updateTitle' } | Select-Object -First 1
    $o += @{ id = [int]$e.Id; at = ([DateTimeOffset]$e.TimeCreated).ToUnixTimeMilliseconds(); titulo = [string]$n.'#text' }
  }
} catch {}
[Console]::Out.Write((ConvertTo-Json -InputObject @($o) -Compress -Depth 3))`;

/** Uma linha do registro do Windows → { tipo, at, kb }, ou null se não é uma atualização que possa mexer em ajuste. */
function evento(bruto) {
  const tipo = TIPOS[bruto?.id];
  const titulo = String(bruto?.titulo || '').slice(0, 300);
  if (!tipo || !Number.isFinite(bruto.at) || ANTIVIRUS.test(titulo) || DA_LOJA.test(titulo)) return null;
  return { tipo, at: bruto.at, kb: /\bKB\d{6,8}\b/i.exec(titulo)?.[0].toUpperCase() || null };
}
const interpretar = (brutos) => (Array.isArray(brutos) ? brutos : brutos ? [brutos] : []).map(evento).filter(Boolean).sort((a, b) => a.at - b.at);

const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const chaveDe = (ajuste) => `${ajuste.id}:${JSON.stringify(ajuste.depois)}:${ajuste.at}`;

/** Quando a atualização que pode ter mexido no ajuste começou, ou null. */
function mudancaDoWindows(visto, eventos, build, agora) {
  const primeiro = eventos.find((e) => e.tipo !== 'baixou' && e.at > visto.at);
  if (primeiro) return primeiro.at;
  return visto.build && build && visto.build !== build ? agora : null;
}

function decidir({ ajustes, lidos, vistos, soltos, eventos, build, agora, desde, deFabrica }) {
  const saida = { certos: [], sozinhos: [], duvidas: [], daPessoa: [] };
  for (const ajuste of ajustes) {
    const chave = chaveDe(ajuste);
    const item = lidos.get(ajuste.id);
    // Sem leitura, ou uma política da empresa passou a mandar nele: não há o que dizer nem o que mexer.
    if (soltos[chave] || !item?.available) continue;
    if (igual(item.values, ajuste.depois)) { saida.certos.push(ajuste); continue; }
    // Adotado antes de o guardião existir e já diferente: não dá para saber quem mudou.
    const visto = vistos[chave] || (ajuste.at >= desde ? { at: ajuste.at, build: null } : null);
    const quando = visto && mudancaDoWindows(visto, eventos, build, agora);
    if (!quando || !(igual(item.values, ajuste.antes) || deFabrica(ajuste.id, item.values))) saida.daPessoa.push(ajuste);
    else (quando - visto.at <= CERTEZA_MS ? saida.sozinhos : saida.duvidas).push(ajuste);
  }
  return saida;
}

/**
 * adotados() → [{ id, antes, depois, at }], o que vale hoje; lerAjustes() → { build, itens: Map } ou null se falhou;
 * lerEventos(desde) → eventos; retidos(build) → Set de ids com problema conhecido nesta versão do Windows;
 * repor(ajustes, { sozinho }) → os ids que voltaram; podeSozinho(ajustes) → dá para repor sem abrir janela?
 */
function createDriftGuardian({ ler, gravar, adotados, lerAjustes, lerEventos, retidos, repor, podeSozinho, deFabrica, now = Date.now }) {
  const estado = () => {
    const e = ler() || {};
    const mapa = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? { ...v } : {});
    return { desde: Number.isFinite(e.desde) ? e.desde : now(), vistos: mapa(e.vistos), soltos: mapa(e.soltos), vezes: mapa(e.vezes), avisos: Array.isArray(e.avisos) ? e.avisos : [] };
  };
  const pedindo = () => estado().avisos.filter((aviso) => !aviso.visto).at(-1) || null;
  /** Só guarda o que ainda diz respeito a um ajuste adotado. */
  function salvar(e, ajustes) {
    const vivas = new Set(ajustes.map(chaveDe).slice(-MAX_CHAVES));
    const podar = (mapa) => Object.fromEntries(Object.entries(mapa).filter(([chave]) => vivas.has(chave)));
    gravar({ ...e, vistos: podar(e.vistos), soltos: podar(e.soltos), vezes: podar(e.vezes), avisos: e.avisos.slice(-MAX_AVISOS) });
  }
  function anotarRepostos(e, ajustes, build) {
    for (const ajuste of ajustes) {
      const chave = chaveDe(ajuste);
      e.vistos[chave] = { at: now(), build };
      e.vezes[chave] = { build, n: (e.vezes[chave]?.build === build ? e.vezes[chave].n : 0) + 1 };
    }
  }

  async function conferir() {
    const ajustes = await adotados();
    if (!ajustes.length) return null;
    const leitura = await lerAjustes();
    if (!leitura) return null; // leitura que falhou viria toda vazia e pareceria "o Windows desfez tudo"
    const { build, itens: lidos } = leitura;
    let e = estado();
    const mudou = ajustes.some((a) => lidos.get(a.id)?.available && !igual(lidos.get(a.id).values, a.depois) && !e.soltos[chaveDe(a)]);
    const inicio = Math.min(...ajustes.map((a) => e.vistos[chaveDe(a)]?.at ?? a.at));
    const eventos = mudou ? await lerEventos(Math.max(inicio, now() - 90 * DIA)) : [];
    if (!eventos) return null;
    const esperando = new Set(pedindo()?.itens.map(chaveDe));
    const alvos = ajustes.filter((a) => !esperando.has(chaveDe(a)));
    const visto = decidir({ ajustes: alvos, lidos, ...e, eventos, build, agora: now(), deFabrica });
    for (const a of visto.certos) e.vistos[chaveDe(a)] = { at: now(), build };
    for (const a of visto.daPessoa) e.soltos[chaveDe(a)] = now();
    salvar(e, ajustes);

    const presos = visto.sozinhos.length + visto.duvidas.length ? await retidos(build) : new Set();
    const teimoso = (a) => e.vezes[chaveDe(a)]?.build === build && e.vezes[chaveDe(a)].n >= MAX_POR_VERSAO;
    const livres = visto.sozinhos.filter((a) => !presos.has(a.id));
    const certos = livres.filter((a) => !teimoso(a));
    const sozinho = certos.length > 0 && await podeSozinho(certos);
    // A pessoa pode ter desfeito um deles enquanto o Windows era lido.
    const ainda = new Set((sozinho ? await adotados() : []).map(chaveDe));
    const alvo = certos.filter((a) => ainda.has(chaveDe(a)));
    const voltaram = alvo.length ? await repor(alvo, { sozinho: true }) : [];
    const repostos = alvo.filter((a) => voltaram.includes(a.id));
    const perguntar = [...livres.filter((a) => !repostos.includes(a) && (!sozinho || !certos.includes(a) || ainda.has(chaveDe(a)))), ...visto.duvidas.filter((a) => !presos.has(a.id))];
    if (!repostos.length && !perguntar.length) return null;

    e = estado();
    anotarRepostos(e, repostos, build);
    const kbs = [...new Set(eventos.filter((x) => x.tipo === 'instalou').map((x) => x.kb).filter(Boolean))].slice(-3);
    const aviso = perguntar.length ? { id: randomUUID(), at: now(), build, kbs, itens: perguntar, visto: false } : null;
    if (aviso) e.avisos.push(aviso);
    salvar(e, ajustes);
    return { repostos, aviso, build, kbs };
  }

  async function resolver(id, acao) {
    const aviso = estado().avisos.find((a) => a.id === id && !a.visto);
    if (!aviso) return { aviso: null, repostos: [] };
    const voltaram = acao === 'repor' ? await repor(aviso.itens, { sozinho: false }) : [];
    const repostos = aviso.itens.filter((a) => voltaram.includes(a.id));
    const faltam = acao === 'repor' ? aviso.itens.filter((a) => !repostos.includes(a)) : [];
    const e = estado();
    anotarRepostos(e, repostos, aviso.build);
    if (acao === 'deixar') for (const a of aviso.itens) e.soltos[chaveDe(a)] = now();
    const depois = { ...aviso, itens: faltam.length ? faltam : aviso.itens, visto: !faltam.length };
    e.avisos = e.avisos.map((a) => (a.id === id ? depois : a));
    gravar(e);
    return { aviso: faltam.length ? depois : null, repostos };
  }

  return { conferir, pedindo, resolver };
}

module.exports = { ANTIVIRUS, DA_LOJA, CERTEZA_MS, MAX_POR_VERSAO, SCRIPT, chaveDe, createDriftGuardian, decidir, evento, interpretar };
