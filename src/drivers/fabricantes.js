/*
 * O que a AMD e a Intel publicaram para as peças deste PC: parte de src/drivers.js (0.11.21, item 53).
 * latest.fabricantes vem de electron/drivers/fabricantes.cjs: { pending, intel: { at, erro, drivers }, amd: { linha: { ... } } }.
 *
 *   amdLine(nome)            a linha de driver da placa: rdna, polaris, comum (não dá para saber qual das duas), antiga ou null
 *   amdDoPC(devices, board)  as páginas da AMD que este PC precisa
 *   amdVideo / amdChipset    o estado do cartão, comparando com a página da AMD
 *   comIntel(...)            o pacote da Intel entrando no cartão da peça dela; devolve false quando quem responde é o Windows Update
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['drivers/fabricantes'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { t } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const { compare, monthText } = ctx;

  /* ---------------- AMD ---------------- */
  function amdLine(name) {
    const n = String(name || '').replaceAll(/\((?:tm|r)\)|™|®/gi, '').replaceAll(/\s+/g, ' ');
    if (!/radeon/i.test(n) || /radeon pro|firepro|instinct/i.test(n)) return null;
    if (/\bRX ?[5-9]\d{3}/i.test(n) || /\bRadeon (?:[678]\d0M|8\d{3}S)\b/i.test(n)) return 'rdna';
    if (/\bRX ?[456]\d\d\b|\bvega\b|\bradeon vii\b/i.test(n)) return 'polaris';
    if (/\bR[579]\b|\bHD ?\d{4}/i.test(n)) return 'antiga';
    return /\bradeon graphics\b/i.test(n) ? 'comum' : null;
  }
  const PAGINAS_DA_LINHA = { rdna: ['rdna'], polaris: ['polaris'], comum: ['rdna', 'polaris'] };
  /** Chipset AMD: o fabricante do notebook tem o pacote dele, então só PC de mesa pergunta. */
  const chipsetAmd = (devices) => devices.some((d) => d.cls === 'SYSTEM' && /amd|advanced micro/i.test(d.provider || ''));
  function amdDoPC(devices, board) {
    const linhas = devices.filter((d) => d.cls === 'DISPLAY').flatMap((d) => PAGINAS_DA_LINHA[amdLine(d.name)] || []);
    return [...new Set([...linhas, ...(board?.mobile !== true && chipsetAmd(devices) ? ['chipset'] : [])])];
  }
  /** O que a AMD publicou para a linha. "Radeon Graphics" pode ser das duas: vale a menor, para não prometer versão que não é dela. */
  function publicado(latest, linha) {
    const paginas = (PAGINAS_DA_LINHA[linha] || [linha]).map((p) => latest?.fabricantes?.amd?.[p]).filter(Boolean);
    if (paginas.some((p) => !p.version)) return { pending: paginas.some((p) => p.pending) };
    return [...paginas].sort((a, b) => compare(a.version, b.version))[0] || {};
  }
  const DIA = 86400000;
  /** Driver que veio pelo Windows não diz a versão do Adrenalin: aí só a data dele conta, com folga (a AMD lança quase todo mês). */
  const velho = (instalado, lancado) => Boolean(instalado && lancado) && Date.parse(lancado) - Date.parse(instalado) > 60 * DIA;

  function amdVideo(item, latest, runtimes) {
    const linha = amdLine(item.name);
    const versao = runtimes?.amd || null;
    const installed = versao ? { version: `Adrenalin ${versao}` } : {};
    if (linha === 'antiga') return { installed, state: 'ended', note: t('system.drivers.amdEncerrouAtualizacoesDestaGeracao') };
    const novo = publicado(latest, linha);
    if (!novo.version) return { installed, state: novo.pending ? 'checking' : 'check', note: null };
    const atrasado = versao ? compare(novo.version, versao) > 0 : velho(item.date, novo.date);
    return {
      installed, state: atrasado ? 'update' : 'ok', latest: { version: `Adrenalin ${novo.version}`, date: novo.date, month: monthText(novo.date) },
      note: atrasado ? ['AMD Software: Adrenalin Edition', monthText(novo.date), novo.size].filter(Boolean).join(' · ') : null
    };
  }
  /** O pacote de chipset tem versão própria, que só aparece em "Aplicativos instalados". Sem ele, os drivers do Windows servem. */
  function amdChipset(latest, runtimes) {
    if (runtimes?.board?.mobile === true) return null;
    const novo = publicado(latest, 'chipset');
    const pacote = (Array.isArray(runtimes?.uninstall) ? runtimes.uninstall : []).find((p) => /^AMD Chipset Software/i.test(String(p?.name || '')) && p.version);
    if (!novo.version) return novo.pending && pacote ? { state: 'checking' } : null;
    const base = { latest: { version: novo.version, date: novo.date, month: monthText(novo.date) } };
    if (!pacote) return { ...base, note: t('system.drivers.pacoteChipsetAmdOpcional') };
    const atrasado = compare(novo.version, pacote.version) > 0;
    return { ...base, installed: { version: pacote.version, date: null, month: null }, state: atrasado ? 'update' : 'ok', note: atrasado ? [t('system.drivers.pacoteChipsetAmd'), monthText(novo.date), novo.size].filter(Boolean).join(' · ') : null };
  }

  /* ---------------- Intel ---------------- */
  const ARQUIVOS_INTEL = ['downloadmirror.intel.com'];
  function baixarIntel(oferta, primary) {
    const plano = ctx.dl(oferta.url, ARQUIVOS_INTEL, oferta.fileName, 'Intel Corporation', { size: oferta.bytes ? ctx.sizeText(oferta.bytes) : null, reinstall: !primary });
    return plano && { ...plano, kind: oferta.kind, source: 'intel', sha1: oferta.sha1, label: primary ? plano.label : t('system.drivers.instalarMesmoAssim') };
  }
  const versaoIntel = (oferta) => ({ version: oferta.version, date: oferta.date, month: monthText(oferta.date) });
  /**
   * `windows` é a oferta do Windows Update para a mesma peça (ou null) e `perguntando` diz se ele ainda não respondeu. Vídeo Intel
   * de notebook é do fabricante do notebook: o driver genérico da Intel só aparece como opção, nunca como atualização.
   */
  function comIntel(item, oferta, { windows, perguntando, notebook }) {
    const soOpcao = notebook && item.id.startsWith('video-');
    if (windows && (soOpcao || compare(windows.version, oferta.version) >= 0)) return false;
    const temMelhor = item.state === 'missing' || item.state === 'problem' || compare(oferta.version, item.installed?.version) > 0;
    if (soOpcao && perguntando) return false;
    item.latest = versaoIntel(oferta);
    item.fonte = 'Intel';
    if (!temMelhor || soOpcao) {
      item.state = 'ok';
      item.note = temMelhor ? t('system.drivers.intelTemMaisNovoGenerico') : t('system.drivers.intelConfirmouMaisNovo');
      item.download = temMelhor ? baixarIntel(oferta, false) : null;
      return true;
    }
    if (item.state !== 'missing' && item.state !== 'problem') item.state = 'update';
    item.note = t('system.drivers.achadoNaIntel', { title: oferta.title });
    item.download = baixarIntel(oferta, true);
    return true;
  }
  Object.assign(ctx, { amdChipset, amdDoPC, amdLine, amdVideo, comIntel });
});
