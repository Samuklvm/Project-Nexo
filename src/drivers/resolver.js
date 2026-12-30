/*
 * A resposta de cada cartão: parte de src/drivers.js (0.11.21, item 53). Nenhum cartão manda a pessoa conferir no site: o que o
 * Windows Update tem para a peça entra no cartão dela, com o arquivo; o que ele não tem fica resolvido, dizendo quem conferiu.
 *
 * resolver({ items, latest, devices, missing }) muda os cartões no lugar. latest.windowsUpdate vem de
 * electron/drivers/windows-update.cjs: { pending, at, erro, drivers }.
 * latest.fabricantes vem de electron/drivers/fabricantes.cjs.
 *   oferta para a peça  → "Atualização disponível" (peça sem driver ou com erro continua dizendo isso), com o Baixar
 *   nada melhor         → "Em dia"; se o driver é o do próprio Windows, "Cuidado pelo Windows"
 *   ainda perguntando   → "Conferindo"; sem resposta → quem responde é o Catálogo da Microsoft (latest.catalog, electron/ms-catalog.cjs),
 *                         e só sem ele também é que fica "Ainda sem conferir"
 *   painel e ajustes    → os complementos que o Windows Update tem para a mesma peça vão junto com o driver, numa instalação só
 *   a Intel respondeu   → o pacote dela, se for o mais novo; senão, "Em dia", dizendo que ela confirmou (drivers/fabricantes.js)
 * Placa de vídeo: quem lançou é que responde (NVIDIA, AMD e Intel), porque o Windows Update costuma ficar para trás. Só a placa que
 * o fabricante não põe em lista nenhuma (profissional da AMD, de servidor da NVIDIA) fica com o Windows Update.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['drivers/resolver'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { t, tp, fmtDate, fmtList } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const { CATALOG_HOSTS, GROUP_ICON, GROUP_OF, Oem, card, comIntel, compare, dl, monthText, sizeText } = ctx;
  /** Estas classes completam um driver que já existe (painel, ajuste do fabricante do PC): nunca tomam o lugar dele. */
  const COMPLEMENTO = new Set(['EXTENSION', 'SOFTWARECOMPONENT']);
  const MAX_JUNTOS = 4; // o mesmo teto de electron/driver-download/instalacao.cjs
  /** Peça que já tem quem responda por ela: o pacote do fabricante do PC, ou o próprio fabricante do vídeo. */
  const videoDe = (item) => (item.id.startsWith('video-') ? item.maker : null);
  const FECHADO = new Set(['update', 'ok', 'ended']);
  const doFabricante = (item) => ['NVIDIA', 'AMD'].includes(videoDe(item)) && !item.peloWindows;
  const jaResolvida = (item) => Boolean(item.coveredBy) || (doFabricante(item) && (FECHADO.has(item.state) || (videoDe(item) === 'AMD' && item.state !== 'missing')))
    || (item.id === 'placa-chipset' && FECHADO.has(item.state));

  /** 0 = não é desta peça; quanto maior, mais certeiro o código. */
  function serve(oferta, peca) {
    const codigos = Array.isArray(peca?.hwids) ? peca.hwids : [];
    const i = codigos.indexOf(oferta.hwid);
    if (i >= 0) return 100 - i;
    return Math.max(0, ...codigos.map((codigo) => Oem.hwidRank(codigo, oferta.hwid)));
  }
  /** Um driver por peça: o de código mais certeiro e, no empate, o mais novo. */
  function escolher(ofertas, pecas) {
    const notas = ofertas.map((oferta) => ({ oferta, nota: Math.max(0, ...pecas.map((p) => serve(oferta, p))) })).filter((x) => x.nota > 0);
    return notas.sort((a, b) => b.nota - a.nota || String(b.oferta.date).localeCompare(String(a.oferta.date)))[0]?.oferta || null;
  }
  /** Um .cab da Microsoft. `juntos` são os complementos da mesma peça: o Nexo baixa todos e o Windows instala de uma vez. */
  function pacote(url, fileName, size, juntos = []) {
    const plano = dl(url, CATALOG_HOSTS, fileName, null, { size });
    if (!plano) return null;
    const { signer, ...resto } = plano;
    return { ...resto, signers: ['Microsoft Corporation'], kind: 'cab', silent: null, ...(juntos.length ? { juntos } : {}) };
  }
  const nomeDe = (oferta) => `windows-update-${String(oferta.id).slice(0, 8)}.cab`;
  function baixar(oferta, complementos = []) {
    const todos = [oferta, ...complementos];
    const tamanho = todos.every((o) => o.bytes) ? sizeText(todos.reduce((soma, o) => soma + o.bytes, 0)) : null;
    return pacote(oferta.url, nomeDe(oferta), tamanho, complementos.map((o) => ({ url: o.url, fileName: nomeDe(o) })));
  }
  /** Os complementos com arquivo que são desta peça, ou de um componente que o driver dela criou; um de cada código. */
  function complementosDe(sobram, pecas) {
    const meus = sobram.filter((o) => COMPLEMENTO.has(o.cls) && baixar(o) && pecas.some((p) => serve(o, p) > 0 || (p.partes || []).some((codigo) => codigo === o.hwid || Oem.hwidRank(codigo, o.hwid) > 0)));
    const novos = [...meus].sort((a, b) => String(b.date).localeCompare(String(a.date)));
    return novos.filter((o, i) => novos.findIndex((x) => x.hwid === o.hwid && x.cls === o.cls) === i).slice(0, MAX_JUNTOS);
  }
  function explicar(oferta, comArquivo, juntos) {
    const falhas = oferta.falhas?.length ? t('system.drivers.corrigeFalhas', { falhas: fmtList(oferta.falhas.slice(0, 3)) }) : null;
    return [t('system.drivers.achadoWindowsUpdate', { title: oferta.title }), falhas, juntos ? tp('system.drivers.vaiJunto', juntos) : null, comArquivo ? null : t('system.drivers.windowsInstalaSozinho')].filter(Boolean).join(' ');
  }
  const versaoDe = (oferta) => (oferta.version || oferta.date ? { version: oferta.version || oferta.date, date: oferta.date, month: monthText(oferta.date) } : null);
  function oferecer(item, oferta, complementos) {
    const plano = baixar(oferta, complementos);
    if (item.state !== 'missing' && item.state !== 'problem') item.state = 'update';
    item.latest = versaoDe(oferta);
    item.fonte = 'Windows Update';
    item.guid = oferta.id; // o mesmo código no Catálogo da Microsoft
    item.note = explicar(oferta, Boolean(plano), complementos?.length);
    // Sem arquivo no Catálogo, quem instala é o próprio Windows: o botão do fabricante continua lá.
    if (plano) item.download = plano;
  }

  const POR_CONFERIR = new Set(['check', 'generic']);
  /** Vídeo Intel: enquanto ela não responde, o "nada mais novo" do Windows Update ainda não basta. */
  const faltaIntel = (item, intel) => videoDe(item) === 'Intel' && Boolean(intel) && (intel.erro || !intel.at);
  function semOferta(item, resposta, intel) {
    if (!item.sourceName || !POR_CONFERIR.has(item.state) || doFabricante(item)) return;
    const perguntando = resposta === 'perguntando' || (faltaIntel(item, intel) && intel.pending);
    if (perguntando || resposta !== 'respondeu') { if (perguntando && item.state === 'check') item.state = 'checking'; return; }
    if (faltaIntel(item, intel)) return;
    const doWindows = item.state === 'generic';
    item.state = doWindows ? 'windows' : 'ok';
    item.fonte = 'Windows Update';
    item.note = doWindows ? t('system.drivers.windowsCuidaDeste') : [item.note, t('system.drivers.nadaMelhorWindowsUpdate')].filter(Boolean).join(' ');
    if (item.download) item.download = { ...item.download, primary: false };
  }
  /** O Windows Update não respondeu: vale o que o Catálogo da Microsoft disse das peças deste cartão. */
  function peloCatalogo(item, chaves, catalog, intel) {
    const achado = chaves.map((chave) => catalog.items?.[chave]).find(Boolean);
    if (achado) {
      const plano = pacote(achado.url, `catalogo-${String(achado.id).slice(0, 8)}.cab`, null);
      if (!plano) return;
      if (item.state !== 'missing' && item.state !== 'problem') item.state = 'update';
      item.latest = versaoDe(achado);
      item.fonte = t('system.drivers.catalogoMicrosoft');
      item.guid = achado.id;
      item.note = t('system.drivers.acheiCatalogoMicrosoft', { title: achado.title, version: [achado.version, monthText(achado.date)].filter(Boolean).join(', ') });
      item.download = plano;
      return;
    }
    const estados = chaves.map((chave) => catalog.estados?.[chave]).filter(Boolean);
    if (item.state !== 'check' || doFabricante(item) || !estados.length || (faltaIntel(item, intel) && !intel.pending)) return;
    if (estados.includes('perguntando') || faltaIntel(item, intel)) { item.state = 'checking'; return; }
    if (estados.includes('falhou')) return;
    item.state = 'ok';
    if (estados.includes('conferido')) item.fonte = t('system.drivers.catalogoMicrosoft');
    item.note = [item.note, t(estados.includes('conferido') ? 'system.drivers.nadaMelhorCatalogo' : 'system.drivers.vemComPrograma')].filter(Boolean).join(' ');
    if (item.download) item.download = { ...item.download, primary: false };
  }
  /** Um driver que o Windows Update tem para uma peça que não virou cartão. */
  function cartaoSolto(oferta) {
    const grupo = GROUP_OF[oferta.cls] || 'outros';
    const complemento = COMPLEMENTO.has(oferta.cls);
    const item = card({ id: `wu-${oferta.id}`, icon: GROUP_ICON[grupo], name: oferta.model || oferta.title, maker: oferta.provider, source: { name: oferta.model || oferta.title, provider: oferta.provider, ids: '' },
      purpose: complemento ? t('system.drivers.complementoDriver') : t('system.drivers.pecaDoWindowsUpdate'), state: 'update' });
    oferecer(item, oferta);
    return [grupo, item];
  }

  function resolver({ items, latest, devices, missing, notebook = false }) {
    const wu = latest?.windowsUpdate;
    const intel = latest?.fabricantes?.intel;
    const daIntel = Array.isArray(intel?.drivers) ? intel.drivers : [];
    const resposta = !wu ? null : wu.at && !wu.erro ? 'respondeu' : wu.pending ? 'perguntando' : 'calado';
    const porNome = new Map();
    const chaveDe = (peca) => ((missing || []).includes(peca) ? `${peca.name}-${peca.ids || ''}` : `driver:${peca.name}`);
    for (const peca of [...(devices || []), ...(missing || [])]) porNome.set(peca.name, [...(porNome.get(peca.name) || []), peca]);
    let sobram = resposta === 'respondeu' && Array.isArray(wu.drivers) ? [...wu.drivers] : [];
    const usar = (oferta) => { sobram = sobram.filter((o) => o.hwid !== oferta.hwid || COMPLEMENTO.has(o.cls) !== COMPLEMENTO.has(oferta.cls)); };
    for (const lista of Object.values(items)) for (const item of lista) {
      const pecas = [item.sourceName, ...(item.extra || [])].filter(Boolean).flatMap((nome) => porNome.get(nome) || []);
      const oferta = item.kind === 'oem' ? null : escolher(sobram.filter((o) => !COMPLEMENTO.has(o.cls)), pecas);
      if (oferta) usar(oferta);
      if (item.coveredBy && item.state === 'check') item.state = 'oem'; // quem responde é o pacote do fabricante do PC
      if (jaResolvida(item)) continue;
      // Mesma versão que a instalada: o Windows Update só quer reinstalar.
      const nova = oferta && !(oferta.version && item.installed?.version && compare(oferta.version, item.installed.version) === 0) ? oferta : null;
      const oficial = item.kind === 'oem' ? null : escolher(daIntel, pecas);
      if (oficial && comIntel(item, oficial, { windows: nova, perguntando: resposta === 'perguntando', notebook })) continue;
      if (nova) {
        const complementos = baixar(nova) ? complementosDe(sobram, pecas) : [];
        oferecer(item, nova, complementos);
        complementos.forEach(usar);
      } else if (resposta === 'calado' && latest.catalog) peloCatalogo(item, pecas.map(chaveDe), latest.catalog, intel);
      else semOferta(item, resposta, intel);
    }
    for (const oferta of sobram.slice(0, 20)) {
      const [grupo, item] = cartaoSolto(oferta);
      items[grupo] = [...(items[grupo] || []), item];
    }
  }

  /** A linha do topo sobre o Windows Update ('' quando o Nexo não perguntou a ele). */
  function windowsUpdateLine(wu, now = Date.now()) {
    if (!wu) return '';
    if (wu.pending) return t('system.drivers.perguntandoWindowsUpdate');
    if (wu.erro) return wu.erro === 'desligado' ? t('system.drivers.windowsUpdateDesligado') : t('system.drivers.windowsUpdateCalado');
    if (!Number.isFinite(wu.at)) return '';
    const hoje = new Date(wu.at).toDateString() === new Date(now).toDateString();
    return t('system.drivers.windowsUpdateConferido', { quando: fmtDate(wu.at, { ...(hoje ? {} : { day: '2-digit', month: '2-digit' }), hour: '2-digit', minute: '2-digit' }) });
  }
  Object.assign(ctx, { resolver, windowsUpdateLine });
});
