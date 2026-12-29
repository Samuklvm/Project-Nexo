/*
 * Catálogo de técnicas do Nexo.
 * Regra do projeto: nenhuma operação existe sem origem, mecanismo, compatibilidade, risco, forma de medir e reversão.
 * `estado` é honesto: "validado em dev" = testes automatizados; "aguarda Windows real" = ainda não rodou numa máquina de verdade.
 * `evidencia`: oficial (documentação do fornecedor) | observada (visto no comportamento do Windows, sem documento oficial citado) | hipotese.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoCatalog = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const RISK = { informativo: 0, baixo: 1, moderado: 2, alto: 3, critico: 4 };
  const { t, porIdioma } = typeof module === 'object' && module.exports ? require('./i18n.js') : self.NexoI18n;
  const RISK_LABEL = porIdioma(() => Object.fromEntries(Object.keys(RISK).map((nivel) => [nivel, t(`catalogo.risco.${nivel}`)])));
  const REQUIRED = ['id', 'titulo', 'categoria', 'mecanismo', 'oQueAltera', 'porQuePodeAjudar', 'quandoNaoAjuda', 'oQuePodeMudar', 'risco', 'reversivel', 'reversao', 'persistente', 'exigeReinicio', 'exigeAdmin', 'compat', 'fontes', 'medicao', 'estado'];

  /** titulo: o nome do documento, como o fornecedor chama (texto), ou uma função quando a frase é nossa. */
  const FONTE = (titulo, url, evidencia = 'oficial') => ({ get titulo() { return typeof titulo === 'function' ? titulo() : titulo; }, url, evidencia });

  // Os textos de cada técnica moram em locales/pt-BR/common.json (catalogo.<id>.<campo>) e saem no idioma da tela.
  const TEXTOS = ['titulo', 'mecanismo', 'oQueAltera', 'porQuePodeAjudar', 'quandoNaoAjuda', 'oQuePodeMudar', 'reversao', 'medicao'];
  /** windows, hardware e estado: a chave do texto (as frases comuns ficam em compat.* e estado.*). */
  function OP(id, { windows, hardware, estado, ...fixos }) {
    const entry = { id, ...fixos, compat: { get windows() { return t(`catalogo.${windows}`); }, get hardware() { return t(`catalogo.${hardware}`); } }, get estado() { return t(`catalogo.${estado}`); } };
    for (const campo of TEXTOS) Object.defineProperty(entry, campo, { enumerable: true, get: () => t(`catalogo.${id}.${campo}`) });
    return entry;
  }

  const entries = [
    OP('power-plan-switch', {
      categoria: 'energia', risco: 'baixo', reversivel: true, persistente: true, exigeReinicio: false, exigeAdmin: 'a validar',
      windows: 'compat.windowsValidar', hardware: 'power-plan-switch.hardware', estado: 'power-plan-switch.estado',
      fontes: [FONTE('Powercfg command-line options (Microsoft Learn)', 'https://learn.microsoft.com/windows-hardware/design/device-experiences/powercfg-command-line-options')]
    }),
    OP('cleanup-temp', {
      categoria: 'limpeza', risco: 'baixo', reversivel: false, persistente: true, exigeReinicio: false, exigeAdmin: false,
      windows: 'compat.windows', hardware: 'compat.qualquer', estado: 'cleanup-temp.estado',
      fontes: [FONTE(() => t('catalogo.cleanup-temp.fonte1'), null, 'observada')]
    }),
    OP('cleanup-crashdumps', {
      categoria: 'limpeza', risco: 'baixo', reversivel: false, persistente: true, exigeReinicio: false, exigeAdmin: false,
      windows: 'compat.windows', hardware: 'compat.qualquer', estado: 'cleanup-crashdumps.estado',
      fontes: [FONTE('Collecting User-Mode Dumps (Microsoft Learn)', 'https://learn.microsoft.com/windows/win32/wer/collecting-user-mode-dumps')]
    }),
    OP('cleanup-wer', {
      categoria: 'limpeza', risco: 'baixo', reversivel: false, persistente: true, exigeReinicio: false, exigeAdmin: false,
      windows: 'compat.windows', hardware: 'compat.qualquer', estado: 'cleanup-wer.estado',
      fontes: [FONTE(() => t('catalogo.cleanup-wer.fonte1'), 'https://learn.microsoft.com/windows/win32/wer/windows-error-reporting'),
        FONTE(() => t('catalogo.cleanup-wer.fonte2'), null, 'observada')]
    }),
    OP('cleanup-recycle', {
      categoria: 'limpeza', risco: 'moderado', reversivel: false, persistente: true, exigeReinicio: false, exigeAdmin: false,
      windows: 'cleanup-recycle.windows', hardware: 'compat.qualquer', estado: 'cleanup-recycle.estado',
      fontes: [FONTE('Clear-RecycleBin (Microsoft Learn)', 'https://learn.microsoft.com/powershell/module/microsoft.powershell.management/clear-recyclebin')]
    }),
    OP('drive-optimize', {
      categoria: 'manutencao', risco: 'baixo', reversivel: false, persistente: false, exigeReinicio: false, exigeAdmin: 'a validar',
      windows: 'compat.windows', hardware: 'drive-optimize.hardware', estado: 'estado.aguarda',
      fontes: [FONTE('Optimize-Volume (Microsoft Learn)', 'https://learn.microsoft.com/powershell/module/storage/optimize-volume')]
    }),
    OP('sfc-scan', {
      categoria: 'manutencao', risco: 'baixo', reversivel: 'parcial', persistente: true, exigeReinicio: false, exigeAdmin: true,
      windows: 'compat.windows', hardware: 'compat.qualquer', estado: 'estado.aguarda',
      fontes: [FONTE('Use the System File Checker tool to repair missing or corrupted system files (Microsoft Support)', 'https://support.microsoft.com/kb/929833')]
    }),
    OP('lab-session', {
      categoria: 'laboratorio', risco: 'moderado', reversivel: true, persistente: false, exigeReinicio: false, exigeAdmin: 'só para o ponto de restauração (UAC)',
      windows: 'compat.windowsValidar', hardware: 'lab-session.hardware', estado: 'lab-session.estado',
      fontes: [FONTE(() => t('catalogo.lab-session.fonte1'), 'https://learn.microsoft.com/windows-hardware/customize/power-settings/configure-processor-power-management-options'),
        FONTE('Checkpoint-Computer (Microsoft Learn)', 'https://learn.microsoft.com/powershell/module/microsoft.powershell.management/checkpoint-computer')]
    }),
    OP('net-dns', {
      categoria: 'rede', risco: 'baixo', reversivel: true, persistente: true, exigeReinicio: false, exigeAdmin: true,
      windows: 'compat.windows', hardware: 'net-dns.hardware', estado: 'net-dns.estado',
      fontes: [FONTE('Set-DnsClientServerAddress (Microsoft Learn)', 'https://learn.microsoft.com/powershell/module/dnsclient/set-dnsclientserveraddress'),
        FONTE(() => t('catalogo.net-dns.fonte2'), 'https://developers.cloudflare.com/1.1.1.1/'),
        FONTE('Google Public DNS', 'https://developers.google.com/speed/public-dns')]
    }),
    OP('net-ipv4-prefer', {
      categoria: 'rede', risco: 'baixo', reversivel: true, persistente: true, exigeReinicio: true, exigeAdmin: true,
      windows: 'compat.windows', hardware: 'compat.qualquer', estado: 'estado.testado',
      fontes: [FONTE('Guidance for configuring IPv6 in Windows for advanced users (Microsoft Learn)', 'https://learn.microsoft.com/troubleshoot/windows-server/networking/configure-ipv6-in-windows')]
    }),
    OP('net-mtu', {
      categoria: 'rede', risco: 'baixo', reversivel: true, persistente: true, exigeReinicio: false, exigeAdmin: true,
      windows: 'compat.windows', hardware: 'net-dns.hardware', estado: 'estado.testado',
      fontes: [FONTE('Set-NetIPInterface (Microsoft Learn)', 'https://learn.microsoft.com/powershell/module/nettcpip/set-netipinterface')]
    }),
    OP('net-proxy-off', {
      categoria: 'rede', risco: 'baixo', reversivel: true, persistente: true, exigeReinicio: false, exigeAdmin: false,
      windows: 'compat.windows', hardware: 'compat.qualquer', estado: 'estado.testado',
      fontes: [FONTE(() => t('catalogo.net-proxy-off.fonte1'), 'https://support.microsoft.com/windows/use-a-proxy-server-in-windows-03096c53-0554-4ffe-b6ab-8b1deee8dae1')]
    }),
    OP('net-autodetect-off', {
      categoria: 'rede', risco: 'baixo', reversivel: true, persistente: true, exigeReinicio: false, exigeAdmin: false,
      windows: 'compat.windows', hardware: 'compat.qualquer', estado: 'estado.testado',
      fontes: [FONTE(() => t('catalogo.net-autodetect-off.fonte1'), 'https://support.microsoft.com/windows/use-a-proxy-server-in-windows-03096c53-0554-4ffe-b6ab-8b1deee8dae1')]
    }),
    OP('net-reset', {
      categoria: 'rede', risco: 'moderado', reversivel: false, persistente: true, exigeReinicio: true, exigeAdmin: true,
      windows: 'compat.windows', hardware: 'compat.qualquer', estado: 'estado.testado',
      fontes: [FONTE('netsh winsock (Microsoft Learn)', 'https://learn.microsoft.com/windows-server/administration/windows-commands/netsh-winsock')]
    }),
    OP('perf-log-users', {
      categoria: 'acesso', risco: 'baixo', reversivel: true, persistente: true, exigeReinicio: true, exigeAdmin: true,
      windows: 'perf-log-users.windows', hardware: 'compat.qualquer', estado: 'perf-log-users.estado',
      fontes: [FONTE('Add-LocalGroupMember (Microsoft Learn)', 'https://learn.microsoft.com/powershell/module/microsoft.powershell.localaccounts/add-localgroupmember'),
        FONTE(() => t('catalogo.perf-log-users.fonte2'), null, 'observada')]
    })
  ];

  const byId = new Map(entries.map((entry) => [entry.id, entry]));

  /** Campos obrigatórios ausentes ou vazios. */
  function missingFields(entry) {
    return REQUIRED.filter((field) => {
      const value = entry[field];
      if (field === 'reversivel' || field === 'persistente' || field === 'exigeReinicio' || field === 'exigeAdmin') return value === undefined;
      return value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);
    });
  }

  /** 27.12 a 27.14: consentimento por nível de risco. */
  function consentFor(risco) {
    const rank = RISK[risco];
    if (rank === undefined) return 'bloquear';
    if (rank >= RISK.critico) return 'bloquear';
    if (rank >= RISK.alto) return 'explicita-reforcada';
    if (rank >= RISK.moderado) return 'explicita';
    return 'confirmacao';
  }

  return {
    RISK, RISK_LABEL, REQUIRED,
    list: () => entries.slice(),
    get: (id) => byId.get(id) || null,
    missingFields, consentFor
  };
});
