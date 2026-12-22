/* Mais recursos: completam todas as telas com folga nos dois sistemas, mais os que só existem no Linux. */
(function () {
  const { t: txt, tp: txp, fmtDate } = window.NexoI18n;
  const { add, helpers: H } = NexoFeatures;
  const HOUR = 3600e3;
  const DAY = 24 * HOUR;
  const facts = (c) => c.src('facts');
  const linux = 'linux';
  const startOfDay = (offset = 0) => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime() - offset * DAY; };
  const sizeOf = (key) => { try { return (localStorage.getItem(key) || '').length * 2; } catch { return 0; } };
  const evidence = (c) => Object.entries(c.lab.evidence || {});
  const versionsSeen = () => { try { const v = JSON.parse(localStorage.getItem('nexo-versions-seen') || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };

  add('home', () => [
    { id: 'semana-cpu', icon: 'chart', title: txt('recursos.processadorDiaDia'), compute: (c) => { const days = Array.from({ length: 7 }, (_, i) => H.avg(H.vals(c.hist.filter((s) => s.timestamp >= startOfDay(6 - i) && s.timestamp < startOfDay(5 - i)), 'cpu'))).filter(H.fin); if (days.length < 2) { return null; } return { value: H.nf(days[days.length - 1]), unit: txt('recursos.unidade.hoje'), detail: txt('recursos.mediaCadaUltimosDias', { days: days.length }), spark: days }; } }
  ]);

  add('analysis', () => [
    { id: 'gpu-hora-pesada', icon: 'gpu', title: txt('recursos.horaPlacaVideoMaisTrabalha'), empty: txt('recursos.aprendendo'), compute: (c) => { const g = c.brain?.habitGrid?.('gpu'); const cells = (g?.grid || []).flatMap((row, day) => row.map((v, hour) => ({ day, hour, v }))).filter((x) => H.fin(x.v)); if (cells.length < 6) { return null; } const [top] = cells.sort((a, b) => b.v - a.v); return { value: `${H.weekday(top.day)}, ${H.hour(top.hour)}`, text: true, detail: txt('recursos.gpuMediaProvavelmenteQuandoVoce', { valor: H.nf(top.v) }) }; } }
  ]);

  add('hardware', () => [
    { id: 'nucleo-ocupado', icon: 'cpu', title: txt('recursos.nucleoMaisOcupado'), empty: txt('recursos.semSensor'), compute: (c) => { const l = c.sensors().filter((s) => s.deviceType === 'Cpu' && s.type === 'Load' && /core/i.test(s.name) && !/total|max/i.test(s.name) && H.fin(s.value)); if (!l.length) { return null; } const [top] = l.sort((a, b) => b.value - a.value); return { value: H.nf(top.value), unit: '%', detail: `${top.name} · ${txp('recursos.nucleosLeitura2', l.length)}`, tone: H.tone(top.value, 90, 99) }; } },
    { id: 'temps-lidas', icon: 'temp', title: txt('recursos.temperaturasLidas'), empty: txt('recursos.semSensor'), compute: (c) => { const l = c.sensors().filter((s) => s.type === 'Temperature' && H.fin(s.value) && s.value > 5 && s.value < 125 && !/warning|critical|limit|threshold|shutdown|t\s*j\s*max/i.test(s.name)); if (!l.length) { return null; } const top = [...l].sort((a, b) => b.value - a.value); return { value: H.nf(l.length), detail: txt('recursos.sensoresTemperatura'), list: top.slice(0, 3).map((s) => [`${s.device.split(' ').slice(-2).join(' ')} · ${s.name}`, `${H.nf(s.value)} °C`]) }; } },
    { id: 'memoria-virtual', icon: 'mem', title: txt('recursos.memoriaVirtualUso'), empty: txt('recursos.semSensor'), compute: (c) => { const used = c.sensors().find((s) => s.deviceType === 'Memory' && s.type === 'Data' && /virtual memory used/i.test(s.name)); const free = c.sensors().find((s) => s.deviceType === 'Memory' && s.type === 'Data' && /virtual memory available/i.test(s.name)); if (!used) { return null; } return { value: H.bytes(used.value * 1024 ** 3), detail: free ? txt('recursos.aindaDisponiveisMemoriaArquivoPaginacao', { value: H.bytes(free.value * 1024 ** 3) }) : txt('recursos.memoriaArquivoPaginacao') }; } },
    { id: 'kernel', icon: 'leaf', title: txt('recursos.kernelLinux'), os: linux, needs: ['facts'], empty: txt('recursos.lendo'), compute: (c) => (facts(c)?.kernel ? { value: facts(c).kernel, text: true, detail: txt('recursos.kernelsMaisNovosTrazemDrivers') } : null) },
    { id: 'sessao-grafica', icon: 'screen', title: txt('recursos.sessaoGrafica'), os: linux, needs: ['facts'], empty: txt('recursos.lendo'), compute: (c) => { const s = facts(c)?.session; if (!s) { return null; } return { value: s === 'wayland' ? 'Wayland' : s === 'x11' ? 'X11' : s, text: true, detail: s === 'wayland' ? txt('recursos.nexoLeProgramaPrimeiroPlano') : txt('recursos.leituraCompletaProgramaPrimeiroPlano') }; } },
    { id: 'governador-hw', icon: 'bolt', title: txt('recursos.governadorFrequencia'), os: linux, needs: ['facts'], empty: txt('recursos.lendo'), compute: (c) => (facts(c)?.governor ? { value: facts(c).governor, text: true, detail: txt('recursos.politicaKernelSubirBaixarClock') } : null) }
  ]);

  add('maintenance', () => [
    { id: 'historico-guardado', icon: 'history', title: txt('recursos.historicoGuardado'), compute: (c) => (c.hist.length ? { value: H.dur(c.hist.length * 60), text: true, detail: txt('recursos.interfaceApagaSozinhoDepois7', { history: H.bytes(sizeOf(Nexo.keys.history)) }) } : null) },
    { id: 'sessoes-espaco', icon: 'game', title: txt('recursos.espacoSessoes'), compute: (c) => ({ value: H.bytes(sizeOf(Nexo.keys.sessions)), detail: txp('recursos.relatoriosLinhaTempoAte10', c.sessions.length) }) },
    { id: 'mais-cheia', icon: 'disk', title: txt('recursos.unidadeMaisCheia'), compute: (c) => { const [d] = [...(c.snap?.drives || [])].sort((a, b) => b.usedPercent - a.usedPercent); return d ? { value: H.nf(d.usedPercent), unit: '%', detail: d.name, bar: d.usedPercent / 100, tone: H.tone(d.usedPercent, 85, 95) } : null; } },
    { id: 'proxima-limpeza', icon: 'calendar', title: txt('recursos.proximaLimpezaAutomatica'), compute: () => { const on = readJSON(Nexo.keys.autoClean, false) === true; if (!on) { return { value: txt('recursos.desligada'), detail: txt('recursos.ligueOtimizarLimparTodaSemana') }; } const last = Number(localStorage.getItem(Nexo.keys.autoCleanLastRun)) || 0; const next = last + 7 * DAY; return { value: next <= Date.now() ? txt('recursos.proximaAbertura') : fmtDate(next, { weekday: 'long', day: '2-digit', month: '2-digit' }), text: true, detail: last ? txt('recursos.ultima4', { last: H.ago(last) }) : txt('recursos.aindaNaoRodou') }; } },
    { id: 'ultimo-boot', icon: 'rocket', title: txt('recursos.ultimoInicioSistema'), compute: (c) => { const up = c.snap?.uptimeSeconds; if (!H.fin(up)) { return null; } const at = Date.now() - up * 1000; return { value: fmtDate(at, { weekday: 'long', day: '2-digit', month: '2-digit' }), text: true, detail: txt('recursos.asHora', { hora: H.time(at) }) }; } },
    { id: 'medir-limpeza', icon: 'broom', title: txt('recursos.medirLimpar'), kind: 'acao', compute: () => { const t = Nexo.state.cleanupTotals; return t ? { value: H.bytes(t.bytes), detail: txt('recursos.arquivosSeguros', { fileCount: H.nf(t.fileCount) }) } : { value: txt('recursos.medir'), detail: txt('recursos.soMedeNadaApagadoSem2') }; }, action: { label: txt('recursos.medir'), run: async () => { await Nexo.scanCleanup?.(); } } },
    { id: 'linux-kernel-m', icon: 'leaf', title: txt('recursos.kernelUso'), os: linux, needs: ['facts'], empty: txt('recursos.lendo'), compute: (c) => (facts(c)?.kernel ? { value: facts(c).kernel, text: true, detail: txt('recursos.depoisAtualizarKernelReinicieUsar') } : null) }
  ]);

  const memFree = (c) => (c.snap?.memoryTotalBytes ? c.snap.memoryTotalBytes - c.snap.memoryUsedBytes : null);
  add('maintenance', () => [
    { id: 'carga-agora', icon: 'cpu', title: txt('recursos.cargaProcessadorAgora'), compute: (c) => { const v = H.vals(c.live, 'cpu'); if (!v.length) { return null; } return { value: H.nf(v[v.length - 1]), unit: '%', detail: txt('recursos.compararAntesDepoisAjuste'), spark: v.slice(-60), tone: H.tone(v[v.length - 1], 80, 95) }; } },
    { id: 'memoria-jogos', icon: 'mem', title: txt('recursos.memoriaLivreJogos'), compute: (c) => { const free = memFree(c); if (!H.fin(free)) { return null; } const gb = free / 1024 ** 3; return { value: H.bytes(free), detail: gb < 6 ? txt('recursos.jogosAtuaisPedem68') : txt('recursos.folgaBoaJogar'), tone: gb < 4 ? 'bad' : gb < 6 ? 'warn' : 'good' }; } },
    { id: 'espaco-atualizacoes', icon: 'disk', title: txt('recursos.espacoAtualizacoes'), compute: (c) => { const d = c.snap?.primaryDrive; if (!d?.sizeBytes) { return null; } const gb = d.freeBytes / 1024 ** 3; return { value: H.bytes(d.freeBytes), detail: gb < 30 ? txt('recursos.atualizacoesGrandesJogosSistemaPedem') : txt('recursos.cabeAtualizacaoGrande'), tone: gb < 15 ? 'bad' : gb < 30 ? 'warn' : 'good' }; } },
    { id: 'gpu-livre', icon: 'gpu', title: txt('recursos.placaVideoAgora'), empty: txt('recursos.semSensor'), compute: (c) => { const v = H.vals(c.live, 'gpu'); if (!v.length) { return null; } const now = v[v.length - 1]; return { value: H.nf(now), unit: '%', detail: now < 15 ? txt('recursos.ociosaNadaPesandoNela') : txt('recursos.algoEstaUsandoPlaca'), spark: v.slice(-60) }; } },
    { id: 'antes-depois', icon: 'target', title: txt('recursos.medirAntesDepois'), kind: 'acao', compute: () => ({ value: Nexo.sessions?.isRecording?.() ? txt('recursos.gravando') : txt('recursos.gravar'), text: true, detail: txt('recursos.graveSessaoAntesOutraDepois') }), action: { label: (c) => (Nexo.sessions?.isRecording?.() ? txt('recursos.parar') : txt('recursos.comecar')), run: async () => { if (Nexo.sessions.isRecording()) await Nexo.sessions.stop(); else await Nexo.sessions.start({}); } } },
    { id: 'linux-mangohud', icon: 'chart', title: 'MangoHud', os: linux, needs: ['facts'], empty: txt('recursos.lendo'), compute: (c) => { const f = facts(c); if (!f) { return null; } return { value: f.mangohud ? txt('recursos.instalado') : txt('recursos.naoInstalado'), detail: f.mangohud ? txt('recursos.medeFpsSessoes') : txt('recursos.instalePeloGerenciadorPacotesMedir'), tone: f.mangohud ? 'good' : 'warn' }; } },
    { id: 'linux-sessao', icon: 'screen', title: txt('recursos.waylandOuX11'), os: linux, needs: ['facts'], empty: txt('recursos.lendo'), compute: (c) => { const s = facts(c)?.session; return s ? { value: s === 'wayland' ? 'Wayland' : s === 'x11' ? 'X11' : s, text: true, detail: txt('recursos.jogosAntigosVezesRodamMelhor') } : null; } },
    { id: 'linux-ppd', icon: 'plug', title: txt('recursos.perfisEnergia'), os: linux, needs: ['facts'], empty: txt('recursos.lendo'), compute: (c) => { const f = facts(c); if (!f) { return null; } return { value: f.ppd ? (f.powerProfile || txt('recursos.disponivel2')) : txt('recursos.indisponivel'), text: true, detail: f.ppd ? txt('recursos.powerProfilesDaemonPresenteNexo') : txt('recursos.instalePowerProfilesDaemonTrocar'), tone: f.ppd ? 'good' : undefined }; } },
    { id: 'linux-kernel-o', icon: 'leaf', title: txt('recursos.versaoKernel'), os: linux, needs: ['facts'], empty: txt('recursos.lendo'), compute: (c) => (facts(c)?.kernel ? { value: facts(c).kernel, text: true, detail: txt('recursos.atualizarKernelCostumaTrazerGanhos') } : null) },
    { id: 'linux-opcao-fps', icon: 'copy', title: txt('recursos.opcaoLancamentoMangohud'), os: linux, kind: 'ferramenta', needs: ['fps'], empty: txt('recursos.lendo'), compute: (c) => { const o = c.src('fps')?.launchOption; return o ? { value: txt('recursos.pronta'), detail: txt('recursos.coleOpcoesLancamentoJogoSteam') } : null; }, action: { label: txt('recursos.copiar'), run: async (c) => ((await H.copy(c.src('fps').launchOption)) ? txt('recursos.opcaoCopiada') : txt('recursos.naoFoiPossivelCopiar')) } }
  ]);

  const withFps = (c) => c.sessions.filter((s) => H.fin(s.report?.fps?.avgFps));
  add('sessions', () => [
    { id: 'fps-geral', icon: 'chart', title: txt('recursos.fpsMedioTodasSessoes'), empty: txt('recursos.semFps'), compute: (c) => { const v = withFps(c).map((s) => s.report.fps.avgFps); return v.length ? { value: H.nf(H.avg(v)), unit: 'FPS', detail: txp('recursos.sessoesMedidas', v.length) } : null; } },
    { id: 'com-fps', icon: 'eye', title: txt('recursos.sessoesFpsMedido'), compute: (c) => (c.sessions.length ? { value: H.of(withFps(c).length, c.sessions.length), text: true, bar: withFps(c).length / c.sessions.length, detail: txt('recursos.medirFpsMostraQuemLimita') } : null) },
    { id: 'quadros', icon: 'layers', title: txt('recursos.quadrosAnalisados'), empty: txt('recursos.semFps'), compute: (c) => { const v = H.vals(withFps(c), (s) => s.report.fps.frames); return v.length ? { value: H.nf(H.sum(v)), detail: txt('recursos.quadrosTempoMedido') } : null; } }
  ]);

  add('library', () => [
    { id: 'loja-espaco', icon: 'disk', title: txt('recursos.lojaMaisOcupaEspaco'), needs: ['games'], compute: (c) => { const g = (c.src('games') || []).filter((x) => x.kind !== 'app' && x.installed !== false && x.sizeBytes > 0); if (!g.length) { return null; } const m = new Map(); for (const x of g) { m.set(x.sourceLabel || x.source, (m.get(x.sourceLabel || x.source) || 0) + x.sizeBytes); } const l = [...m.entries()].sort((a, b) => b[1] - a[1]); return { value: l[0][0], text: true, detail: H.bytes(l[0][1]), list: l.slice(1, 3).map(([k, v]) => [k, H.bytes(v)]) }; } }
  ]);

  add('atlas', () => [
    { id: 'acao-dia', icon: 'bolt', title: txt('recursos.algoNexoFazVoce'), compute: () => { const l = NexoAtlas.forPlatform(Nexo.platform).filter((i) => i.status === 'acao'); if (!l.length) { return null; } const i = l[(Math.floor(Date.now() / DAY) + 1) % l.length]; return { value: i.titulo, text: true, detail: i.resumo }; }, action: { label: txt('recursos.abrir'), run: () => { const l = NexoAtlas.forPlatform(Nexo.platform).filter((i) => i.status === 'acao'); Nexo.openAtlas?.(l[(Math.floor(Date.now() / DAY) + 1) % l.length]?.titulo); } } }
  ]);

  add('lab', () => [
    { id: 'medicoes', icon: 'chart', title: txt('recursos.medicoesGuardadas'), compute: (c) => ({ value: H.nf(H.sum(evidence(c).map(([, v]) => v?.n || 0))), detail: txt('recursos.cadaIdeiaMedidaMaisVez') }) },
    { id: 'ganho-medio', icon: 'trophy', title: txt('recursos.ganhoMedioVencedoras'), empty: txt('recursos.nenhumaAinda'), compute: (c) => { const v = evidence(c).filter(([, e]) => e?.wins > e?.losses && H.fin(e.mean)).map(([, e]) => e.mean); return v.length ? { value: H.signed(H.avg(v), 1), unit: '%', detail: txp('recursos.ideias', v.length), tone: 'good' } : null; } },
    { id: 'modos', icon: 'gear', title: txt('recursos.autonomoOuAssistido'), compute: (c) => { const r = c.lab.runs || []; if (!r.length) { return null; } const a = r.filter((x) => x.autonomy === 'autonomo').length; return { value: txp('recursos.autonomas', a), text: true, detail: txp('recursos.assistidasVoceAprovaCadaPasso', r.length - a) }; } },
    { id: 'sem-diferenca', icon: 'wave', title: txt('recursos.rodadasSemDiferenca'), compute: (c) => { const r = c.lab.runs || []; if (!r.length) { return null; } return { value: H.nf(r.filter((x) => x.verdict === 'sem-diferenca').length), detail: txt('recursos.tambemRespostaSeuPcAquilo') }; } },
    { id: 'nao-testadas', icon: 'star', title: txt('recursos.ideiasAindaNaoTestadas'), needs: ['labStatus'], empty: txt('recursos.lendo'), compute: (c) => { const s = c.src('labStatus')?.space || []; if (!s.length) { return null; } const tested = new Set(evidence(c).filter(([k, v]) => !k.startsWith('combo:') && v?.n > 0).map(([k]) => k.split(':')[0])); const left = s.filter((k) => !tested.has(k.id)).length; return { value: H.nf(left), detail: txt('recursos.proximaRodadaComecaElas', { total: s.length }) }; } },
    { id: 'carga-lab', icon: 'cpu', title: txt('recursos.processadorAgora'), compute: (c) => { const v = H.vals(c.live, 'cpu'); if (!v.length) { return null; } const now = v[v.length - 1]; return { value: H.nf(now), unit: '%', detail: now < 20 ? txt('recursos.quietoMedicoesConfiaveis') : txt('recursos.ocupadoMedicoesFicariamRuido'), tone: now < 20 ? 'good' : 'warn', spark: v.slice(-60) }; } },
    { id: 'perfil-linux', icon: 'plug', title: txt('recursos.perfisEnergia'), os: linux, needs: ['facts'], empty: txt('recursos.lendo'), compute: (c) => { const f = facts(c); if (!f) { return null; } return { value: f.ppd ? txt('recursos.disponiveis') : txt('recursos.indisponiveis'), detail: f.ppd ? txt('recursos.laboratorioAlternaEntreElesMede') : txt('recursos.semPowerProfilesDaemonLaboratorio'), tone: f.ppd ? 'good' : 'warn' }; } }
  ]);

  add('activity', () => [
    { id: 'primeiro', icon: 'calendar', title: txt('recursos.registroMaisAntigoGuardado'), compute: (c) => { const [a] = [...c.activity].sort((x, y) => x.timestamp - y.timestamp); return a ? { value: H.when(a.timestamp), text: true, detail: a.title } : null; } },
    { id: 'ultima-reversao', icon: 'history', title: txt('recursos.ultimaReversao'), compute: (c) => { const [r] = c.journal.filter((e) => e.status === 'reverted' && e.revertedAt).sort((a, b) => b.revertedAt - a.revertedAt); return r ? { value: r.title, text: true, detail: H.ago(r.revertedAt) } : { value: txt('recursos.nenhuma'), detail: txt('recursos.nadaFoiDesfeitoAinda') }; } },
    { id: 'semana-alteracoes', icon: 'bolt', title: txt('recursos.alteracoesNestaSemana'), compute: (c) => { const l = c.journal.filter((e) => e.at >= Date.now() - 7 * DAY); return { value: H.nf(l.length), list: l.slice(0, 3).map((e) => [e.title, H.ago(e.at)]) }; } }
  ]);

  add('settings', () => [
    { id: 'ceu-quantidade', icon: 'star', title: txt('recursos.quantidadeCeu'), kind: 'ferramenta', compute: () => { const d = Nexo.sky?.prefs?.().density; return d ? { value: { pouco: txt('recursos.pouco'), normal: txt('recursos.normal'), muito: txt('recursos.muito') }[d], text: true, detail: txt('recursos.estrelasVagalumes') } : null; }, action: { label: txt('recursos.proxima'), run: () => { const order = ['pouco', 'normal', 'muito']; const now = Nexo.sky.prefs().density; Nexo.sky.set({ density: order[(order.indexOf(now) + 1) % 3] }); } } }
  ]);

  const notes = () => window.NexoNovidades?.versions || [];
  add('settings', () => [
    { id: 'versao-anterior', icon: 'history', title: txt('recursos.versaoAnterior'), compute: () => { const v = versionsSeen(); return v.length >= 2 ? { value: v[v.length - 2].version, text: true, detail: txt('recursos.usadaAte', { at: H.when(v[v.length - 1].at) }) } : null; }, empty: txt('recursos.primeiraVersao') },
    { id: 'novidades-total', icon: 'spark', title: txt('recursos.novidadesAcumuladas'), compute: () => { const n = notes(); return n.length ? { value: H.nf(H.sum(n.map((v) => H.sum(v.sections.map((s) => s.items.length))))), detail: txp('recursos.itensNotasVersoes', n.length) } : null; } },
    { id: 'sistemas', icon: 'screen', title: txt('recursos.sistemasSuportados'), compute: () => ({ value: txt('recursos.windowsLinux'), text: true, detail: txt('recursos.windows101164Bits') }) }
  ]);
})();
