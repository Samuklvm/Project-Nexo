/*
 * O laboratório no Linux (v0.11.21, itens 13 e 18): o registro no Diário do que a pessoa adotou além do perfil de
 * energia, e a volta dele. O processo principal faz a mudança e confere (electron/linux/ajustes-lab.cjs); aqui ficam só
 * os valores de antes e de depois, arquivo por arquivo.
 */
(function () {
  const t = (key, vars) => window.NexoI18n?.t(key, vars) ?? key;
  /** O começo do endereço → o nome que a pessoa viu no laboratório. */
  const NOMES = [['/sys/devices/system/cpu/', 'cpulinux'], ['/sys/block/', 'agendadordisco'], ['/sys/kernel/mm/lru_gen/', 'mglru'], ['/proc/sys/vm/page-cluster', 'pagecluster']];
  const nomeDe = (item) => {
    let id = NOMES.find(([comeco]) => String(item.arquivo).startsWith(comeco))?.[1];
    if (item.gamemode) id = 'gamemode';
    if (item.disco) id = 'zramtipo';
    return NexoLab.knob(id)?.label || item.arquivo;
  };
  const valor = (v) => (typeof v === 'boolean' ? t(v ? 'lab.espaco.ligado' : 'lab.espaco.desligado') : String(v));

  /** "Fila do disco: mq-deadline → none". Um processador com 16 núcleos muda 32 arquivos iguais: uma linha só. */
  function resumo(itens) {
    return window.NexoI18n.fmtList([...new Set(itens.filter((i) => i.antes !== i.depois).map((i) => `${nomeDe(i)}: ${valor(i.antes)} → ${valor(i.depois)}`))]);
  }

  function registrar(itens, authorization, ganhos) {
    Nexo.journal.record({ actionId: 'lab-linux', title: t('cortex.lab.linuxAjustesAdotados'), risk: 'moderado', reversible: true, riskSession: true, authorization, ganhos,
      before: { itens }, detail: `${resumo(itens)}. ${t(itens.some((i) => i.disco) ? 'cortex.lab.linuxValeAteReiniciar' : 'cortex.lab.linuxContinuaValendo')}` });
  }

  async function desfazer(entry) {
    const { itens } = entry.before;
    let feito = await desktopBridge.undoLab(itens, false);
    if (feito.mudou) {
      if (!await Nexo.confirm({ title: t('activity.reverterMesmoAssim'), body: t('cortex.diario.esseAjusteMudouNovoDepois'), confirmLabel: t('activity.reverter'), tone: 'danger' })) return false;
      feito = await desktopBridge.undoLab(itens, true);
    }
    return feito.ok;
  }

  Nexo.labLinux = { registrar, desfazer, resumo };
})();
