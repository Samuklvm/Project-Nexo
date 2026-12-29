/*
 * O ajuste que espera o próximo reinício (0.11.19, item 60). O Nexo não reinicia o PC sozinho: um ajuste que só vale
 * depois de reiniciar fica anotado aqui e passa a valer quando a pessoa reiniciar por conta dela.
 *
 * Se o PC cair com o ajuste já valendo (Kernel-Power, evento 41), o valor de antes volta. O evento 41 é gravado na vez
 * seguinte que o PC liga, então só conta a queda anotada a partir do SEGUNDO início depois do ajuste: a que aparece no
 * primeiro aconteceu antes de ele valer. A ordem vem do número do registro, que não muda se o relógio do PC for acertado.
 *
 * Queda de luz também gera o evento 41. O Nexo devolve mesmo assim (voltar ao valor de antes é o lado seguro) e diz isso.
 *
 *   decidir(itens, eventos, agora)  → { culpados: [{ item, queda }], estaveis: [chave], esperando: [chave] }
 *   createDeferredReboot({ ler, gravar, lerEventos, vigentes, devolver, podeSozinho, now })
 *     anotar(itens)      guarda ajustes que esperam o reinício (o mesmo ajuste de novo troca o anterior)
 *     esquecer(teste)    a pessoa desfez ou mudou por outro caminho
 *     conferir()         → o aviso de uma queda nova, ou null (o que ainda espera resposta fica em pedindo())
 *     resolver(id, ação) 'devolver' | 'manter' | 'visto'
 *     avisar(aviso)      outra parte já devolveu estes itens: eles saem da espera e o cartão conta
 */
'use strict';

const { randomUUID } = require('node:crypto');

const DIA = 86400000;
const OBSERVAR_MS = 7 * DIA;    // uma semana valendo sem cair: o ajuste fica
const DESISTIR_MS = 90 * DIA;   // três meses sem achar um início no registro do Windows: não há o que conferir
const INICIO_RAPIDO_MS = 5 * 60000;
const MAX_ITENS = 200;
const MAX_AVISOS = 6;

