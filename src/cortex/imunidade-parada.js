/*
 * Imunidade · a tela azul (dividido de imunidade.js na 0.11.21). Puro: sem DOM, sem disco, sem relógio.
 *
 * autopsia(dumps, eventos): tela azul sem WinDbg, juntando três fontes. O despejo diz o código da parada, a hora dela e
 * o driver que estava na pilha; o registro do Windows, os erros de hardware (WHEA) em volta; e a memória do Cortex, como
 * o PC estava nos minutos antes: calor, memória e as travadas que a Caixa-Preta guardou.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./imunidade-pecas.js'));
  else root.NexoImunidadeParada = factory(root.NexoImunidadePecas);
}(typeof self !== 'undefined' ? self : this, (Pecas) => {
  const { t, tp, fmtList, fmtPercent } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const finite = (v) => typeof v === 'number' && Number.isFinite(v);
  const O = 'imunidade.orgao';
  const { pior } = Pecas;

  const MIN = 60000;
  const DIA = 86400000;
  const QUENTE = { cpuTemp: 90, temp: 90 };
  const MEMORIA_CHEIA = 95;
  const PARADAS = {
    0x0a: ['IRQL_NOT_LESS_OR_EQUAL', 'driver'], 0x1a: ['MEMORY_MANAGEMENT', 'memoria'], 0x1e: ['KMODE_EXCEPTION_NOT_HANDLED', 'driver'],
    0x3b: ['SYSTEM_SERVICE_EXCEPTION', 'driver'], 0x50: ['PAGE_FAULT_IN_NONPAGED_AREA', 'memoria'], 0x7e: ['SYSTEM_THREAD_EXCEPTION_NOT_HANDLED', 'driver'],
    0x7f: ['UNEXPECTED_KERNEL_MODE_TRAP', 'hardware'], 0x9f: ['DRIVER_POWER_STATE_FAILURE', 'driver'],
    0xc2: ['BAD_POOL_CALLER', 'driver'], 0xd1: ['DRIVER_IRQL_NOT_LESS_OR_EQUAL', 'driver'], 0xef: ['CRITICAL_PROCESS_DIED', 'sistema'],
    0xf4: ['CRITICAL_OBJECT_TERMINATION', 'disco'], 0x7a: ['KERNEL_DATA_INPAGE_ERROR', 'disco'], 0x77: ['KERNEL_STACK_INPAGE_ERROR', 'disco'],
    0x101: ['CLOCK_WATCHDOG_TIMEOUT', 'processador'], 0x109: ['CRITICAL_STRUCTURE_CORRUPTION', 'memoria'], 0x116: ['VIDEO_TDR_FAILURE', 'video'],
    0x117: ['VIDEO_TDR_TIMEOUT_DETECTED', 'video'], 0x119: ['VIDEO_SCHEDULER_INTERNAL_ERROR', 'video'], 0x124: ['WHEA_UNCORRECTABLE_ERROR', 'hardware'],
    0x12b: ['FAULTY_HARDWARE_CORRUPTED_PAGE', 'memoria'], 0x133: ['DPC_WATCHDOG_VIOLATION', 'driver'], 0x139: ['KERNEL_SECURITY_CHECK_FAILURE', 'driver'],
    0x13a: ['KERNEL_MODE_HEAP_CORRUPTION', 'driver'], 0x154: ['UNEXPECTED_STORE_EXCEPTION', 'disco'], 0x1d8: ['ATTEMPTED_SWITCH_FROM_DPC', 'driver'],
    0x9c: ['MACHINE_CHECK_EXCEPTION', 'hardware'], 0x19: ['BAD_POOL_HEADER', 'driver'], 0x18b: ['SECURE_KERNEL_ERROR', 'sistema']
  };
  /** O driver em palavras de gente (o nome do arquivo continua aparecendo). */
  const DONOS = [
    [/^nvlddmkm|^nvhda/i, 'videoNvidia', 'video'], [/^amdkmdag|^atikmdag|^atikmpag|^amdkmpfd/i, 'videoAmd', 'video'],
    [/^igdkmd|^igfx/i, 'videoIntel', 'video'], [/^dxgkrnl|^dxgmms/i, 'directx', 'video'],
    [/^usbxhci|^usbhub|^ucx01000|^usbport/i, 'usb', 'usb'], [/^stornvme|^storport|^iastor|^storahci|^disk\.sys|^classpnp/i, 'disco', 'disco'],
    [/^ntfs|^fltmgr|^wof/i, 'arquivos', 'disco'], [/^rt[0-9a-z]*\.sys|^e1[dr]|^netwtw|^netwbw|^athw|^rtwlan|^ndis|^tcpip|^netio/i, 'rede', 'rede'],
    [/^hal\.dll/i, 'hal', 'hardware'], [/^wdf01000|^wdfilter|^mpfilter/i, 'framework', 'driver'],
    [/^winring0|^rtcore64|^gdrv|^asrdrv|^asio|^dbutil/i, 'acessoDireto', 'driver'],
    [/^ks\.sys|^portcls|^hdaudbus|^rtkvhd|^nvvad|^nahimic/i, 'audio', 'audio']
  ];
  function donoDe(nome) {
    const n = String(nome || '').toLowerCase();
    const hit = DONOS.find(([re]) => re.test(n));
    return hit ? { texto: t(`${O}.dono.${hit[1]}`), area: hit[2] } : null;
  }
  const IGNORAR_PILHA = /^(ntoskrnl\.exe|ntkrnlmp\.exe|ntkrnlpa\.exe|ntkrpamp\.exe|hal\.dll|ci\.dll|clipsp\.sys|pshed\.dll|kdcom\.dll|cng\.sys|ksecdd\.sys|werkernel\.sys)$/i;
  /**
   * A hora da parada. O Windows só grava o arquivo quando volta a ligar, então a data dele (`at`) pode ser de horas
   * depois; `quando` vem de dentro do despejo. Relógio do PC errado na hora: vale a data do arquivo.
   */
  function horaDaParada({ at, quando }) {
    return finite(quando) && quando <= at + DIA && quando >= at - 60 * DIA ? quando : at;
  }
  const semExtensao = (nome) => String(nome || '').toLowerCase().replace(/\.sys$/, '');
  /** antes: como o PC estava nos 15 minutos antes (antesDaParada, src/cortex/ciclos/observacao.cjs), ou null. */
  function minutosAntes(antes, suspeito) {
    if (!antes) return { frases: [], mesmoDriver: false };
    const frases = [];
    if (antes.cpuTemp >= QUENTE.cpuTemp) frases.push(t(`${O}.parada.antes.cpu`, { temp: Math.round(antes.cpuTemp) }));
    else if (antes.temp >= QUENTE.temp) frases.push(t(`${O}.parada.antes.peca`, { temp: Math.round(antes.temp) }));
    if (antes.mem >= MEMORIA_CHEIA) frases.push(t(`${O}.parada.antes.memoria`, { quanto: fmtPercent(antes.mem / 100) }));
    if (antes.travadas > 0) frases.push(tp(`${O}.parada.antes.travadas`, antes.travadas));
    const mesmoDriver = Boolean(antes.driver) && semExtensao(antes.driver) === semExtensao(suspeito);
    if (antes.driver) frases.push(t(mesmoDriver ? `${O}.parada.antes.mesmoDriver` : `${O}.parada.antes.driver`, { arquivo: antes.driver }));
    if (!frases.length && finite(antes.cpuTemp) && finite(antes.mem)) frases.push(t(`${O}.parada.antes.normal`));
    return { frases, mesmoDriver };
  }
  /**
   * dumps: [{ arquivo, at, quando?, bugcheck, params, modulos? [{ nome, hits }], antes? }] (electron/imunidade.cjs, o
   * leitor de despejo). eventos: { whea: [{ at, id }], tdr: [{ at, driver }] }. Devolve os casos (mais novo primeiro),
   * com a hora da parada em `at` e a do arquivo em `gravadoEm`, e o padrão.
   */
  function autopsia(dumps, eventos = {}) {
    const whea = (eventos.whea || []).filter((e) => e && finite(e.at));
    const tdr = (eventos.tdr || []).filter((e) => e && finite(e.at));
    const casos = (Array.isArray(dumps) ? dumps : []).filter((d) => d && finite(d.at)).map((d) => ({ ...d, at: horaDaParada(d), gravadoEm: d.at })).sort((a, b) => b.at - a.at).slice(0, 20).map((d) => {
      const code = finite(d.bugcheck) ? d.bugcheck : null;
      const [nome, area] = code !== null && PARADAS[code] ? PARADAS[code] : [code !== null ? `0x${code.toString(16).toUpperCase()}` : null, 'desconhecido'];
      // O erro fatal só entra no registro quando o PC volta a ligar: a janela vai até a hora em que o arquivo foi gravado.
      const perto = (lista) => lista.filter((e) => e.at >= d.at - 10 * MIN && e.at <= Math.max(d.at, d.gravadoEm) + MIN);
      const wheaPerto = perto(whea);
      const tdrPerto = perto(tdr);
      const suspeitos = (d.modulos || []).filter((m) => m && m.nome && !IGNORAR_PILHA.test(m.nome)).sort((a, b) => (b.hits || 0) - (a.hits || 0)).slice(0, 3);
      let suspeito = suspeitos[0] ? suspeitos[0].nome : null;
      if (!suspeito && tdrPerto.length) suspeito = tdrPerto[0].driver || null;
      const dono = suspeito ? donoDe(suspeito) : null;
      const hardware = wheaPerto.length > 0 || area === 'hardware';
      let leitura;
      if (hardware) leitura = t(wheaPerto.length ? `${O}.parada.hardwareAntes` : `${O}.parada.hardware`);
      else if (dono) leitura = t(`${O}.parada.pilhaComDono`, { arquivo: suspeito, dono: dono.texto });
      else if (suspeito) leitura = t(`${O}.parada.pilha`, { arquivo: suspeito });
      else leitura = t(area === 'memoria' ? `${O}.parada.memoria` : area === 'video' ? `${O}.parada.video` : `${O}.parada.semPista`);
      const { frases, mesmoDriver } = minutosAntes(d.antes, suspeito);
      return { arquivo: d.arquivo || null, at: d.at, gravadoEm: d.gravadoEm, antes: frases, mesmoDriver, codigo: code, nome: nome || t(`${O}.parada.semCodigo`), area: hardware ? 'hardware' : dono ? dono.area : area, suspeito, dono: dono ? dono.texto : null, outros: suspeitos.slice(1).map((m) => m.nome), whea: wheaPerto.length, tdr: tdrPerto.length, leitura };
    });
    const contagem = {};
    for (const c of casos) { const k = c.suspeito || c.nome; contagem[k] = (contagem[k] || 0) + 1; }
    const [padrao, vezes] = Object.entries(contagem).sort((a, b) => b[1] - a[1])[0] || [null, 0];
    const itens = [];
    if (vezes >= 2) {
      const dono = donoDe(padrao);
      itens.push({ nivel: 'atencao', texto: dono ? t(`${O}.parada.padraoComDono`, { vezes, total: casos.length, lugar: padrao, dono: dono.texto }) : t(`${O}.parada.padrao`, { vezes, total: casos.length, lugar: padrao }) });
    }
    if (casos.some((c) => c.area === 'hardware')) itens.push({ nivel: 'critico', texto: t(`${O}.parada.comHardware`) });
    const wheaSoltos = whea.length;
    if (wheaSoltos >= 3 && !casos.length) itens.push({ nivel: 'atencao', texto: t(`${O}.parada.wheaSoltos`, { total: wheaSoltos }) });
    return { casos, padrao: vezes >= 2 ? padrao : null, estado: casos.length ? (pior(itens) === 'ok' ? 'atencao' : pior(itens)) : pior(itens), itens };
  }

  return { PARADAS, autopsia, donoDe, horaDaParada };
}));
