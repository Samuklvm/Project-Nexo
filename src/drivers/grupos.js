/*
 * Grupos e ordem dos cartões: parte de src/drivers.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['drivers/grupos'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { t } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const {
    GROUPS, INTEL_CARD, audioCards, bluetoothCards, boardCards, diskCards, downloadOf, gameReadyFor, hasApp,
    missingCards, monthText, netCards, nvidiaLine, oemCards, oemInfo, otherCards, peripheralCards, runtimeCards,
    SO_REINICIAR, anteriores, fichas, resolver, silentFor, supportPage, videoCards
  } = ctx;
  /* ---------------- Projeto 4: ordem guiada e a bolinha da barra lateral ---------------- */
  const PRIORITY = { alerta: 3, held: 3, update: 0, missing: 1, problem: 1, generic: 2, old: 2, oem: 3, check: 4, checking: 4, ended: 5, ok: 6, windows: 6, optional: 7 };
  const rankOf = (item) => (item.plain ? 99 : item.coveredBy ? 7 : PRIORITY[item.state] ?? 8);
  function sortItems(list) {
    return list.map((item, i) => ({ item, i })).sort((a, b) => rankOf(a.item) - rankOf(b.item) || a.i - b.i).map((x) => x.item);
  }

  /** O que já foi trocado e só vale depois de reiniciar: o cartão diz isso e não oferece instalar de novo. Devolve os ids. */
  function esperar(items, data) {
    const ids = new Set(Array.isArray(data.esperando) ? data.esperando : []);
    const soReiniciar = new Set((data.runtimes?.missing || []).filter((peca) => peca.code === SO_REINICIAR).map((peca) => peca.name));
    for (const lista of Object.values(items)) for (const item of lista) {
      if (item.id.startsWith('pnp-') && soReiniciar.has(item.sourceName)) ids.add(item.id);
      if (ids.has(item.id)) Object.assign(item, { reiniciar: true, download: null, note: t('system.drivers.valeDepoisReiniciar') });
    }
    return [...ids];
  }

  function build(data = {}, now = Date.now(), options = {}) {
    if (data.linux) return ctx.doLinux(data.linux, now);
    const devices = Array.isArray(data.devices) ? data.devices : [];
    const runtimes = data.runtimes || null;
    const latest = data.latest || {};
    const support = supportPage(runtimes?.board || {});
    const items = {
      video: videoCards(devices, runtimes, latest, now, support), rede: netCards(devices, now, support), audio: audioCards(devices, now, support),
      placa: boardCards(devices, runtimes, latest, support), disco: diskCards(devices, now, support), bluetooth: bluetoothCards(devices, now, support),
      semdriver: missingCards(runtimes, support), jogos: runtimeCards(runtimes, latest, devices)
    };
    // "Todos os outros": o que sobrou das classes principais com driver de fabricante (placa de captura, adaptador de
    // VPN, tela virtual...) mais os dispositivos das outras classes.
    const used = new Set(Object.values(items).flat().flatMap((item) => [item.sourceName, ...(item.extra || [])]).filter(Boolean));
    const leftovers = devices.filter((item) => !/^microsoft/i.test(item.provider || '') && !used.has(item.name) && !/high definition audio|display audio|hdmi audio/i.test(item.name));
    items.outros = [...peripheralCards([...devices, ...(Array.isArray(data.others) ? data.others : []), ...(Array.isArray(data.genericDevices) ? data.genericDevices : [])], runtimes), ...otherCards([...leftovers, ...(Array.isArray(data.others) ? data.others : [])], data.generic, now, support)];
    // Vídeo NVIDIA: para quais jogos este driver é Game Ready (e quais deles estão na sua biblioteca).
    for (const item of items.video || []) {
      const line = item.maker === 'NVIDIA' ? nvidiaLine(item.name) : null;
      const top = line ? (runtimes?.board?.mobile === true ? latest?.nvidiaNotebook?.[line] : latest?.nvidia?.[line]) : null;
      item.gameReady = gameReadyFor(top?.gameReady, options.games);
    }
    for (const list of Object.values(items)) for (const item of list) {
      item.download = downloadOf(item, latest, runtimes);
      const found = item.id.startsWith('pnp-') && item.download ? latest?.catalog?.items?.[item.id.slice(4)] : null;
      if (found) item.note = t('system.drivers.acheiCatalogoMicrosoft', { title: found.title, version: [found.version, monthText(found.date)].filter(Boolean).join(', ') });
    }
    // Assistente da Intel já instalado: o Nexo não oferece de novo, só diz onde atualizar.
    if (hasApp(runtimes, /Driver & Support Assistant/i)) {
      for (const list of Object.values(items)) for (const item of list) {
        if (item.maker === 'Intel' && INTEL_CARD.test(item.id) && item.state !== 'ok' && item.state !== 'update') item.note = [item.note, t('system.drivers.assistenteIntelJaEstaInstalado')].filter(Boolean).join(' ');
      }
    }
    // Pacotes do fabricante do PC: primeiro no grupo da peça; a peça coberta deixa o botão do site para o pacote.
    const oem = oemCards(latest.oem, [...devices, ...(Array.isArray(data.genericDevices) ? data.genericDevices : [])], Array.isArray(runtimes?.missing) ? runtimes.missing : []);
    for (const list of Object.values(items)) for (const item of list) {
      const by = item.sourceName && oem.covered.get(item.sourceName);
      if (by && !item.id.startsWith('video-')) { item.coveredBy = by; item.action = null; item.download = null; }
    }
    resolver({ items, latest, notebook: runtimes?.board?.mobile === true, devices: [...devices, ...(Array.isArray(data.others) ? data.others : []), ...(Array.isArray(data.genericDevices) ? data.genericDevices : [])], missing: runtimes?.missing });
    for (const [group, list] of Object.entries(oem.cards)) items[group] = [...list, ...(items[group] || [])];
    for (const list of Object.values(items)) for (const item of list) if (item.download) item.download = { ...item.download, silent: silentFor(item.download) };
    anteriores(items, { devices: [...devices, ...(Array.isArray(data.others) ? data.others : [])], guardados: data.anteriores, segurados: data.segurados, problemas: data.problemas });
    fichas(items, { devices: [...devices, ...(Array.isArray(data.others) ? data.others : []), ...(Array.isArray(data.genericDevices) ? data.genericDevices : [])], oem: latest.oem?.oem });
    const esperando = esperar(items, data);
    // Ordem guiada: em cada grupo, o que precisa de ação primeiro (a ordem de antes vale no empate).
    const groups = GROUPS.map((group) => ({ ...group, items: sortItems(items[group.id] || []) })).filter((group) => group.items.length);
    const all = groups.flatMap((group) => group.items);
    // Cada peça conta uma vez: a que o pacote do fabricante cobre aparece pelo cartão do pacote.
    const count = (...states) => all.filter((item) => !item.coveredBy && !item.reiniciar && states.includes(item.state)).length;
    const summary = { total: all.length, update: count('update'), missing: count('missing', 'problem'), old: count('old'), generic: count('generic'), ok: count('ok', 'windows', 'held', 'alerta'), check: count('check', 'checking', 'ended'), oem: count('oem') };
    return { groups, summary, support, esperando, oem: oemInfo(latest.oem, runtimes), anteriores: Array.isArray(data.anteriores) ? data.anteriores : [], catalogPending: latest?.catalog?.pending === true, windowsUpdate: latest?.windowsUpdate || null, fabricantesPending: latest?.fabricantes?.pending === true, online: Boolean(latest?.nvidia || latest?.dotnet || (latest?.oem && !latest.oem.error && !latest.oem.pending && !latest.oem.noList && Array.isArray(latest.oem.packages) && latest.oem.packages.length)), at: data.at || now };
  }
  /** Precisa de atenção = o Nexo SABE que há algo a fazer (e a peça não está coberta por um pacote). */
  const needsAttention = (item) => Boolean(item) && !item.coveredBy && !item.reiniciar && ['update', 'missing', 'problem', 'generic', 'old'].includes(item.state);
  /** A bolinha no "Drivers" da barra lateral: atualização ou peça faltando que o Nexo conhece. */
  // No Linux quase sempre há um pacote novo: ali a bolinha fica só para peça sem driver, módulo que falta e firmware novo.
  const navDot = (model) => (model?.linux ? model.groups.some((g) => ['semdriver', 'modulos', 'firmware'].includes(g.id) && g.items.some(needsAttention)) : Boolean(model?.summary && (model.summary.update > 0 || model.summary.missing > 0)));
  /* ---------------- Projeto 5: a constelação dos drivers ---------------- */
  // Cor = o que o app SABE: atualização, falta, atenção, em dia; o que ele não sabe fica apagado.
  const TONE = { alerta: 'ok', held: 'ok', update: 'update', missing: 'missing', problem: 'missing', generic: 'warn', old: 'warn', ok: 'ok', windows: 'ok', oem: 'unknown', check: 'unknown', checking: 'unknown', ended: 'unknown' };
  const SKY_LABEL = { get video() { return t('system.drivers.video'); }, get rede() { return t('system.drivers.rede'); }, get audio() { return t('system.drivers.audio'); }, get placa() { return t('system.drivers.placa'); }, get disco() { return t('system.drivers.discos'); }, bluetooth: 'Bluetooth', get semdriver() { return t('system.drivers.semDriver'); }, get jogos() { return t('system.drivers.jogos'); }, get outros() { return t('system.drivers.outros'); } };
  const SIZE = { update: 4.2, missing: 3.8, warn: 3.2, ok: 2.7, unknown: 2 };
  const hashOf = (text) => { let h = 2166136261; for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619); return h >>> 0; };
  const unit = (seed) => { let t = (seed + 0x6d2b79f5) >>> 0; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const r1 = (n) => Math.round(n * 10) / 10;
  /**
   * Cada grupo vira uma constelação (da esquerda para a direita, na ordem da página) e cada driver uma estrela.
   * O desenho depende só dos ids, então é sempre o mesmo para o mesmo PC.
   */
  function constellation(model, { width = 1000, height = 160 } = {}) {
    const groups = (model?.groups || []).map((g) => ({ ...g, items: g.items.filter((i) => !i.plain && i.state !== 'optional') })).filter((g) => g.items.length);
    if (!groups.length) return { groups: [], stars: [], lines: [] };
    const byId = new Map((model?.groups || []).flatMap((g) => g.items).map((i) => [i.id, i]));
    const top = 8;
    const bottom = height - 28;
    const cy = (top + bottom) / 2;
    // Grupo com mais drivers ganha mais céu (a raiz quadrada evita que "outros" engula o resto).
    const weights = groups.map((g) => 1 + Math.sqrt(g.items.length));
    const total = weights.reduce((a, b) => a + b, 0);
    const out = { groups: [], stars: [], lines: [] };
    let left = 8;
    groups.forEach((group, gi) => {
      const slot = ((width - 16) * weights[gi]) / total;
      const cx = left + slot / 2;
      left += slot;
      const reach = Math.min(slot * 0.44, (bottom - top) * 0.5);
      const n = group.items.length;
      const stars = group.items.map((item, j) => {
        const seed = hashOf(item.id);
        const angle = j * 2.39996 + unit(seed) * 0.9;
        const dist = reach * Math.sqrt((j + 0.6) / n) * (0.75 + unit(seed + 1) * 0.25);
        const x = Math.min(Math.max(cx + Math.cos(angle) * dist, cx - slot / 2 + 6, 8), cx + slot / 2 - 6, width - 8);
        const y = Math.min(Math.max(cy + Math.sin(angle) * dist * 0.9, top), bottom);
        // Grupo cheio: estrelas menores (até 55%) para não virar um borrão.
        const shrink = Math.max(0.55, Math.min(1, 6 / Math.sqrt(Math.max(1, group.items.length) * 3)));
        // Peça coberta pelo pacote do fabricante: a cor do pacote (é ele que diz se há o que fazer).
        const pkg = item.coveredBy ? byId.get(item.coveredBy) : null;
        const tone = TONE[pkg ? pkg.state : item.state] || 'unknown';
        return { id: item.id, name: item.name, state: item.state, group: group.id, tone, ...(pkg ? { covered: true } : {}), x: r1(x), y: r1(y), r: r1(Math.min(5, (SIZE[tone] + unit(seed + 2) * 0.6) * shrink)) };
      });
      const path = [...stars].sort((a, b) => a.x - b.x);
      for (let k = 1; k < path.length; k += 1) out.lines.push({ group: group.id, x1: path[k - 1].x, y1: path[k - 1].y, x2: path[k].x, y2: path[k].y });
      out.stars.push(...stars);
      out.groups.push({ id: group.id, title: SKY_LABEL[group.id] || group.title, x: r1(cx), y: height - 8 });
    });
    return out;
  }
  /*
   * "Atualizar tudo", o passo a passo (a tela só injeta as ações): baixa tudo (o motor faz 4 por vez), espera cada um
   * ficar pronto sem limite de tempo e instala um por vez, na ordem. O ponto de restauração é pedido até ser criado
   * (instalação que falhou antes de criar não conta). Recusa do administrador ou ponto que falhou param tudo; parar
   * cancela os downloads que sobraram.
   */
  const LIVE_PHASES = new Set(['site', 'queued', 'waiting', 'downloading', 'verifying']);
  // Também espera a instalação que já estava rodando (o "Baixar e instalar" de um cartão antes do "Atualizar tudo").
  const WAIT_PHASES = new Set([...LIVE_PHASES, 'install-queued', 'installing']);
  async function runBulk({ ids, phaseOf, start, cancel, install, sleep, restoreOn = false, stopped = () => false, onStep = () => {} }) {
    const out = { done: [], failed: [], stopped: false, declined: false };
    for (const id of ids) {
      const ph = phaseOf(id);
      if (!ph || ph === 'error' || ph === 'canceled') { try { await start(id); } catch { out.failed.push(id); } }
    }
    let needPoint = restoreOn;
    const cancelRest = async (from) => { for (const id of ids.slice(from)) if (LIVE_PHASES.has(phaseOf(id))) await cancel(id).catch(() => {}); };
    for (let i = 0; i < ids.length; i += 1) {
      const id = ids[i];
      if (stopped()) { out.stopped = true; await cancelRest(i); break; }
      if (out.failed.includes(id)) continue;
      onStep({ index: i, id, phase: 'download' });
      while (WAIT_PHASES.has(phaseOf(id)) && !stopped()) await sleep(500);
      const ph = phaseOf(id);
      if (ph === 'installed') { out.done.push(id); continue; }
      if (ph !== 'ready') { if (stopped()) { out.stopped = true; await cancelRest(i); break; } out.failed.push(id); continue; }
      onStep({ index: i, id, phase: 'install' });
      let result = null;
      try { result = await install(id, { restorePoint: needPoint }); } catch (error) { result = { ok: false, note: error?.message }; }
      if (result?.restore?.ok) needPoint = false;
      if (result?.ok) out.done.push(id); else if (!result?.canceled) out.failed.push(id);
      out.last = result;
      if (result?.canceled) { out.stopped = true; await cancelRest(i + 1); break; }
      if (result?.declined) { out.declined = true; await cancelRest(i + 1); break; }
      if (result?.restore && result.restore.ok === false) { out.stopped = true; await cancelRest(i + 1); break; }
    }
    return out;
  }
  /** Os nomes para o "Atualizar tudo?" (o assistente da Intel dito com todas as letras), no máximo `max` e "e mais N". */
  function bulkNames(model, ids, max = 8) {
    const items = new Map((model?.groups || []).flatMap((g) => g.items).map((i) => [i.id, i]));
    const names = ids.map((id) => { const item = items.get(id); if (!item) return 'driver'; return item.download?.fileName === 'Intel-Driver-and-Support-Assistant-Installer.exe' ? t('system.drivers.assistenteIntelProgramaIntelAtualiza') : item.name; });
    return names.length > max ? [...names.slice(0, max), t('system.drivers.mais', { n: names.length - max })] : names;
  }
  Object.assign(ctx, {
    build, bulkNames, constellation, navDot, needsAttention, runBulk, sortItems
  });
});
