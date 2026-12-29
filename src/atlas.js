/*
 * Atlas de opções: TODAS as alavancas de desempenho que valem conhecer — as famosas, as pouco conhecidas e as que
 * circulam como boato — cada uma com o que o Nexo faz com ela:
 *   laboratorio = o laboratório testa sozinho, medindo neste PC   ·  acao = o Nexo faz, com prévia e confirmação
 *   guia        = o Nexo verifica e leva você à tela certa          ·  mito = não use (motivo e evidência ao lado)
 *   bloqueado   = o Nexo se recusa a mexer, mesmo no modo extremo (segurança ou risco ao hardware)
 * O selo diz de onde vem a certeza (ver SELO): provado = ganho medido em quase todo PC · literatura = documentado por quem fabrica ou
 * em estudo · testar = muda de PC para PC, só medindo · mito = não faz o que promete. O status diz o que o Nexo faz; o selo, por quê.
 * `evaluateFacts` transforma leituras somente-leitura do sistema em achados para os itens que dá para conferir aqui.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoAtlas = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const { t, porIdioma, fmtList, fmtPercent } = typeof module === 'object' && module.exports ? require('./i18n.js') : self.NexoI18n;
  // Nomes no idioma da tela (locales/pt-BR/common.json, atlas.*).
  const nomes = (grupo, ids) => porIdioma(() => Object.fromEntries(ids.map((id) => [id, t(`atlas.${grupo}.${id}`)])));
  const STATUS = nomes('status', ['laboratorio', 'acao', 'guia', 'mito', 'bloqueado']);
  const FAME = nomes('fama', ['conhecido', 'pouco-conhecido', 'raro']);
  const SELO = nomes('selo', ['provado', 'literatura', 'testar', 'mito']);
  const AREA = nomes('area', ['processador', 'video', 'memoria', 'disco', 'windows', 'rede', 'seguranca']);
  // Assuntos que atravessam as áreas (os cartões "Tudo sobre…" buscam por eles).
  const TEMA = nomes('tema', ['turbo', 'latencia', 'energia']);

  /** Cada opção: id, área, o que o Nexo faz, o quanto é conhecida e o selo de evidência. Os textos moram em atlas.item.<id>.{titulo,resumo,porque}. */
  const E = (id, area, status, fama, selo, extra = {}) => ({
    id, area, status, fama, selo,
    get titulo() { return t(`atlas.item.${id}.titulo`); }, get resumo() { return t(`atlas.item.${id}.resumo`); }, get porque() { return t(`atlas.item.${id}.porque`); },
    ...extra
  });
  const ITEMS = [
    // ---- Laboratório: testado aqui, com medição ----
    E('lab-epp', 'processador', 'laboratorio', 'raro', 'testar', { goto: 'lab', os: 'win32' }),
    E('lab-boost', 'processador', 'laboratorio', 'pouco-conhecido', 'testar', { goto: 'lab', os: 'win32', temas: ['turbo'] }),
    E('lab-minstate', 'processador', 'laboratorio', 'conhecido', 'testar', { goto: 'lab', os: 'win32' }),
    E('lab-parking', 'processador', 'laboratorio', 'raro', 'testar', { goto: 'lab', os: 'win32' }),
    E('lab-incpol', 'processador', 'laboratorio', 'raro', 'testar', { goto: 'lab', os: 'win32' }),
    E('lab-cooling', 'processador', 'laboratorio', 'pouco-conhecido', 'testar', { goto: 'lab', os: 'win32' }),
    E('lab-latency', 'processador', 'laboratorio', 'raro', 'testar', { goto: 'lab', os: 'win32', temas: ['latencia'] }),
    E('lab-idle', 'processador', 'laboratorio', 'raro', 'testar', { goto: 'lab', os: 'win32', temas: ['latencia'] }),
    E('lab-hybrid', 'processador', 'laboratorio', 'raro', 'testar', { goto: 'lab', os: 'win32' }),
    E('lab-storage', 'disco', 'laboratorio', 'raro', 'testar', { goto: 'lab', os: 'win32', temas: ['latencia', 'energia'] }),
    E('lab-pcie', 'disco', 'laboratorio', 'raro', 'testar', { goto: 'lab', os: 'win32', temas: ['energia'] }),
    E('lab-wifi', 'rede', 'laboratorio', 'pouco-conhecido', 'testar', { goto: 'lab', os: 'win32', temas: ['energia'] }),
    E('ultimate-plan', 'processador', 'laboratorio', 'pouco-conhecido', 'testar', { goto: 'lab', os: 'win32', temas: ['energia'] }),
    // ---- Ações que o Nexo já faz ----
    E('xray', 'windows', 'acao', 'pouco-conhecido', 'literatura', { goto: 'lab', os: 'win32', temas: ['energia'] }),
    E('reboot-test', 'windows', 'acao', 'raro', 'literatura', { goto: 'lab', os: 'win32' }),
    E('power-plan', 'processador', 'acao', 'conhecido', 'provado', { goto: 'optimize', os: 'win32', temas: ['energia'] }),
    E('cleanup', 'disco', 'acao', 'conhecido', 'provado', { goto: 'optimize' }),
    E('trim', 'disco', 'acao', 'conhecido', 'provado', { fact: 'trim', goto: 'maintenance', os: 'win32' }),
    E('sfc', 'windows', 'acao', 'conhecido', 'literatura', { goto: 'maintenance', os: 'win32' }),
    E('fps-access', 'video', 'acao', 'pouco-conhecido', 'provado', { goto: 'sessions', os: 'win32' }),
    // ---- Guias com verificação local ----
    E('refresh', 'video', 'guia', 'pouco-conhecido', 'provado', { fact: 'refresh', page: 'display', os: 'win32' }),
    E('xmp', 'memoria', 'guia', 'pouco-conhecido', 'provado', { fact: 'xmp' }),
    E('dual-channel', 'memoria', 'guia', 'pouco-conhecido', 'provado', { fact: 'channels' }),
    E('hags', 'video', 'acao', 'pouco-conhecido', 'testar', { fact: 'hags', goto: 'lab', os: 'win32', temas: ['latencia'] }),
    E('game-mode', 'windows', 'acao', 'conhecido', 'testar', { fact: 'gameMode', goto: 'lab', os: 'win32' }),
    E('capture', 'video', 'acao', 'pouco-conhecido', 'provado', { fact: 'capture', goto: 'lab', os: 'win32', temas: ['energia'] }),
    E('mpo', 'video', 'acao', 'raro', 'testar', { fact: 'mpo', goto: 'lab', os: 'win32' }),
    E('mmcss-reserve', 'windows', 'acao', 'raro', 'testar', { goto: 'lab', os: 'win32', temas: ['latencia'] }),
    E('windowed', 'video', 'acao', 'pouco-conhecido', 'testar', { goto: 'lab', os: 'win32', temas: ['latencia'] }),
    E('gpu-pref', 'video', 'guia', 'pouco-conhecido', 'provado', { page: 'graphics', os: 'win32' }),
    E('startup', 'windows', 'guia', 'conhecido', 'provado', { page: 'startup', os: 'win32' }),
    E('free-space', 'disco', 'guia', 'conhecido', 'literatura', { fact: 'espaco', goto: 'analysis' }),
    E('alignment', 'disco', 'guia', 'raro', 'literatura', { fact: 'alinhamento', os: 'win32' }),
    E('vrr', 'video', 'guia', 'conhecido', 'literatura', { guia: 'vrr', temas: ['latencia'] }),
    E('drivers', 'video', 'acao', 'conhecido', 'provado', { goto: 'drivers' }),
    E('net-link', 'rede', 'guia', 'pouco-conhecido', 'provado', { goto: 'maintenance' }),
    E('bufferbloat', 'rede', 'guia', 'pouco-conhecido', 'provado', { goto: 'maintenance', temas: ['latencia'] }),
    E('sqm', 'rede', 'guia', 'raro', 'provado', { goto: 'maintenance', temas: ['latencia'] }),
    E('vbs', 'seguranca', 'guia', 'pouco-conhecido', 'literatura', { fact: 'vbs', page: 'coreisolation', os: 'win32' }),
    // ---- Mitos e boatos ----
    E('myth-registry', 'windows', 'mito', 'conhecido', 'mito', { os: 'win32' }),
    E('myth-pagefile', 'memoria', 'mito', 'conhecido', 'mito', { os: 'win32' }),
    E('myth-ramclean', 'memoria', 'mito', 'conhecido', 'mito', { os: 'win32' }),
    E('myth-ssd-defrag', 'disco', 'mito', 'conhecido', 'mito'),
    E('myth-services', 'windows', 'mito', 'conhecido', 'mito', { os: 'win32' }),
    E('myth-bcdedit', 'processador', 'mito', 'pouco-conhecido', 'mito', { os: 'win32', temas: ['latencia'] }),
    E('myth-timer', 'processador', 'mito', 'pouco-conhecido', 'mito', { os: 'win32' }),
    E('myth-hpet', 'processador', 'mito', 'conhecido', 'mito', { os: 'win32', temas: ['latencia'] }),
    E('myth-sfio', 'windows', 'mito', 'pouco-conhecido', 'mito', { os: 'win32' }),
    E('myth-compressao', 'memoria', 'mito', 'pouco-conhecido', 'mito', { os: 'win32' }),
    E('myth-tcp-optimizer', 'rede', 'mito', 'conhecido', 'mito', { os: 'win32' }),
    E('myth-nagle', 'rede', 'mito', 'pouco-conhecido', 'mito', { os: 'win32' }),
    E('myth-priority', 'windows', 'mito', 'conhecido', 'mito', { os: 'win32' }),
    E('myth-hosts', 'rede', 'mito', 'conhecido', 'mito', { os: 'win32' }),
    // ---- O que o Nexo se recusa a fazer ----
    E('block-defender', 'seguranca', 'bloqueado', 'conhecido', 'literatura', { os: 'win32' }),
    E('block-mitigations', 'seguranca', 'bloqueado', 'pouco-conhecido', 'literatura'),
    E('block-vbs', 'seguranca', 'bloqueado', 'conhecido', 'literatura', { os: 'win32' }),
    E('block-secureboot', 'seguranca', 'bloqueado', 'conhecido', 'mito', { os: 'win32' }),
    E('block-oc', 'processador', 'bloqueado', 'conhecido', 'provado'),
    E('irq-placas', 'video', 'acao', 'raro', 'testar', { goto: 'optimize', os: 'win32', temas: ['latencia'] }),
    E('block-thermal', 'processador', 'bloqueado', 'raro', 'literatura', { temas: ['energia'] }),
    E('nvenc-duplo', 'video', 'guia', 'raro', 'literatura', { os: 'win32', fact: 'nvenc' }),
    E('dev-drive', 'disco', 'guia', 'pouco-conhecido', 'literatura', { goto: 'maintenance', os: 'win32' }),
    E('xfade-opencl', 'video', 'guia', 'raro', 'testar'),
    // ---- Linux ----
    E('linux-ppd', 'processador', 'laboratorio', 'conhecido', 'testar', { goto: 'lab', os: 'linux', fact: 'ppd', temas: ['energia'] }),
    E('linux-mangohud', 'video', 'guia', 'pouco-conhecido', 'provado', { goto: 'sessions', os: 'linux', fact: 'mangohud' }),
    E('linux-gamemode', 'processador', 'laboratorio', 'pouco-conhecido', 'testar', { goto: 'lab', os: 'linux', fact: 'gamemode' }),
    E('linux-governor', 'processador', 'laboratorio', 'raro', 'testar', { goto: 'lab', os: 'linux', fact: 'governor' }),
    E('linux-zram', 'memoria', 'laboratorio', 'raro', 'testar', { goto: 'lab', os: 'linux' }),
    E('linux-session', 'video', 'guia', 'pouco-conhecido', 'literatura', { os: 'linux', fact: 'session', temas: ['latencia'] }),
    E('linux-trim', 'disco', 'acao', 'conhecido', 'provado', { goto: 'maintenance', os: 'linux' }),
    E('linux-startup', 'windows', 'guia', 'conhecido', 'provado', { goto: 'optimize', os: 'linux' }),
    E('linux-mesa', 'video', 'guia', 'conhecido', 'provado', { os: 'linux' }),
    E('linux-proton', 'video', 'guia', 'conhecido', 'testar', { os: 'linux' }),
    E('linux-iouring', 'disco', 'guia', 'raro', 'literatura', { os: 'linux' }),
    E('linux-myth-swappiness', 'memoria', 'mito', 'conhecido', 'mito', { os: 'linux' }),
    E('linux-block-mitigations', 'seguranca', 'bloqueado', 'pouco-conhecido', 'literatura', { os: 'linux' })
  ];

  const finite = (value) => typeof value === 'number' && Number.isFinite(value);
  const list = (value) => (Array.isArray(value) ? value : value && typeof value === 'object' ? [value] : []);

  const PERFIS = porIdioma(() => ({ 'power-saver': t('atlas.leitura.perfilEconomia'), balanced: t('atlas.leitura.perfilEquilibrado'), performance: t('atlas.leitura.perfilDesempenho') }));

  /** Quantos codificadores (NVENC) a placa tem, só quando passa de um: developer.nvidia.com/video-encode-and-decode-gpu-support-matrix-new */
  function codificadores(placa) {
    if (/\brtx\s*5090\b/i.test(placa)) return 3;
    const deNotebook = /\blaptop\b/i.test(placa); // no notebook, só a 4080, a 4090 e a 5080 têm dois
    return (deNotebook ? /\brtx\s*(4080|4090|5080)\b/i : /\brtx\s*(4080|4090|5080|4070\s*ti|5070\s*ti)\b/i).test(placa) ? 2 : null;
  }

  const CHEIO = 0.8; // acima disso o SSD junta e reescreve mais dados para cada gravação
  /** As sobreposições de tela (MPO) e o que dá para conferir nos SSDs, no Windows. */
  function lerVideoEDisco(facts) {
    const out = {};
    if (facts.overlays === 1) out.mpo = { state: 'atencao', text: t('atlas.leitura.sobreposicoesDesligadas') };
    else if (facts.mpo === 5) out.mpo = facts.build >= 26100 ? { state: 'atencao', text: t('atlas.leitura.mpoDesligadoNoWindowsNovo') } : { state: 'info', text: t('atlas.leitura.mpoDesligado') };
    else if (finite(facts.build)) out.mpo = { state: 'ok', text: t('atlas.leitura.ligadoPadrao') };
    if (finite(facts.build)) out.trim = facts.semTrim === 1 ? { state: 'atencao', text: t('atlas.leitura.trimDesligado') } : { state: 'ok', text: t('atlas.leitura.trimLigado') };
    const ssds = list(facts.ssds).filter((parte) => finite(parte.inicio));
    if (!ssds.length) return out;
    const nome = (parte) => (parte.letra ? `${parte.letra}:` : t('atlas.leitura.semLetra'));
    const tortas = ssds.filter((parte) => parte.inicio % 4096 !== 0);
    out.alinhamento = tortas.length ? { state: 'atencao', text: t('atlas.leitura.desalinhada', { partes: fmtList(tortas.map(nome)) }) } : { state: 'ok', text: t('atlas.leitura.alinhadas') };
    const usos = ssds.filter((parte) => parte.letra && parte.tamanho > 0 && finite(parte.livre)).map((parte) => ({ nome: nome(parte), uso: 1 - parte.livre / parte.tamanho }));
    const cheios = usos.filter((parte) => parte.uso > CHEIO);
    if (cheios.length) out.espaco = { state: 'atencao', text: t('atlas.leitura.ssdCheio', { partes: fmtList(cheios.map((parte) => t('atlas.leitura.usoDaParte', { nome: parte.nome, uso: fmtPercent(parte.uso) }))) }) };
    else if (usos.length) out.espaco = { state: 'ok', text: t('atlas.leitura.ssdComFolga') };
    return out;
  }

  /** Leituras do sistema → achados. Estados: ok | atencao | info | desconhecido. */
  function evaluateFacts(facts) {
    const out = {};
    if (facts?.platform === 'linux') {
      out.ppd = facts.ppd ? { state: 'info', text: facts.powerProfile ? t('atlas.leitura.perfilAtivo', { perfil: PERFIS[facts.powerProfile] || facts.powerProfile }) : t('atlas.leitura.perfilDesconhecido') } : { state: 'atencao', text: t('atlas.leitura.powerProfilesDaemonNaoEsta') };
      out.mangohud = facts.mangohud ? { state: 'ok', text: t('atlas.leitura.mangohudInstalado') } : { state: 'atencao', text: t('atlas.leitura.mangohudNaoEncontradoSemEle') };
      out.gamemode = facts.gamemode ? { state: 'ok', text: t('atlas.leitura.gamemodeInstalado') } : { state: 'info', text: t('atlas.leitura.gamemodeNaoInstalado') };
      if (facts.governor) out.governor = { state: 'info', text: t('atlas.leitura.governadorAtual', { governor: facts.governor }) };
      if (facts.session) out.session = { state: facts.session === 'wayland' ? 'info' : 'ok', text: facts.session === 'wayland' ? t('atlas.leitura.sessaoWaylandDeteccaoAutomaticaJogos') : t('atlas.leitura.sessao', { session: facts.session }) };
      return out;
    }
    if (!facts || facts.platform !== 'win32') return out;
    const memory = list(facts.memory).filter((module) => finite(module.capacity) && module.capacity > 0);
    if (memory.length) {
      const speed = Math.max(...memory.map((module) => module.speed || 0));
      const configured = Math.min(...memory.map((module) => module.configured || module.speed || 0));
      if (speed && configured && configured < speed * 0.92) out.xmp = { state: 'atencao', text: t('atlas.leitura.memoriaEstaConfiguradaMtS', { configured, speed }) };
      else if (configured) out.xmp = { state: 'info', text: t('atlas.leitura.memoriaRodaMtSIgual', { configured }) };
      out.channels = memory.length === 1
        ? { state: 'atencao', text: t('atlas.leitura.soModuloMemoriaDetectadoProvavelmente') }
        : { state: 'ok', text: t('atlas.leitura.modulosMemoria', { count: memory.length }) };
    }
    const displays = list(facts.displays).filter((display) => finite(display.current) && display.current > 1);
    if (displays.length) {
      const low = displays.find((display) => display.current <= 60 && finite(display.max) && display.max >= 100);
      const hz = (display) => `${display.current} Hz`;
      out.refresh = low
        ? { state: 'atencao', text: t('atlas.leitura.estaHzPlacaInformaSuporte', { name: low.name, current: low.current, max: low.max }) }
        : { state: 'info', text: t('atlas.leitura.taxaAtualConfiraMaximaSeu', { displays: fmtList(displays.map(hz)) }) };
    }
    out.hags = facts.hags === 2 ? { state: 'info', text: t('atlas.leitura.ligadoNestePc') } : facts.hags === 1 ? { state: 'info', text: t('atlas.leitura.desligadoNestePc') } : { state: 'desconhecido', text: t('atlas.leitura.naoExpostoPeloDriverOu') };
    out.gameMode = facts.gameMode === 0 ? { state: 'atencao', text: t('atlas.leitura.desligadoNestePc') } : { state: 'ok', text: t('atlas.leitura.ligadoPadrao') };
    // "Gravar o que aconteceu" (HistoricalCaptureEnabled) é o que grava o tempo todo; sem o valor no Registro, vale o padrão do Windows (desligado).
    out.capture = facts.historical === 1 ? { state: 'atencao', text: t('atlas.leitura.gravarAconteceuEstaLigadoWindows') }
      : facts.capture === 0 ? { state: 'ok', text: t('atlas.leitura.capturaJogosDesligada') }
      : { state: 'ok', text: t('atlas.leitura.gravarAconteceuEstaDesligadoPadrao') };
    const nvenc = displays.map((display) => ({ placa: display.name, quantos: codificadores(display.name) })).find((lida) => lida.quantos);
    if (nvenc) out.nvenc = { state: 'info', text: t('atlas.leitura.nvenc', nvenc) };
    Object.assign(out, lerVideoEDisco(facts));
    if (facts.vbs !== null && facts.vbs !== undefined) out.vbs = facts.vbs === 2 ? { state: 'info', text: facts.hvci ? t('atlas.leitura.vbsComHvci') : t('atlas.leitura.vbsSozinho') } : { state: 'info', text: t('atlas.leitura.vbsNaoEstaExecucao') };
    return out;
  }

  const forPlatform = (platform) => ITEMS.filter((item) => !item.os || item.os === platform).sort((a, b) => Number(Boolean(b.os)) - Number(Boolean(a.os)));
  /** Tudo em que a busca do Atlas procura, no idioma da tela: textos, área e assuntos. */
  const busca = (item) => [item.titulo, item.resumo, item.porque, AREA[item.area], ...(item.temas || []).map((tema) => TEMA[tema])].join(' ').toLocaleLowerCase();
  const counts = (platform) => (platform ? forPlatform(platform) : ITEMS).reduce((acc, item) => { acc[item.status] = (acc[item.status] || 0) + 1; return acc; }, {});
  return { ITEMS, STATUS, FAME, SELO, AREA, TEMA, busca, evaluateFacts, counts, forPlatform, get: (id) => ITEMS.find((item) => item.id === id) || null };
});