const SCRIPT = (desde) => String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$desde = [DateTimeOffset]::FromUnixTimeMilliseconds(${Math.trunc(desde)}).LocalDateTime
$o = @()
foreach ($f in @(@('Microsoft-Windows-Kernel-General', 12), @('Microsoft-Windows-Kernel-Boot', 27), @('Microsoft-Windows-Kernel-Power', 41))) {
  try {
    foreach ($e in @(Get-WinEvent -FilterHashtable @{ LogName = 'System'; ProviderName = $f[0]; Id = $f[1]; StartTime = $desde } -MaxEvents 200 -ErrorAction Stop)) {
      $d = @{}
      if ($f[1] -ne 12) { foreach ($n in @(([xml]$e.ToXml()).Event.EventData.Data)) { $d[[string]$n.Name] = [string]$n.'#text' } }
      $o += @{ id = [int]$f[1]; n = [long]$e.RecordId; at = ([DateTimeOffset]$e.TimeCreated).ToUnixTimeMilliseconds(); tipo = $d['BootType']; codigo = $d['BugcheckCode']; botao = $d['PowerButtonTimestamp']; segurou = $d['LongPowerButtonPressDetected'] }
    }
  } catch {}
}
[Console]::Out.Write((ConvertTo-Json -InputObject @($o) -Compress -Depth 3))`;

/** A leitura do Windows → [{ tipo: 'inicio' | 'queda', at, como? }], na ordem em que aconteceu. */
function interpretar(bruto) {
  const lidos = (Array.isArray(bruto) ? bruto : bruto ? [bruto] : [])
    .filter((e) => e && Number.isFinite(e.n) && Number.isFinite(e.at)).sort((a, b) => a.n - b.n);
  const saida = [];
  for (const e of lidos) {
    if (e.id === 12) saida.push({ tipo: 'inicio', at: e.at });
    else if (e.id === 41) saida.push({ tipo: 'queda', at: e.at, como: comoCaiu(e) });
    else if (e.id === 27 && Number(e.tipo) > 0) {
      // Início rápido ou volta da hibernação: o núcleo do Windows é o mesmo de antes, e o ajuste ainda não vale.
      const ultimo = saida.at(-1);
      if (ultimo?.tipo === 'inicio' && e.at - ultimo.at < INICIO_RAPIDO_MS) saida.pop();
    }
  }
  return saida;
}
function comoCaiu({ codigo, botao, segurou }) {
  if (Number(codigo) > 0) return 'tela-azul';
  return Number(botao) > 0 || segurou === 'true' ? 'botao' : 'sem-aviso';
}

function decidir(itens, eventos, agora) {
  const saida = { culpados: [], estaveis: [], esperando: [] };
  for (const item of itens) {
    const primeiro = eventos.findIndex((e) => e.tipo === 'inicio' && e.at > item.at);
    if (primeiro < 0) { (agora - item.at > DESISTIR_MS ? saida.estaveis : saida.esperando).push(item.chave); continue; }
    const valendo = eventos[primeiro].at;
    const segundo = eventos.findIndex((e, i) => i > primeiro && e.tipo === 'inicio');
    const queda = segundo < 0 ? null : eventos.find((e, i) => i > segundo && e.tipo === 'queda' && e.at - valendo <= OBSERVAR_MS);
    if (queda) saida.culpados.push({ item, queda });
    else if (agora - valendo > OBSERVAR_MS) saida.estaveis.push(item.chave);
    else saida.esperando.push(item.chave);
  }
  return saida;
}

const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * ler() → { itens, avisos } guardados; gravar(estado); lerEventos(desde) → eventos (null: não deu para ler);
 * vigentes(itens) → os que ainda estão com o valor que o Nexo pôs (o que a pessoa trocou depois é dela);
 * devolver(itens, { sozinho }) → as chaves que voltaram; podeSozinho(itens) → dá para devolver sem abrir janela?
 */
function createDeferredReboot({ ler, gravar, lerEventos, vigentes, devolver, podeSozinho, now = Date.now }) {
  const estado = () => {
    const e = ler();
    return { itens: Array.isArray(e?.itens) ? e.itens : [], avisos: Array.isArray(e?.avisos) ? e.avisos : [] };
  };
  const tirar = (itens, chaves) => itens.filter((item) => !chaves.includes(item.chave));

  function anotar(novos) {
    const { itens, avisos } = estado();
    for (const novo of novos) {
      const i = itens.findIndex((item) => item.chave === novo.chave);
      const [velho] = i < 0 ? [] : itens.splice(i, 1);
      if (velho && igual(velho.antes, novo.depois)) continue; // voltou ao que era: não há o que esperar
      itens.push({ ...novo, at: now() });
    }
    gravar({ itens: itens.slice(-MAX_ITENS), avisos });
  }
  function esquecer(teste) {
    const { itens, avisos } = estado();
    const ficam = itens.filter((item) => !teste(item));
    if (ficam.length !== itens.length) gravar({ itens: ficam, avisos });
  }

  const pedindo = () => estado().avisos.filter((aviso) => !aviso.visto).at(-1) || null;

  async function conferir() {
    const { itens } = estado();
    if (!itens.length) return null;
    const eventos = await lerEventos(Math.min(...itens.map((item) => item.at)));
    if (!eventos) return null;
    const { culpados, estaveis } = decidir(itens, eventos, now());
    if (estaveis.length) { const e = estado(); gravar({ ...e, itens: tirar(e.itens, estaveis) }); }
    if (!culpados.length) return null;

    const queda = culpados.at(-1).queda;
    const achados = culpados.map(({ item }) => item);
    const suspeitos = await vigentes(achados);
    const sozinho = await podeSozinho(suspeitos);
    const aviso = { id: randomUUID(), at: queda.at, como: queda.como, itens: suspeitos, devolvidos: [], estado: 'pedir', visto: false };
    // O aviso entra antes de mexer: se o Nexo fechar no meio, a pergunta continua lá.
    const e = estado();
    gravar({ itens: tirar(e.itens, achados.map((item) => item.chave)), avisos: [...e.avisos, ...(suspeitos.length ? [aviso] : [])].slice(-MAX_AVISOS) });
    if (!suspeitos.length) return null;
    return sozinho ? tentar(aviso, true) : aviso;
  }

  function avisar({ como, itens }) {
    const aviso = { id: randomUUID(), at: now(), como, itens, devolvidos: itens.map((item) => item.chave), estado: 'devolvido', visto: false };
    const e = estado();
    gravar({ itens: tirar(e.itens, aviso.devolvidos), avisos: [...e.avisos, aviso].slice(-MAX_AVISOS) });
    return aviso;
  }

  function trocar(aviso) {
    const e = estado();
    gravar({ ...e, avisos: e.avisos.map((a) => (a.id === aviso.id ? aviso : a)) });
    return aviso;
  }
  async function tentar(aviso, sozinho) {
    const faltam = tirar(aviso.itens, aviso.devolvidos);
    const voltaram = await devolver(faltam, { sozinho });
    const devolvidos = [...aviso.devolvidos, ...voltaram];
    return trocar({ ...aviso, devolvidos, estado: devolvidos.length === aviso.itens.length ? 'devolvido' : 'pedir' });
  }
  async function resolver(id, acao) {
    const aviso = estado().avisos.find((a) => a.id === id && !a.visto);
    if (!aviso) return null;
    if (acao === 'devolver') return tentar(aviso, false);
    trocar({ ...aviso, estado: acao === 'manter' ? 'mantido' : aviso.estado, visto: true });
    return null;
  }

  return { anotar, avisar, conferir, esperando: () => estado().itens.length, esquecer, pedindo, resolver };
}

module.exports = { DESISTIR_MS, OBSERVAR_MS, SCRIPT, createDeferredReboot, decidir, interpretar };
