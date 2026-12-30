/*
 * Textos do download: parte de src/drivers.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['drivers/download'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const { t, tp, fmtDate, fmtList, fmtNumber, fmtPercent } = typeof module === 'object' && module.exports ? require('../i18n.js') : self.NexoI18n;
  const {
    GROUP_ICON, GROUP_OF, INBOX, OEM_NAME, OEM_TYPE, Oem, card, compare, dl, installedOf, monthText,
    newestInstalled
  } = ctx;
  /* ---------------- Textos do download (barra e fases) ---------------- */
  const MB = 1024 * 1024;
  const decimal = (value) => fmtNumber(value, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const sizeText = (bytes) => (bytes >= 1024 * MB ? `${decimal(bytes / (1024 * MB))} GB` : `${Math.round(bytes / MB)} MB`);
  function oemPlan(oem, pkg, primary) {
    const type = OEM_TYPE[oem];
    const size = Number(pkg.size) > 0 ? sizeText(Number(pkg.size)) : null;
    const base = dl(pkg.url, type ? [...Oem.DOMAINS[type]] : [], pkg.fileName, null, { reinstall: !primary });
    if (!base || !/^(exe|msi|zip|cab)$/.test(String(pkg.kind || ''))) return null;
    const { signer, ...rest } = base;
    return { ...rest, signers: Oem.signersFor(oem), kind: pkg.kind, source: oem,
      ...(pkg.sha256 ? { sha256: pkg.sha256 } : {}), ...(oem === 'dell' && pkg.md5 ? { md5: pkg.md5 } : {}), ...(size ? { size } : {}),
      label: [primary ? t('system.drivers.baixarInstalar') : t('system.drivers.instalarMesmoAssim'), OEM_NAME[oem], size].filter(Boolean).join(' · ') };
  }
  /** Pacote com um driver para cada peça: basta uma peça atrasada. Com um driver só, vale o mais novo que já está no PC. */
  function comparar(real, pkg) {
    if (!pkg.versions) return Oem.compareToInstalled(newestInstalled(real)?.version, pkg);
    const cada = real.map((item) => Oem.compareToInstalled(item.version, pkg, item));
    return ['newer', 'unknown', 'same'].find((v) => cada.includes(v)) || 'older';
  }
  /** Numeração que não dá para comparar: a data ainda diz quando tudo que está no PC é mais novo que o pacote. */
  const jaMaisNovo = (real, pkg) => Boolean(pkg.date) && real.every((item) => item.date && String(item.date).slice(0, 10) > String(pkg.date).slice(0, 10));
  /** { cards: { grupo: [cartão] }, covered: Map(nome da peça → id do cartão) }. */
  function oemCards(oem, devices, missing) {
    const out = { cards: {}, covered: new Map() };
    if (!Oem || !oem || !Array.isArray(oem.packages) || !oem.packages.length || !OEM_TYPE[oem.oem]) return out;
    const parts = [...devices, ...missing.map((item) => ({ ...item, cls: item.cls || 'MISSING', missing: true }))];
    for (const { pkg, devices: hits } of Oem.matchPackages(parts, oem.packages)) {
      // Driver básico do Windows (da Microsoft) tem numeração própria (10.0.x): não dá para comparar com o do
      // fabricante, e o do fabricante é justamente o que a peça precisa. Conta como peça sem driver do fabricante.
      const real = hits.filter((item) => !item.missing && !INBOX.test(String(item.provider || '')));
      const top = newestInstalled(real) || newestInstalled(hits);
      const allMissing = hits.every((item) => item.missing);
      // Se alguma peça atendida está sem driver, o pacote é necessário de qualquer jeito.
      const verdict = real.length && !hits.some((item) => item.missing) ? comparar(real, pkg) : 'newer';
      if (verdict === 'same' || verdict === 'older' || (verdict === 'unknown' && jaMaisNovo(real, pkg))) continue;
      const state = verdict === 'newer' ? 'update' : 'oem';
      const group = allMissing ? 'semdriver' : GROUP_OF[String(hits[0].cls || '').toUpperCase()] || 'outros';
      const id = `oem-${pkg.id}`;
      const covers = [...new Set(hits.map((item) => item.name))];
      const who = OEM_NAME[oem.oem];
      const item = card({
        id, icon: GROUP_ICON[group], brand: oem.oem, name: pkg.title, maker: who, purpose: t('system.drivers.pacoteOficialFeito', { who, label: oem.label }),
        installed: top ? installedOf(top) : null, latest: { version: Oem.versionFor(top || hits[0], pkg) || pkg.version || null, date: pkg.date || null, month: monthText(pkg.date) },
        state, note: state === 'oem' ? (pkg.date ? t('system.drivers.numeraEstePacoteOutroJeito', { who, date: monthText(pkg.date) }) : t('system.drivers.numeraEstePacoteOutroJeito2', { who })) : null
      });
      item.kind = 'oem';
      item.covers = covers;
      item.download = oemPlan(oem.oem, pkg, state === 'update');
      (out.cards[group] = out.cards[group] || []).push(item);
      for (const name of covers) out.covered.set(name, id);
    }
    return out;
  }
  /** "66% · 12,4 MB/s · faltam 19 s" (sem tamanho total: "450 MB · 12,4 MB/s"). */
  function progressText(item = {}) {
    const parts = [];
    if (item.total > 0) parts.push(fmtPercent(Math.min(100, Math.floor((item.received / item.total) * 100)) / 100));
    else parts.push(sizeText(item.received || 0));
    if (item.speed > 0) parts.push(item.speed >= MB ? `${decimal(item.speed / MB)} MB/s` : `${Math.max(1, Math.round(item.speed / 1024))} KB/s`);
    if (Number.isFinite(item.eta) && item.eta !== null) parts.push(item.eta > 90 ? t('system.drivers.faltamMinutos', { min: Math.ceil(item.eta / 60) }) : t('system.drivers.faltamSegundos', { s: Math.max(1, Math.round(item.eta)) }));
    return parts.join(' · ');
  }
  const ERRORS = {
    get offline() { return t('system.drivers.semInternetTenteNovo'); }, get domain() { return t('system.drivers.linkSaiuSiteOficialEntao'); }, get redirects() { return t('system.drivers.siteRedirecionouDemaisEntaoParei'); },
    get 'too-big'() { return t('system.drivers.arquivoVeioMaiorEsperadoEntao'); }, get hash() { return t('system.drivers.arquivoNaoBateuOficialEntao'); },
    get signature() { return t('system.drivers.arquivoNaoVeioAssinadoPelo'); }, get disk() { return t('system.drivers.semEspacoDisco'); }, get http() { return t('system.drivers.siteFabricanteNaoRespondeu'); },
    get file() { return t('system.drivers.naoConseguiGravarArquivoDisco'); }, get changed() { return t('system.drivers.arquivoMudouDepoisDownloadEntao'); },
    get inner() { return t('system.drivers.instaladorDentroPacoteNaoVeio'); },
    get danger() { return t('system.drivers.pacoteComDriverPerigoso'); },
    get site() { return t('system.drivers.siteAmdNaoAbriuConfira'); }
  };
  const signerName = (signer) => String(signer || t('system.drivers.fabricante')).replace(/\s+(Corporation|Corp\.?|Inc\.?|Ltd\.?)$/i, '');
  function phaseText(item = {}) {
    switch (item.phase) {
      case 'queued': return item.position ? t('system.drivers.fila', { position: item.position }) : t('system.drivers.fila2');
      case 'waiting': return item.espera === 'medida' ? t('system.drivers.esperaMedida') : t('system.drivers.esperaJogo');
      case 'downloading': return progressText(item);
      case 'verifying': return t('system.drivers.conferindoAssinatura');
      // Pacote .zip/.cab: confere o hash agora e a assinatura do instalador de dentro na hora de instalar.
      case 'ready': return item.signer ? t('system.drivers.assinadoPela', { signer: signerName(item.signer) }) : t('system.drivers.baixadoConferido');
      case 'install-queued': return t(item.espera === 'jogo' ? 'system.drivers.esperaJogoInstalar' : 'system.drivers.filaInstalar');
      case 'site': return t('system.drivers.abrindoSiteAmdPegandoDriver');
      // quiet null: o tipo do instalador ainda vai ser descoberto (pode abrir a janela dele).
      case 'installing': return item.quiet === null ? t('system.drivers.instalando') : item.quiet ? t('system.drivers.instalandoSemJanela') : t('system.drivers.instalandoSigaJanelaFabricante');
      case 'installed': return t('system.drivers.instaladoOk');
      case 'canceled': return t('system.drivers.downloadCancelado');
      case 'error': return ERRORS[item.error] || t('system.drivers.downloadNaoTerminouTenteNovo');
      default: return '';
    }
  }

  /** O cartão continua mostrando a área do download (barra, selo, avisos) mesmo depois de perder o download direto
   *  (ex.: Visual C++ instalado vira "Em dia" e não precisa mais baixar, mas o "reinicie o PC" tem que continuar lá). */
  function keepsZone(item, dl, hasNote) {
    return Boolean(item?.download) || Boolean(hasNote) || ['site', 'queued', 'waiting', 'downloading', 'verifying', 'ready', 'install-queued', 'installing', 'installed'].includes(dl?.phase);
  }
  /** Depois de instalar e conferir de novo: a versão mudou mesmo? (instalador cancelado também sai com código 0) */
  function installOutcome(stateAfter) {
    return ['update', 'missing', 'old', 'error'].includes(stateAfter) || !stateAfter ? 'unchanged' : 'updated';
  }

  /** O download de um cartão pelo id (o processo principal usa a própria leitura; o id vem da tela). */
  function downloadFor(model, id) {
    if (!model || typeof id !== 'string') return null;
    for (const group of model.groups || []) for (const item of group.items) if (item.id === id) return item.download || null;
    return null;
  }

  /*
   * BIOS nova? Cada fabricante escreve de um jeito (Dell "1.14.0", HP "T70 Ver. 01.15.00", Lenovo "N2IET98W (1.76)"):
   * compara o primeiro número com pontos de cada lado, só se tiverem o mesmo formato. Na dúvida, não avisa.
   */
  function biosNewer(installed, latest) {
    const pick = (value) => { const m = /\d+(?:\.\d+)+/.exec(String(value || '')); return m ? m[0].split('.').map(Number).join('.') : null; };
    const a = pick(installed);
    const b = pick(latest);
    if (!a || !b || !Oem) return false;
    return Oem.compareVersions(b, a) === 1;
  }
  /** O resumo do fabricante do PC para a tela (linha do topo e aviso de BIOS). */
  function oemInfo(oem, runtimes) {
    if (!oem || typeof oem !== 'object') return null;
    const installed = runtimes?.board?.bios || null;
    const bios = oem.bios?.version ? { version: oem.bios.version, date: oem.bios.date || null, installed, newer: biosNewer(installed, oem.bios.version) } : null;
    return { oem: oem.oem, label: oem.label || null, at: oem.at || null, error: oem.error || null, bios, disabled: oem.disabled === true, pending: oem.pending === true, noList: oem.noList === true, support: oem.support || null, packages: Array.isArray(oem.packages) ? oem.packages.length : 0 };
  }

  /** A linha do topo sobre o fabricante do PC ('' quando o Nexo não identificou o fabricante). */
  function oemLine(oem, now = Date.now()) {
    if (!oem || !oem.oem) return '';
    const who = OEM_NAME[oem.oem] || t('system.drivers.fabricante');
    const head = t('system.drivers.seuPc', { label: oem.label || who });
    if (oem.pending) return `${head} · ${t('system.drivers.lendoListaOficial', { who })}`;
    if (oem.noList) return `${head} · ${t('system.drivers.naoPublicaListaDriversEste', { who })}`;
    if (oem.disabled) return `${head} · ${t('system.drivers.pacotesEstaoPausadosEnquantoBotao', { who })}`;
    if (oem.error?.stage === 'signature') return `${head} · ${t('system.drivers.listaNaoPassouConferenciaAssinatura', { who })}`;
    if (oem.error) return `${head} · ${t('system.drivers.fonteForaArAgoraTentando', { who })}`;
    if (!OEM_TYPE[oem.oem]) return `${head} · ${t('system.drivers.naoTemListaPublicaDrivers', { who })}`;
    const at = Number(oem.at);
    if (!Number.isFinite(at) || at <= 0) return head;
    const today = new Date(at).toDateString() === new Date(now).toDateString();
    const when = fmtDate(at, { ...(today ? {} : { day: '2-digit', month: '2-digit' }), hour: '2-digit', minute: '2-digit' });
    return `${head} · ${t('system.drivers.listaOficialConferida', { who, when })}`;
  }
  /** "Atualiza: A, B e C" / "Atualiza: A, B, C e mais 2". */
  function coversText(names) {
    const list = Array.isArray(names) ? names.filter(Boolean) : [];
    if (!list.length) return '';
    const names3 = list.length <= 3 ? list : [...list.slice(0, 3), t('system.drivers.outrosTantos', { n: list.length - 3 })];
    return t('system.drivers.atualiza', { names: fmtList(names3) });
  }

  /** O modelo inteiro da página. */
  /* ---------------- Projeto 3: jogos e histórico ---------------- */
  const EDITION = new Set(['edition', 'deluxe', 'ultimate', 'complete', 'definitive', 'remastered', 'enhanced', 'anniversary', 'goty', 'game', 'of', 'the', 'year', 'gold', 'standard', 'premium', 'directors', 'director', 's', 'cut', 'digital', 'collectors', 'collector', 'launch']);
  const gameKey = (name) => String(name || '').toLowerCase().replace(/[™®©]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  /** Os jogos Game Ready da NVIDIA que estão na biblioteca de jogos desta pessoa. */
  function gameReadyFor(list, games) {
    const all = (Array.isArray(list) ? list : []).filter((g) => typeof g === 'string' && g).slice(0, 8);
    if (!all.length) return null;
    const mine = (Array.isArray(games) ? games : []).map(gameKey).filter((k) => k.length > 2);
    // Mesmo jogo = mesmo nome, ou o mesmo nome + palavras de edição ("Ultimate Edition", "GOTY"). Outro jogo da série não vale.
    const sameGame = (a, b) => { if (a === b) return true; const [short, long] = a.length < b.length ? [a, b] : [b, a]; return long.startsWith(`${short} `) && long.slice(short.length + 1).split(' ').every((w) => EDITION.has(w)); };
    const yours = all.filter((g) => { const k = gameKey(g); return mine.some((m) => sameGame(m, k)); });
    return { all, yours };
  }
  function gameReadyText(info) {
    if (!info?.all?.length) return '';
    if (info.yours?.length) return tp('system.drivers.gameReadyVoceTemInstalados', info.yours.length, { yours: fmtList(info.yours) });
    return t('system.drivers.gameReady', { all: fmtList(info.all) });
  }
  const HISTORY_MAX = 6;
  /** Guarda a versão de cada driver a cada leitura; devolve o histórico novo e os cartões cuja versão mudou agora. */
  function trackHistory(history, model, now = Date.now()) {
    // Só os drivers que existem nesta leitura (o que saiu do PC sai do histórico).
    const present = new Set((model?.groups || []).flatMap((g) => g.items || []).map((i) => i?.id).filter(Boolean));
    const out = Object.fromEntries(Object.entries(history && typeof history === 'object' ? history : {}).filter(([id]) => present.has(id)));
    const changed = [];
    for (const group of model?.groups || []) {
      for (const item of group.items || []) {
        const v = item?.installed?.version;
        if (!item?.id || !v) continue;
        const list = Array.isArray(out[item.id]) ? out[item.id].filter((h) => h && typeof h.v === 'string') : [];
        const last = list[list.length - 1];
        if (last?.v === v) continue;
        // Comemora quando sobe (ou quando a numeração não compara); versão que desce só vai para o histórico.
        const numeric = /^\d+(\.\d+)+$/.test(v) && /^\d+(\.\d+)+$/.test(last?.v || '');
        if (last && !(numeric && compare(v, last.v) < 0)) changed.push(item.id);
        out[item.id] = [...list, { v, at: now }].slice(-HISTORY_MAX);
      }
    }
    return { history: out, changed };
  }
  /** "Antes: 566.14 (02/11)" — a versão anterior a esta, quando houver. */
  function historyText(list) {
    if (!Array.isArray(list) || list.length < 2) return '';
    const prev = list[list.length - 2];
    const day = fmtDate(prev.at, { day: '2-digit', month: '2-digit' });
    return t('system.drivers.antes', { version: prev.v, day });
  }
  /** A frase do topo da página. */
  /** O resumo do topo, com as mesmas contas dos filtros: o número daqui é o número de linhas que a pessoa vê. */
  function headline(model, opcoes) {
    if (!model?.summary?.total) return t('system.drivers.nenhumDriverLidoAinda');
    const { contas } = ctx.lista(model, opcoes);
    const parts = [];
    if (contas.atualizar) parts.push(tp('system.drivers.resumoAtualizacoes', contas.atualizar));
    if (contas.atencao) parts.push(tp('system.drivers.resumoAtencao', contas.atencao));
    return parts.length ? fmtList(parts) : t('system.drivers.tudoDia');
  }
  const STATES = { get update() { return t('system.drivers.atualizacaoDisponivel2'); }, get ok() { return t('system.drivers.dia'); }, get missing() { return t('system.drivers.falta'); }, get problem() { return t('system.drivers.erro'); }, get old() { return t('system.drivers.desatualizado'); }, get generic() { return t('system.drivers.driverGenerico'); }, get check() { return t('system.drivers.semConferir'); }, get checking() { return t('system.drivers.conferindo'); }, get windows() { return t('system.drivers.cuidadoWindows'); }, get held() { return t('system.drivers.voceVoltou'); }, get alerta() { return t('system.drivers.problemaOutrosPcs'); }, get optional() { return t('system.drivers.opcional'); }, get ended() { return t('system.drivers.semVersaoNova'); }, get oem() { return t('system.drivers.pacoteFabricanteDisponivel'); } };
  /** As chaves de ícone que a página vai mostrar (para pedir só essas). */
  const brands = (model) => [...new Set([model?.support?.brand, ...(model?.groups || []).flatMap((group) => group.items.flatMap((item) => [item.brand, item.brandAlt]))].filter(Boolean))];
  /*
   * "Atualizar tudo": as atualizações que o Nexo SABE que existem (botão Baixar destacado), na ordem que não quebra
   * nada: placa/chipset → armazenamento → rede → áudio → Bluetooth → sem driver → outros → runtimes → vídeo por último.
   * O mesmo arquivo (ex.: o assistente da Intel em vários cartões) entra uma vez só.
   */
  const UPDATE_ORDER = ['placa', 'disco', 'rede', 'audio', 'bluetooth', 'semdriver', 'outros', 'jogos', 'video'];
  function updatePlan(model) {
    const seen = new Set();
    const out = [];
    for (const groupId of UPDATE_ORDER) {
      const group = (model?.groups || []).find((g) => g.id === groupId);
      for (const item of group?.items || []) {
        const plan = item.download;
        // Mesmo arquivo em dois cartões entra uma vez; os da página da AMD têm o mesmo endereço e são coisas diferentes.
        const key = plan?.via ? item.id : plan?.url;
        if (!plan?.primary || plan.bulk === false || item.coveredBy || seen.has(key)) continue;
        seen.add(key);
        out.push(item.id);
      }
    }
    return out;
  }
  Object.assign(ctx, {
    STATES, biosNewer, brands, coversText, downloadFor, gameReadyFor, gameReadyText, headline, historyText,
    installOutcome, keepsZone, oemCards, oemInfo, oemLine, phaseText, progressText, sizeText, trackHistory, updatePlan
  });
});
