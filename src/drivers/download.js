/*
 * Textos do download: parte de src/drivers.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['drivers/download'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(ctx) {
  const {
    GROUP_ICON, GROUP_OF, INBOX, OEM_NAME, OEM_TYPE, Oem, card, compare, dl, installedOf, monthText,
    newestInstalled
  } = ctx;
  /* ---------------- Textos do download (barra e fases) ---------------- */
  const MB = 1024 * 1024;
  const decimal = (value) => value.toFixed(1).replace('.', ',');
  const sizeText = (bytes) => (bytes >= 1024 * MB ? `${decimal(bytes / (1024 * MB))} GB` : `${Math.round(bytes / MB)} MB`);
  function oemPlan(oem, pkg, primary) {
    const type = OEM_TYPE[oem];
    const size = Number(pkg.size) > 0 ? sizeText(Number(pkg.size)) : null;
    const base = dl(pkg.url, type ? [...Oem.DOMAINS[type]] : [], pkg.fileName, null, { reinstall: !primary });
    if (!base || !/^(exe|msi|zip|cab)$/.test(String(pkg.kind || ''))) return null;
    const { signer, ...rest } = base;
    return { ...rest, signers: Oem.signersFor(oem), kind: pkg.kind, source: oem,
      ...(pkg.sha256 ? { sha256: pkg.sha256 } : {}), ...(oem === 'dell' && pkg.md5 ? { md5: pkg.md5 } : {}), ...(size ? { size } : {}),
      label: [primary ? 'Baixar e instalar' : 'Instalar mesmo assim', OEM_NAME[oem], size].filter(Boolean).join(' · ') };
  }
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
      const verdict = real.length && !hits.some((item) => item.missing) ? Oem.compareToInstalled(newestInstalled(real)?.version, pkg) : 'newer';
      if (verdict === 'same' || verdict === 'older') continue;
      const state = verdict === 'newer' ? 'update' : 'oem';
      const group = allMissing ? 'semdriver' : GROUP_OF[String(hits[0].cls || '').toUpperCase()] || 'outros';
      const id = `oem-${pkg.id}`;
      const covers = [...new Set(hits.map((item) => item.name))];
      const who = OEM_NAME[oem.oem];
      const item = card({
        id, icon: GROUP_ICON[group], brand: oem.oem, name: pkg.title, maker: who, purpose: `Pacote oficial da ${who} feito para o ${oem.label}.`,
        installed: top ? installedOf(top) : null, latest: { version: pkg.driverVersion || pkg.version || null, date: pkg.date || null, month: monthText(pkg.date) },
        state, note: state === 'oem' ? `A ${who} numera este pacote de outro jeito, então não dá para comparar com o instalado${pkg.date ? `. Saiu em ${monthText(pkg.date)}` : ''}.` : null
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
    if (item.total > 0) parts.push(`${Math.min(100, Math.floor((item.received / item.total) * 100))}%`);
    else parts.push(sizeText(item.received || 0));
    if (item.speed > 0) parts.push(item.speed >= MB ? `${decimal(item.speed / MB)} MB/s` : `${Math.max(1, Math.round(item.speed / 1024))} KB/s`);
    if (Number.isFinite(item.eta) && item.eta !== null) parts.push(item.eta > 90 ? `faltam ${Math.ceil(item.eta / 60)} min` : `faltam ${Math.max(1, Math.round(item.eta))} s`);
    return parts.join(' · ');
  }
  const ERRORS = {
    offline: 'Sem internet. Tente de novo.', domain: 'O link saiu do site oficial, então parei.', redirects: 'O site redirecionou demais, então parei.',
    'too-big': 'O arquivo veio maior que o esperado, então parei.', hash: 'O arquivo não bateu com o oficial, então apaguei por segurança.',
    signature: 'O arquivo não veio assinado pelo fabricante, então apaguei por segurança.', disk: 'Sem espaço no disco.', http: 'O site do fabricante não respondeu.',
    file: 'Não consegui gravar o arquivo no disco.', changed: 'O arquivo mudou depois do download, então apaguei. Baixe de novo.',
    inner: 'O instalador de dentro do pacote não veio assinado pelo fabricante, então apaguei por segurança.',
    site: 'O site da AMD não abriu. Confira a internet e tente de novo.'
  };
  const signerName = (signer) => String(signer || 'fabricante').replace(/\s+(Corporation|Corp\.?|Inc\.?|Ltd\.?)$/i, '');
  function phaseText(item = {}) {
    switch (item.phase) {
      case 'queued': return item.position ? `Na fila (${item.position}º)` : 'Na fila';
      case 'downloading': return progressText(item);
      case 'verifying': return 'Conferindo a assinatura…';
      // Pacote .zip/.cab: confere o hash agora e a assinatura do instalador de dentro na hora de instalar.
      case 'ready': return item.signer ? `✓ Assinado pela ${signerName(item.signer)}` : '✓ Baixado e conferido';
      case 'install-queued': return 'Na fila para instalar';
      case 'site': return String(item.id || '').startsWith('video-') ? 'Abrindo o site da AMD e pegando o driver oficial…' : 'Escolha o driver da sua placa-mãe na janela da AMD que abriu.';
      // quiet null: o tipo do instalador ainda vai ser descoberto (pode abrir a janela dele).
      case 'installing': return item.quiet === null ? 'Instalando…' : item.quiet ? 'Instalando sem janela…' : 'Instalando… siga a janela do fabricante';
      case 'installed': return '✓ Instalado';
      case 'canceled': return 'Download cancelado.';
      case 'error': return ERRORS[item.error] || 'O download não terminou. Tente de novo.';
      default: return '';
    }
  }

  /** O cartão continua mostrando a área do download (barra, selo, avisos) mesmo depois de perder o download direto
   *  (ex.: Visual C++ instalado vira "Em dia" e não precisa mais baixar, mas o "reinicie o PC" tem que continuar lá). */
  function keepsZone(item, dl, hasNote) {
    return Boolean(item?.download) || Boolean(hasNote) || ['site', 'queued', 'downloading', 'verifying', 'ready', 'install-queued', 'installing', 'installed'].includes(dl?.phase);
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

  const clock = (at) => { const d = new Date(at); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  /** A linha do topo sobre o fabricante do PC ('' quando o Nexo não identificou o fabricante). */
  function oemLine(oem, now = Date.now()) {
    if (!oem || !oem.oem) return '';
    const who = OEM_NAME[oem.oem] || 'fabricante';
    const head = `Seu PC: ${oem.label || who}`;
    if (oem.pending) return `${head} · lendo a lista oficial da ${who}…`;
    if (oem.noList) return `${head} · a ${who} não publica lista de drivers para este modelo; use a página de suporte`;
    if (oem.disabled) return `${head} · os pacotes da ${who} estão pausados por enquanto; o botão abre a página de suporte`;
    if (oem.error?.stage === 'signature') return `${head} · a lista da ${who} não passou na conferência da assinatura, então ignorei por segurança`;
    if (oem.error) return `${head} · fonte da ${who} fora do ar agora; tentando de novo mais tarde`;
    if (!OEM_TYPE[oem.oem]) return `${head} · a ${who} não tem lista pública de drivers; use a página de suporte do modelo`;
    const at = Number(oem.at);
    if (!Number.isFinite(at) || at <= 0) return head;
    const day = new Date(at).toDateString() === new Date(now).toDateString() ? '' : ` de ${new Date(at).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`;
    return `${head} · lista oficial da ${who} conferida${day} às ${clock(at)}`;
  }
  /** "Atualiza: A, B e C" / "Atualiza: A, B, C e mais 2". */
  function coversText(names) {
    const list = Array.isArray(names) ? names.filter(Boolean) : [];
    if (!list.length) return '';
    if (list.length <= 3) return `Atualiza: ${list.length === 1 ? list[0] : `${list.slice(0, -1).join(', ')} e ${list[list.length - 1]}`}`;
    return `Atualiza: ${list.slice(0, 3).join(', ')} e mais ${list.length - 3}`;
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
  const joinNames = (names) => (names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`);
  function gameReadyText(info) {
    if (!info?.all?.length) return '';
    if (info.yours?.length) return `Game Ready para ${joinNames(info.yours)}, que você tem ${info.yours.length === 1 ? 'instalado' : 'instalados'}.`;
    return `Game Ready para ${joinNames(info.all)}.`;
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
    const day = new Date(prev.at).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
    return `Antes: ${prev.v} (${day})`;
  }
  /** A frase do topo da página. */
  function headline(summary) {
    const parts = [];
    if (summary.update) parts.push(`${summary.update} ${summary.update === 1 ? 'atualização disponível' : 'atualizações disponíveis'}`);
    if (summary.missing) parts.push(`${summary.missing} ${summary.missing === 1 ? 'item faltando' : 'itens faltando'}`);
    if (summary.old) parts.push(`${summary.old} ${summary.old === 1 ? 'driver desatualizado' : 'drivers desatualizados'}`);
    if (summary.generic) parts.push(`${summary.generic} com o driver básico do Windows`);
    if (!parts.length) return summary.total ? 'Tudo em dia' : 'Nenhum driver lido ainda';
    return parts.length === 1 ? parts[0].charAt(0).toUpperCase() + parts[0].slice(1) : `${parts.slice(0, -1).join(', ').replace(/^./, (c) => c.toUpperCase())} e ${parts[parts.length - 1]}`;
  }
  const STATES = { update: 'Atualização disponível', ok: 'Em dia', missing: 'Falta', problem: 'Com erro', old: 'Desatualizado', generic: 'Driver genérico', check: 'Confira no site', ended: 'Sem versão nova', oem: 'Pacote do fabricante disponível' };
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
    installOutcome, keepsZone, oemCards, oemInfo, oemLine, phaseText, progressText, trackHistory, updatePlan
  });
});
