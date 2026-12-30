window.__nexoPlatform = /[?&]linux/.test(location.search) ? 'linux' : 'win32';
/* Ponte simulada: permite abrir a interface num navegador comum (dev/preview.html) sem o Electron.
   Gera uma semana de histórico fictício para mostrar gráficos, rotina e análise. Não entra no instalador.
   As partes 0.5.0 e Linux ficam em dev/mock-bridge/biblioteca.js; a análise profunda, em dev/mock-bridge/analise-profunda.js. */
(function () {
  const MIN = 60000;
  const now = Date.now();
  const seeded = (() => {
    let s = 11;
    return () => {
      s = (s * 16807) % 2147483647;
      return s / 2147483647;
    };
  })();
  const history = [];
  const brainSeed = NexoBrain.create();
  for (let i = 7 * 24 * 60; i > 0; i -= 1) {
    const t = now - i * MIN; const d = new Date(t); const h = d.getHours();
    let cpu = 10 + seeded() * 12; let mem = 48 + seeded() * 5; let culprit = null;
    if (h >= 20 && h < 23) { cpu = 55 + seeded() * 20; mem = 62 + seeded() * 4; }
    if (d.getDay() === 2 && h === 14 && d.getMinutes() < 22) { cpu = 94 + seeded() * 5; culprit = 'chrome'; }
    if (d.getDay() === 4 && h === 10 && d.getMinutes() < 16) { cpu = 92 + seeded() * 6; culprit = 'chrome'; }
    const disk = 78 + ((7 * 1440 - i) / 1440) * 1.3 + seeded() * 0.1;
    const temp = 48 + cpu * 0.35 + seeded() * 3;
    history.push([t, cpu, mem, disk, 6 + seeded() * 10, 40 + seeded() * 2, 44 + seeded() * 5, temp]);
    brainSeed.ingest({ t, cpu, mem, disk, gpu: null, temp, culprit });
  }
  localStorage.setItem('nexo-performance-history', JSON.stringify(history));
  localStorage.setItem('nexo-brain-v1', JSON.stringify(brainSeed.serialize()));

  const perfis = {};
  const pecasLinux = { profundo: { instalado: true, estado: 'desligado', motivo: null }, agendador: { disponivel: 'sim', programa: 'scx_lavd', estado: 'desligado', motivo: 'jogo-fechou', temJogo: false } };
  const plans = [{ guid: 'a', name: 'Equilibrado', active: true }, { guid: 'b', name: 'Alto desempenho', active: false }, { guid: 'c', name: 'Economia de energia', active: false }];
  // window.__leiturasParadas (scripts/visual-e2e.cjs): a foto não pode depender de quantas vezes a tela já perguntou.
  let tick = 0;
  const wave = (base, amp, speed) => (window.__leiturasParadas ? base : Math.max(1, Math.min(99, base + Math.sin(tick / speed) * amp + (Math.random() - 0.5) * 4)));
  const drives = [{ driveLetter: 'C', name: 'Windows (NVMe)', fileSystem: 'NTFS', sizeBytes: 953e9, usedBytes: 786e9, freeBytes: 167e9, usedPercent: 82 }, { driveLetter: 'D', name: 'Jogos', fileSystem: 'NTFS', sizeBytes: 1e12, usedBytes: 410e9, freeBytes: 590e9, usedPercent: 41 }];
  const sensors = { status: 'ready', collectedAt: Date.now(), sensorCount: 6, issues: [], devices: [
    { name: 'AMD Ryzen 7 5700X', type: 'Cpu', path: '/amdcpu/0', sensors: [
      { name: 'Core #1', type: 'Clock', value: 4620, min: 3400, max: 4650, unit: 'MHz', advanced: false },
      { name: 'CPU Package', type: 'Temperature', value: 61, min: 38, max: 79, unit: '°C', advanced: false },
      { name: 'CPU Total', type: 'Load', value: 18, min: 2, max: 100, unit: '%', advanced: false }] },
    { name: 'NVIDIA GeForce RTX 4060', type: 'GpuNvidia', path: '/gpu-nvidia/0', sensors: [
      { name: 'GPU Core', type: 'Load', value: window.__mockGameMode ? 97 : 9, min: 0, max: 98, unit: '%', advanced: false },
      { name: 'GPU Core', type: 'Temperature', value: 47, min: 33, max: 71, unit: '°C', advanced: false },
      { name: 'GPU Fan', type: 'Fan', value: 0, min: 0, max: 2100, unit: 'RPM', advanced: true }] }] };
  /*
   * Cortex na prévia: duas investigações de exemplo (uma provada, uma aguardando você), com hipóteses, testes,
   * provas, pensamentos e um instrumento que faltou. As frases saem do narrador de verdade (src/cortex/narrate.js).
   * ?profundo mostra o ritmo profundo; ?ia faz a primeira escolha recomendar "ligado".
   */
  const cortexMock = (() => {
    const say = (step) => (window.NexoNarrate ? window.NexoNarrate.say(step) : '');
    const DAY = 86400000;
    const deep = /[?&]profundo/.test(location.search);
    const ia = /[?&]ia\b/.test(location.search);
    const listeners = new Set();
    const emit = (payload) => listeners.forEach((cb) => { try { cb(payload); } catch (error) { console.error(error); } });
    const solo = { servico: true, liberado: false };
    const settings = { permission: ia ? 'sozinho' : 'observar', maxRisk: 'baixo', chosen: false, recommended: ia ? 'sozinho' : 'observar', iaLocal: ia, extremo: { on: false, modo: 'botao' },
      semInterrupcoes: { on: false, desde: null, ultimo: /[?&]resumo\b/.test(location.search) ? { desde: Date.now() - 2.5 * 3600e3, ate: Date.now() - 60e3 } : null } };
    let testando = null;
    let jornalLido = false;
    const jornalDemo = { at: now - 10 * 60000, desde: now - 9 * 3600e3, ate: now - 10 * 60000, lido: false, passo: 'Medir de novo o ajuste Plano de energia equilibrado', pontos: [
      { tipo: 'causa', texto: 'Achei a causa de “Processador quente”: o plano de energia mantém o clock no máximo mesmo com o PC parado.' },
      { tipo: 'consolidado', texto: 'Subiu nesta semana: uso da memória, de 50% para 61% num dia comum.' },
      { tipo: 'testes', texto: 'Fiz 3 testes com o PC parado.' }] };
    let mockInvites = [{ id: "inv:7", tipo: "teste", inv: 7, objetivo: "Descobrir a causa de “Processador quente”.", alvo: "Plano de energia equilibrado", duracao: "cerca de 10 minutos", alteracoes: "Muda “Plano de energia equilibrado” só durante o teste.", volta: "Volta ao original no fim, mesmo se der errado (fica no Diário de alterações).", risco: "baixo" }];
    let ativosHoje = 1;
    const t1 = now - 3 * DAY - 5 * 3600e3;
    const t2 = now - 26 * 3600e3;
    const H = (cause, symptom, prior, source = 'mapa') => ({ key: `${cause}>${symptom}`, cause, symptom, source, prior, via: source === 'mapa' ? [`${cause}>${symptom}`] : [] });
    const thought = (at, step) => ({ at, get text() { return say(step); }, type: step.type }); // na hora de mostrar: os textos carregam depois da ponte
    const inv1 = {
      inv: 1, at: t1, symptom: 'clock_queda', status: 'concluida',
      anomaly: { kind: 'lentidao', symptom: 'clock_queda', at: t1, window: { from: t1 - 12 * MIN, to: t1 }, data: { culprit: null } },
      hipoteses: [H('temp_cpu', 'clock_queda', 0.42), H('programa_pesado', 'clock_queda', 0.2), H('rotina', 'clock_queda', 0.18, 'rotina'), { ...H('desconhecida', 'clock_queda', 0.1, 'desconhecida') }],
      crenca: { 'temp_cpu>clock_queda': 0.86, 'programa_pesado>clock_queda': 0.03, 'rotina>clock_queda': 0.06, 'desconhecida>clock_queda': 0.05 },
      experimentos: [
        { id: 11, at: t1 + 2 * MIN, action: { type: 'lembrar', target: 'temp_cpu' }, status: 'feito', outcome: { action: 'lembrar', target: 'temp_cpu', observed: 'antes', significant: true } },
        { id: 12, at: t1 + 3 * MIN, action: { type: 'lembrar', target: 'programa_pesado' }, status: 'feito', outcome: { action: 'lembrar', target: 'programa_pesado', observed: 'ausente', significant: true } },
        { id: 13, at: t1 + 4 * MIN, action: { type: 'esperar', target: 'clock_queda' }, status: 'esperando' },
        { id: 14, at: t1 + 22 * 3600e3, action: { type: 'esperar', target: 'clock_queda' }, status: 'feito', outcome: { action: 'esperar', target: 'clock_queda', observed: 'sobe', significant: false } },
        { id: 15, at: t1 + 30 * 3600e3, action: { type: 'medir', target: 'bench:single' }, status: 'feito', outcome: { action: 'medir', target: 'bench:single', observed: 'desce', significant: true } }
      ],
      provas: [
        { id: 21, at: t1 + 2 * MIN, ref: 11, outcome: { action: 'lembrar', target: 'temp_cpu', observed: 'antes', significant: true }, anomaly: { kind: 'lentidao', symptom: 'temp_cpu', window: { from: t1 - 12 * MIN, to: t1 }, data: { value: 91, culprit: null } } },
        { id: 22, at: t1 + 22 * 3600e3, ref: 14, outcome: { action: 'esperar', target: 'clock_queda', observed: 'sobe', significant: false }, anomaly: { kind: 'lentidao', symptom: 'clock_queda', window: { from: t1 + 22 * 3600e3 - 9 * MIN, to: t1 + 22 * 3600e3 }, data: { culprit: 'Render.exe' } } },
        { id: 23, at: t1 + 30 * 3600e3, ref: 15, outcome: { action: 'medir', target: 'bench:single', observed: 'desce', significant: true } }
      ],
      pedidos: [],
      necessidade: null,
      conclusao: { verdict: { status: 'apoiada', winner: 'temp_cpu>clock_queda', refuted: ['programa_pesado>clock_queda'] }, missing: [] }
    };
    inv1.pensamentos = [
      thought(t1, { type: 'notei', signal: 'clock_queda' }),
      thought(t1 + MIN, { type: 'suspeito', hypothesis: inv1.hipoteses[0], belief: 0.42 }),
      thought(t1 + MIN, { type: 'suspeito', hypothesis: inv1.hipoteses[1], belief: 0.2 }),
      thought(t1 + MIN, { type: 'suspeito', hypothesis: inv1.hipoteses[2], belief: 0.18 }),
      thought(t1 + 2 * MIN, { type: 'plano', prediction: { action: 'lembrar', target: 'temp_cpu', expect: 'antes' } }),
      thought(t1 + 2 * MIN, { type: 'resultado', outcome: inv1.experimentos[0].outcome, prediction: { expect: 'antes' } }),
      thought(t1 + 3 * MIN, { type: 'resultado', outcome: inv1.experimentos[1].outcome, prediction: { expect: 'presente' } }),
      thought(t1 + 4 * MIN, { type: 'plano', prediction: { action: 'esperar', target: 'clock_queda', expect: 'sobe' } }),
      thought(t1 + 22 * 3600e3, { type: 'resultado', outcome: inv1.experimentos[3].outcome, prediction: { expect: 'sobe' } }),
      thought(t1 + 29 * 3600e3, { type: 'ritmo', state: 'profundo', reason: 'o PC ficou parado e sem jogo' }),
      thought(t1 + 29.5 * 3600e3, { type: 'plano', prediction: { action: 'medir', target: 'bench:single', expect: 'desce' } }),
      thought(t1 + 30 * 3600e3, { type: 'resultado', outcome: inv1.experimentos[4].outcome, prediction: { expect: 'desce' } }),
      thought(t1 + 30 * 3600e3, { type: 'conclusao', verdict: inv1.conclusao.verdict })
    ];
    const inv2 = {
      inv: 2, at: t2, symptom: 'travadas', status: 'aguardando',
      anomaly: { kind: 'sessao', symptom: 'travadas', at: t2, window: { from: t2 - 48 * MIN, to: t2 }, data: { session: 's-12', verdict: 'gargalo' } },
      hipoteses: [H('disk', 'travadas', 0.3), H('page_faults', 'travadas', 0.28), H('cpu', 'travadas', 0.2), H('rotina', 'travadas', 0.12, 'rotina'), H('desconhecida', 'travadas', 0.1, 'desconhecida')],
      crenca: { 'disk>travadas': 0.41, 'page_faults>travadas': 0.33, 'cpu>travadas': 0.04, 'rotina>travadas': 0.12, 'desconhecida>travadas': 0.1 },
      experimentos: [
        { id: 31, at: t2 + 3 * MIN, action: { type: 'lembrar', target: 'disk' }, status: 'feito', outcome: { action: 'lembrar', target: 'disk', observed: 'presente', significant: false } },
        { id: 32, at: t2 + 4 * MIN, action: { type: 'lembrar', target: 'page_faults' }, status: 'feito', outcome: { action: 'lembrar', target: 'page_faults', observed: 'presente', significant: false } },
        { id: 33, at: t2 + 5 * MIN, action: { type: 'lembrar', target: 'cpu' }, status: 'feito', outcome: { action: 'lembrar', target: 'cpu', observed: 'ausente', significant: true } },
        { id: 34, at: t2 + 9 * 3600e3, action: { type: 'medir', target: 'bench:disk' }, status: 'invalido', detail: 'sem-referencia' }
      ],
      provas: [
        { id: 41, at: t2 + 3 * MIN, ref: 31, outcome: { action: 'lembrar', target: 'disk', observed: 'presente', significant: false }, anomaly: { kind: 'sessao', symptom: 'travadas', window: { from: t2 - 48 * MIN, to: t2 }, data: { session: 's-12' } } },
        { id: 42, at: t2 + 6 * 3600e3, kind: 'repeticao', anomaly: { kind: 'sessao', symptom: 'travadas', window: { from: t2 + 6 * 3600e3 - 35 * MIN, to: t2 + 6 * 3600e3 }, data: { session: 's-13' } } }
      ],
      pedidos: [{ id: 51, at: t2 + 10 * 3600e3, ref: null, action: { type: 'intervir', target: 'ajuste:aspm' }, status: 'pendente' }],
      necessidade: { goal: 'separar', between: ['disk>travadas', 'page_faults>travadas'], reason: 'as duas aparecem juntas nas travadas e nada do que eu já vi separa uma da outra', missing: ['disk'], outside: false },
      conclusao: null
    };
    inv2.pensamentos = [
      thought(t2, { type: 'notei', signal: 'travadas' }),
      thought(t2 + MIN, { type: 'suspeito', hypothesis: inv2.hipoteses[0], belief: 0.3 }),
      thought(t2 + MIN, { type: 'suspeito', hypothesis: inv2.hipoteses[1], belief: 0.28 }),
      thought(t2 + 3 * MIN, { type: 'resultado', outcome: inv2.experimentos[0].outcome, prediction: { expect: 'presente' } }),
      thought(t2 + 5 * MIN, { type: 'resultado', outcome: inv2.experimentos[2].outcome, prediction: { expect: 'presente' } }),
      thought(t2 + 6 * 3600e3, { type: 'notei', signal: 'travadas' }),
      thought(t2 + 9 * 3600e3, { type: 'resultado', outcome: { action: 'medir', target: 'bench:disk', observed: 'sem-referencia' } }),
      thought(t2 + 9.5 * 3600e3, { type: 'necessidade', signal: 'disk', reason: inv2.necessidade.reason }),
      thought(t2 + 10 * 3600e3, { type: 'pedido', text: 'deixe eu testar o gerenciamento de energia do link PCI Express com o PC parado', minutes: 6 })
    ];
    const all = [inv2, inv1];
    const head = (d) => ({ inv: d.inv, at: d.at, symptom: d.symptom, kind: d.anomaly.kind, status: d.status, ...(d.conclusao ? { verdict: d.conclusao.verdict } : {}),
      ...(d.status === 'aguardando' ? { pedido: d.pedidos.find((p) => p.status === 'pendente')?.action } : {}), pensamento: d.pensamentos[d.pensamentos.length - 1]?.text || null });
    const answer = (inv, yes) => {
      const d = all.find((x) => x.inv === Number(inv));
      const ask = d?.pedidos.find((p) => p.status === 'pendente' && !d.pedidos.some((r) => r.ref === p.id));
      if (!ask) return { ok: false };
      d.pedidos.push({ id: Date.now(), at: Date.now(), ref: ask.id, action: ask.action, status: yes ? 'aprovado' : 'negado' });
      d.status = 'aberta';
      d.pensamentos.push(yes
        ? thought(Date.now(), { type: 'plano', prediction: { action: 'intervir', target: ask.action.target, expect: 'sobe' } })
        : thought(Date.now(), { type: 'necessidade', signal: 'disk', reason: 'sem esse teste, sigo só com o que dá para ver no histórico' }));
      if (yes) { testando = 'intervir'; ativosHoje += 1; setTimeout(() => { testando = null; emit({ inv: d.inv }); }, 6000); }
      setTimeout(() => emit({ inv: d.inv }), 50);
      return { ok: true };
    };
    const RISKS = ['baixo', 'moderado', 'alto'];
    // Sessões da memória do Cortex (30, em páginas de 12; as 6 mais antigas são de antes da memória completa).
    const GAMES = ['Aurora Drift', 'Neon Tide', null, 'Aurora Drift', 'Lumen Vale'];
    const MOCK_SESSIONS = Array.from({ length: 30 }, (_, n) => {
      const game = GAMES[n % GAMES.length];
      const at = now - (n * 1.7 + 0.2) * 86400e3;
      const durationS = 1800 + (n % 5) * 900;
      return { n, id: `mock-s${n}`, at, name: game || 'Render da tarde', game, startedAt: at - durationS * 1000, endedAt: at, durationS, profile: game ? 'jogos' : 'pesado', auto: n % 2 === 0, fpsAvg: game ? 88 + (n % 7) : null,
        conclusion: n > 23 ? '' : game ? (n % 3 ? 'Os quadros variaram bastante.' : 'A placa de vídeo ficou no limite.') : 'O processador ficou saturado.',
        findings: n > 23 ? [] : game ? [{ title: n % 3 ? 'Os quadros variaram bastante' : 'A placa de vídeo ficou no limite', severity: 'warn' }] : [{ title: 'O processador ficou saturado', severity: 'bad' }], verdict: game ? 'gpu' : 'cpu-total', hasResumo: n <= 23, migrada: n > 20 };
    });
    // Para as capturas: window.__cortexMockAsk('saude') troca o pedido aberto por uma manutenção que pede administrador.
    window.__cortexMockAsk = (kind) => {
      toolAsk = kind === 'saude' ? { id: 902, at: now - 10 * 60000, action: { type: 'manutencao', target: 'otimizar-unidade:C', skill: 'otimizar-unidade', drive: 'C', needsAdmin: true }, text: 'Quero otimizar a unidade C: (TRIM no SSD, desfragmentação no HD), como o Windows faz. Ela pede permissão de administrador, então só faço com você aqui: o Windows vai perguntar.' } : null;
      emit({ instrumento: { id: 902 } });
    };
    // Pedido de instrumento (fora das investigações): o Cortex quer fazer a verificação completa com o PC parado.
    let toolAsk = { id: 901, at: now - 40 * 60000, action: { type: 'analise', target: 'analise-profunda' }, text: 'Quero fazer a verificação completa do PC (cerca de 10 minutos de testes pesados) na próxima vez que ele ficar parado e sem jogo. Ela só mede, não muda nada, e eu paro na hora se você voltar.' };
    // Vistas da memória do Cortex (lentidões de 14 dias, quem mais atrapalha, rotina de 28 dias e observações).
    const habitOf = (base) => {
      const grid = Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) => (h < 7 && d % 3 ? null : base + 30 * Math.max(0, Math.sin(((h - 8) / 24) * Math.PI * 2)) + (d === 6 && h >= 19 && h <= 22 ? 30 : 0))));
      return { grid, max: base + 60, coverage: 86 };
    };
    const views = {
      learning: { days: 10, coverage: 86, episodes: 6, culprits: 3 },
      episodes: [
        { kind: 'cpu', start: now - 26 * 3600e3, end: now - 25.6 * 3600e3, peak: 98, minutes: 24, culprit: 'MsMpEng' },
        { kind: 'memory', start: now - 3.2 * 86400e3, end: now - 3.1 * 86400e3, peak: 93, minutes: 14, culprit: 'chrome' },
        { kind: 'thermal', start: now - 6 * 86400e3, end: now - 5.98 * 86400e3, peak: 91, minutes: 9, culprit: null }
      ],
      ledger: [{ name: 'MsMpEng', events: 3, minutes: 61 }, { name: 'chrome', events: 2, minutes: 30 }, { name: 'OneDrive', events: 1, minutes: 8 }],
      habit: { cpu: habitOf(18), mem: habitOf(42) },
      insights: [{ category: 'cortex-culpado', severity: 'warn', confidence: 70, title: 'MsMpEng aparece nas lentidões que o Cortex guardou', summary: 'Na memória do Cortex, este programa estava em primeiro plano quando o processador ou a memória pesaram. Ele vira uma pista nas investigações de lentidão.', evidence: ['3 lentidões nos últimos 30 dias, somando 61 min.'], actions: [{ type: 'task-manager', label: 'Ver processos' }] }]
    };
    return {
      cortexViews: async () => JSON.parse(JSON.stringify(views)),
      // Propostas: o plano do otimizador com a evidência do Cortex (uma provada no lab, uma aplicada, uma esperando teste).
      cortexProposals: async () => ({ at: now - 3 * 3600e3, permission: settings.permission, items: [
        { id: 'energia-laboratorio', title: 'Laboratório: 5 ajustes de energia medidos neste PC', category: 'energia', method: 'medir', risk: 'moderado', status: 'provada', proved: ['Preferência de desempenho energético (EPP)'], untested: 3, testable: true, willTest: false,
          evidence: ['EPP, turbo, piso e resposta a picos: o ponto ideal muda de processador para processador.', 'Testei “Preferência de desempenho energético (EPP)” com o PC parado: melhorou (+4,2%). Voltou ao original no fim.', 'Testei “Estado mínimo do processador” com o PC parado: não mudou além do ruído. Voltou ao original no fim.'] },
        { id: 'inicio-onedrive', title: 'Adiar o atualizador do OneDrive no início', category: 'inicio', method: 'aplicar', risk: 'baixo', status: 'proposta', testable: false, willTest: false,
          evidence: ['Abre com o sistema e sincroniza por trás logo depois de ligar.', 'A verificação completa achou programas demais abrindo com o sistema.', 'OneDrive esteve em 1 lentidão guardada nos últimos 30 dias.'] },
        { id: 'raiox-gamedvr', title: 'Desligar a gravação em segundo plano', category: 'windows', method: 'aplicar', risk: 'baixo', status: 'aplicada', testable: false, willTest: false,
          evidence: ['Grava os últimos minutos do jogo o tempo todo, mesmo sem você pedir.', 'Você aplicou pelo plano (fica no Diário de alterações, com volta).'] }
      ] }),
      // Descobertas da IA na internet (0.11.14): uma testada, uma na fila, uma que só a internet conhece e uma ideia para a Forja.
      cortexDiscoveries: async () => ({ at: now - 5 * 3600e3, tried: now - 5 * 3600e3, ativo: true, items: [
        { key: 'ajuste:mincores', titulo: 'Desligar o estacionamento de núcleos em jogos', porque: 'Várias respostas contam que núcleos “dormindo” atrasam a resposta em jogos com picos de carga.', fonte: 'https://superuser.com/q/1745210', at: now - 5 * 3600e3, ajuste: 'mincores', label: 'Mínimo de núcleos não estacionados', risco: 'baixo', status: 'testado', verdict: 'melhorou', delta: 2.7 },
        { key: 'ajuste:perfcheck', titulo: 'Checar o desempenho com mais frequência', porque: 'Um intervalo menor faz o processador subir de frequência mais rápido quando o jogo pede.', fonte: 'https://learn.microsoft.com/en-us/windows-hardware/customize/power-settings/options-for-perf-state-engine-perfchecktime', at: now - 5 * 3600e3, ajuste: 'perfcheck', label: 'Intervalo de checagem de desempenho', risco: 'baixo', status: 'na-fila', verdict: null, delta: null },
        { key: 'ajuste:boostmode', titulo: 'Trocar o modo de turbo para “agressivo”', porque: 'Em processadores parecidos com o seu, o modo agressivo segura o turbo por mais tempo.', fonte: 'https://superuser.com/q/1543902', at: now - 5 * 3600e3, ajuste: 'boostmode', label: 'Modo de aceleração (boost)', risco: 'moderado', status: 'so-internet', verdict: null, delta: null },
        { key: 'ideia:shader cache maior', titulo: 'Aumentar o cache de shaders do driver de vídeo', porque: 'Menos travadinhas na primeira vez que um efeito aparece no jogo.', como: 'Aumentar o tamanho do cache de shaders no painel do driver de vídeo e medir os travamentos nas primeiras partidas.', fonte: 'https://www.nvidia.com/en-us/drivers/details/123456/', at: now - 5 * 3600e3, ajuste: null, label: null, risco: null, status: 'ideia', verdict: null, delta: null }
      ] }),
      cortexOpenFonte: async () => ({ ok: true }),
      // Teste com reinício preparado pelo Cortex (0.11.15): serviços, com a guarda pré-voo conferida.
      cortexRebootPlan: async () => ({ ativo: true, plan: { group: 'servicos', label: 'Serviços do Windows', changes: [
        { id: 'svc-mapsbroker', label: 'Gerenciador de mapas baixados', before: [2], after: [3], beforeLabel: 'Automático (padrão)', afterLabel: 'Manual (abre só quando algum programa pede)', reboot: 'reiniciar', admin: true, risk: 'baixo' },
        { id: 'svc-retaildemo', label: 'Modo de demonstração de loja', before: [2], after: [3], beforeLabel: 'Automático', afterLabel: 'Manual (abre só quando algum programa pede)', reboot: 'reiniciar', admin: true, risk: 'baixo' }
      ] }, guard: { ok: true, bitlocker: 'ativo', secureBoot: 'ativo', bcd: 'nunca-gravado', motivo: 'BitLocker ou Secure Boot ativos: o teste só troca ajustes do registro e de serviços, nunca o boot.' } }),
      cortexQuick: async () => ({ ok: true, curiosidades: [] }),
      /* ---------- Salas da fase 1 (Sessões, Laboratório e Saúde) com dados de exemplo ---------- */
      cortexSessionsPage: async ({ before = null, limit = 12 } = {}) => {
        const start = before ? MOCK_SESSIONS.findIndex((s) => s.at === before.at) + 1 : 0;
        const items = MOCK_SESSIONS.slice(start, start + limit);
        const last = items[items.length - 1];
        return { items: JSON.parse(JSON.stringify(items)), next: start + limit < MOCK_SESSIONS.length && last ? { at: last.at, id: last.n } : null, total: MOCK_SESSIONS.length };
      },
      cortexSessionGet: async (id) => {
        const card = MOCK_SESSIONS.find((s) => s.id === id);
        if (!card) return null;
        const old = card.n > 20;
        const resumo = card.hasResumo ? { ...card, report: { meta: { durationS: card.durationS, hasFps: true, hasGpuSensor: true }, summary: { cpu: { avg: 38, max: 92 }, gpu: { avg: 86, max: 99 } }, game: card.game ? { name: card.game } : null,
          foreground: [{ name: `${(card.game || 'programa').replace(/\s/g, '')}.exe`, seconds: card.durationS - 60, isGame: Boolean(card.game) }], background: { cpu: { name: 'MsMpEng.exe', avg: 9, presence: 0.4 } },
          findings: card.findings.map((f) => ({ ...f, id: 'x', detail: 'O 1% baixo ficou bem abaixo da média, o que o olho percebe como engasgos mesmo com FPS médio alto.', evidence: ['FPS médio 92; 1% baixo 51; 0,1% baixo 33.', '14 quadro(s) lento(s).'], limits: [], confidence: 76 })),
          fps: { avgFps: card.fpsAvg, p1LowFps: 51, p01LowFps: 33, frameMs: { p50: 10.6, p99: 24 }, stutterCount: 14, frames: 200000 }, overhead: { cpuAvg: 0.7, cpuMax: 1.8, memMB: 190, note: 'Inclui o Nexo, a sonda e o serviço WMI que responde a ela.' }, conclusion: card.conclusion, limits: 'Medições de sistema a 1 Hz e FPS do programa escolhido.' } } : null;
        const timeline = old ? [] : Array.from({ length: 240 }, (_, k) => ({ s: k * 10, cpu: 30 + 20 * Math.sin(k / 9), maxCore: 60 + 25 * Math.sin(k / 7), mem: 52, gpu: 80 + 15 * Math.sin(k / 11), temp: 70, fps: 90 }));
        return { card: { ...card }, resumo, timeline, fpsSeries: old ? [] : Array.from({ length: 400 }, (_, k) => 90 + 12 * Math.sin(k / 13)), serieGone: old,
          fluidez: old ? null : { indice: 78, trocas: [{ s: 1210, antes: 7.1, depois: 9.8, durou: 900 }], engasgos: { s: 1325, antes: 1.3, depois: 3.6 }, distancia: { sessoes: 6, ms: 2.4, pct: 23, parte: 'forma', peso: 0.8, pior: true, pctMedia: 3 },
            mudanca: { titulo: 'Plano de energia: máximo desempenho', em: now - 5 * 86400e3, antes: 4, depois: 5, linhas: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.99, 0.999].map((p, k) => ({ p, pct: k < 8 ? -0.3 : -4 * (k - 6), de: -5 * k, ate: k < 8 ? 4 : -1, certo: k > 7 })),
              controle: { jogo: 'Hades II', linhas: [{ p: 0.5, pct: -6, de: -9, ate: -3, certo: true }] } } } };
      },
      cortexMigrateSessions: async () => ({ ok: true, migrated: 0 }),
      cortexLabMemory: async () => ({ ok: true, evidence: { 'perfepp=20': { n: 3, mean: 4.2, wins: 3, losses: 0, guards: 0 }, 'minstate=100': { n: 2, mean: 0.4, wins: 0, losses: 0, guards: 0 }, 'idledisable=1': { n: 1, mean: 0, wins: 0, losses: 0, guards: 1 } }, tabu: ['idledisable=1'],
        runs: [{ at: now - 2 * 86400e3, headline: 'Ganho real confirmado: +4,2%', verdict: 'melhorou', arms: 8, combos: 2, autonomy: 'assistido', adopted: false, origem: 'pessoa' }, { at: now - 9 * 86400e3, recomeco: true },
          { at: now - 12 * 86400e3, headline: 'Nada mudou acima do ruído neste PC', verdict: 'sem-diferenca', arms: 8, combos: 2, autonomy: 'assistido', adopted: false, origem: 'migrada' }], totalRuns: 18 }),
      cortexMigrateLab: async () => ({ ok: true, migrated: 0 }),
      cortexLabRestart: async () => ({ ok: true }),
      cortexHealth: async () => ({ permission: settings.permission, needsAdmin: true, ativo: true,
        items: [{ at: now - 3 * 86400e3, skill: 'sfc', target: null, origem: 'pessoa', ok: true, code: 0, resumo: 'A Proteção de Recursos do Windows não encontrou nenhuma violação de integridade.' },
          { at: now - 9 * 86400e3, skill: 'otimizar-unidade', target: 'C', origem: 'pessoa', ok: true, code: 0, resumo: 'concluída' },
          { at: now - 10 * 86400e3, skill: 'otimizar-unidade', target: 'D', origem: 'pessoa', ok: false, declined: true, resumo: 'Você recusou a permissão do Windows; nada foi feito.' }],
        next: [{ skill: 'otimizar-unidade', target: 'C', at: now - 2 * 86400e3, due: true, why: 'faz mais de uma semana que esta unidade não é otimizada' }, { skill: 'otimizar-unidade', target: 'D', at: now + 4 * 86400e3, due: false, why: '' }, { skill: 'sfc', target: null, at: now + 27 * 86400e3, due: false, why: '' }] }),
      // Imunidade (fase 3): um SSD com 512 bytes de saúde de verdade (formato NVMe), uma tela azul de vídeo e um WHEA.
      imunidadeScan: async () => {
        const log = new Array(512).fill(0);
        const put = (o, v, n) => { for (let i = 0; i < n; i++) { log[o + i] = v % 256; v = Math.floor(v / 256); } };
        log[0] = 0; put(1, 312, 2); log[3] = 100; log[4] = 10; log[5] = 23;
        put(32, 41000000, 8); put(48, 52000000, 8); put(112, 1460, 8); put(128, 6120, 8); put(144, 61, 8); put(160, 0, 8); put(200, 318, 2);
        const hex = log.map((b) => b.toString(16).padStart(2, '0')).join('');
        const I = window.NexoImunidade;
        return { at: Date.now(), platform: 'win32', admin: true,
          nvme: [{ id: 'sdemo', nome: 'Samsung SSD 980 PRO 1TB', log: I ? I.nvmeLog(hex.match(/../g).map((h) => parseInt(h, 16))) : null, historico: [{ at: now - 60 * 86400e3, used: 19, tb: 24.4 }, { at: now - 30 * 86400e3, used: 21, tb: 25.5 }], err: null }],
          baterias: [{ saude: 0.74, ciclos: 412, quimica: 'LiP', temp: 34, paraEm: 80, estado: null }],
          dumps: [{ arquivo: '120826-9015-01.dmp', at: now - 2 * 86400e3, bugcheck: 0x116, modulos: [{ nome: 'nvlddmkm.sys', hits: 9 }, { nome: 'dxgkrnl.sys', hits: 4 }], quando: now - 2 * 86400e3 - 90000, antes: { cpuTemp: 71, temp: 84, mem: 62, travadas: 2, driver: 'nvlddmkm.sys' } },
            { arquivo: '112926-8031-01.dmp', at: now - 11 * 86400e3, bugcheck: 0x116, modulos: [{ nome: 'nvlddmkm.sys', hits: 6 }] }],
          eventos: { whea: [{ at: now - 20 * 86400e3, id: 19 }], tdr: [{ at: now - 2 * 86400e3 - 60000, driver: 'nvlddmkm' }], firmware37: 0 },
          drivers: { platform: 'win32', comLista: true, drivers: [{ nome: 'PawnIO.sys', status: 'Valid', assinante: 'namazso' }, { nome: 'nvlddmkm.sys', status: 'Valid', assinante: 'NVIDIA' }, { nome: 'WinRing0x64.sys', status: 'Valid', assinante: 'Noriyuki MIYAZAKI', perigo: { driver: 'winring0.sys', malicioso: false } }],
            hvci: { configured: true, running: true, emulado: false }, blocklist: true, certPadding: null, pawnio: { presente: true, assinado: true } },
          gpus: [{ name: 'NVIDIA GeForce RTX 4070', ver: '32.0.15.6614' }], driverMudouEm: now - 3 * 86400e3, aberturasDesde: 2, conexao: [{ modelo: 'NVIDIA GeForce RTX 4070', melhor: { gen: 4, largura: 16 }, agora: { gen: 4, largura: 8 } }],
          shaders: [{ id: 'd3d', nome: 'DirectX (D3DSCache)', bytes: 1.3e9, arquivos: 812 }, { id: 'nv-dx', nome: 'NVIDIA DXCache', bytes: 2.4e9, arquivos: 1900 }], discoLivreGB: 182,
          windowsUpdate: { tarefas: [{ nome: 'Schedule Scan', proxima: Date.now() + 38 * 60000 }], servicing: { reinicioPendente: true, trabalhando: false }, waketimers: 1, pausadoAte: null, nexoPausou: false, trabalhos: [], acordam: 2,
            historico: { cbs: [], eventos: [2, 9, 16, 23].map((d) => ({ at: now - d * 86400e3, tipo: 'falhou', chave: 'KB5034441', nome: 'KB5034441', codigo: '0x80070643' })) } } };
      },
      imunidadeForja: async () => ({ motivo: 'driver', feitas: 1, total: 3 }),
      imunidadeAdiar: async () => ({ ok: true, ate: Date.now() + 2 * 3600e3 }),
      imunidadeDesfazer: async () => ({ ok: true }),
      consertosVer: async () => ({ windows: { rodando: null, ultimo: null } }),
      consertarWindows: async (modo) => ({ modo, resultado: 'reparou', reiniciar: false, sobraram: 0, reparados: 2, limpou: false, codigo: null, at: Date.now() }),
      somVer: async () => ({ servico: 'ok', microfone: { atual: { id: 'bt', nome: 'Headset (WH-1000XM5)' }, preso: true, para: { id: 'usb', nome: 'Microfone (HyperX QuadCast)' } } }),
      somReiniciar: async () => ({ ok: true }),
      somMicrofone: async () => true,
      telaVer: async () => ({ telas: [{ id: 'tela-1', nome: 'LG ULTRAGEAR', interna: false, largura: 2560, altura: 1440, hz: 60, hzMax: 144, hdr: null }], servico: true, troca: true, naBateria: false }),
      telaTrocar: async () => true,
      telaResponder: async (ficar) => ficar,
      usbVer: async () => [{ nome: 'Dispositivo USB desconhecido (falha na solicitação de descritor)', pode: true }],
      usbReiniciar: async () => ({ ok: true }),
      driversProcurar: async () => { await new Promise((r) => { setTimeout(r, 1500); }); return { ok: true }; },
      imunidadeLimparShader: async () => ({ ok: false, reason: 'O oráculo do cache de shader não libera a limpeza agora.' }),
      cortexToolAsk: async () => (toolAsk ? { ...toolAsk } : null),
      cortexToolAnswer: async (id, yes) => {
        if (!toolAsk || toolAsk.id !== Number(id)) return { ok: false, reason: 'Esse pedido já não está mais aberto.' };
        const runNow = yes && toolAsk.action?.needsAdmin ? { skill: toolAsk.action.skill, target: toolAsk.action.drive || null } : undefined;
        toolAsk = null; setTimeout(() => emit({ instrumento: { id } }), 50); return { ok: true, runNow };
      },
      cortexMinute: async () => ({ ok: true }), cortexEvent: async () => ({ ok: true }), cortexSession: async () => ({ ok: true }),
      cortexImportLegacy: async () => ({ ok: true, imported: 0 }),
      cortexList: async () => all.map(head),
      cortexGet: async (inv) => { const d = all.find((x) => x.inv === Number(inv)); return d ? JSON.parse(JSON.stringify({ ...d, ...head(d) })) : null; },
      cortexStats: async () => ({ ativo: true, ritmo: deep ? 'profundo' : 'leve', motivo: deep ? 'o PC está parado há 12 min e sem jogo' : 'você está usando o PC',
        memoria: { bytes: 3.4e6, saude: { ok: true } }, investigacoes: { abertas: all.filter((d) => d.status !== 'concluida' && d.status !== 'aguardando').length, aguardando: all.filter((d) => d.status === 'aguardando').length, concluidas: all.filter((d) => d.status === 'concluida').length },
        ativosHoje, testesHoje: ativosHoje, testando, config: { ...settings }, desde: now - 9.3 * DAY, provadas: 1 }),
      cortexSettings: async () => ({ ...settings }),
      cortexSoloState: async () => ({ ...solo }),
      cortexSoloAllow: async () => { solo.liberado = true; return { ...solo, recusou: false }; },
      cortexSetSettings: async (patch = {}) => {
        if (typeof patch.pausa === 'boolean') { settings.pausa = { on: patch.pausa }; emit({ settings: { ...settings } }); return { ok: true, settings: { ...settings } }; }
        if (typeof patch.semInterrupcoes === 'boolean' && Object.keys(patch).length === 1) {
          const q = settings.semInterrupcoes;
          if (q.on !== patch.semInterrupcoes) settings.semInterrupcoes = patch.semInterrupcoes ? { on: true, desde: Date.now(), ultimo: q.ultimo } : { on: false, desde: null, ultimo: { desde: q.desde || Date.now(), ate: Date.now() } };
          emit({ settings: { ...settings } });
          return { ok: true, settings: { ...settings } };
        }
        const permission = ['observar', 'pedir', 'sozinho'].includes(patch.permission) ? patch.permission : settings.permission;
        let extremo = { ...settings.extremo };
        if (patch.extremo) extremo = { on: patch.extremo.on ?? extremo.on, modo: ['sozinho', 'botao'].includes(patch.extremo.modo) ? patch.extremo.modo : extremo.modo };
        if (extremo.on && permission === 'observar') {
          if (patch.extremo) return { ok: false, reason: 'No "Só observar" o Cortex não mexe em nada. Para ligar o modo extremo, escolha antes "Pedir antes de testar" ou "Testar sozinho".', settings: { ...settings } };
          extremo.on = false;
        }
        if (extremo.on && !settings.extremo.on && String(patch.consent || '').trim().toUpperCase() !== 'ENTENDO O RISCO') return { ok: false, reason: 'Para ligar o modo extremo, digite "ENTENDO O RISCO".', settings: { ...settings } };
        const emUso = permission !== 'observar' && (typeof patch.emUso === 'boolean' ? patch.emUso : settings.emUso === true);
        Object.assign(settings, { permission, extremo, emUso, maxRisk: extremo.on ? 'alto' : 'baixo', chosen: true });
        emit({ settings: { ...settings } });
        return { ok: true, settings: { ...settings, extremo: { ...extremo } } };
      },
      cortexArmExtremo: async () => ({ ok: true }),
      // Fase 3 (0.11.16): pensamento em repouso, humor e convites.
      menteAgora: async () => ({ estado: 'TESTANDO_HIPOTESE', desde: now - 90000, evento: { n: 7, codigo: 'trabalho.medir', dados: { alvo: 'Plano de energia equilibrado' } } }),
      cortexRepouso: async () => ({ ativo: true, proximo: 'Continuar a investigação de “Processador quente”', hoje: 37, max: 144, humor: { humor: 'curioso', instrucao: 'fale com entusiasmo curioso', intensidade: 0.4 }, itens: [
        { at: now - 40 * 60000, tipo: 'reflexao', texto: '"Lentidão do processador" voltou 4 vezes desde a última vez que pensei nisso: é um padrão deste PC, não um acaso.' },
        { at: now - 90 * 60000, tipo: 'preparada', pergunta: 'Como está o meu PC hoje?', texto: 'Tudo estável: a temperatura com carga ficou no patamar de sempre e nenhuma investigação nova abriu desde ontem.' }] }),
      cortexJornal: async () => (jornalLido ? { ...jornalDemo, lido: true } : jornalDemo),
      cortexJornalLido: async () => { jornalLido = true; return { ok: true }; },
      cortexConvites: async () => ({ testando: null, itens: mockInvites }),
      cortexIncidentes: async () => [{ id: 1, at: now - 26 * 3600e3, motivo: 'fps', porque: 'o FPS caiu pela metade', jogo: true, n: 120, sinais: [
        { id: 'vram', nivel: 'aviso', texto: 'A memória da placa de vídeo encheu e o jogo passou a usar a RAM do PC (a memória compartilhada subiu 1,2 GB). Isso trava: baixe a qualidade das texturas ou a resolução.' },
        { id: 'shader', nivel: 'info', texto: 'O driver de vídeo mudou em 07/12 e esta é uma das primeiras aberturas de jogo depois disso: o jogo provavelmente estava recompilando o cache de shader.' }] }],
      cortexIncidente: async (id) => {
        const at = now - 26 * 3600e3;
        const linhas = Array.from({ length: 121 }, (_, i) => { const s = i - 120; const perto = Math.max(0, s + 14); return { s, fps: Math.round(143 - perto * 6.4 + Math.sin(i / 2) * 4), cpu: Math.round(41 + Math.sin(i / 7) * 5 + perto), gpu: Math.round(88 + Math.sin(i / 5) * 4 - perto * 2) }; });
        return { id, at, motivo: 'fps', porque: 'o FPS caiu pela metade', jogo: true, n: 120, sinais: [], linhas, investigacao: { inv: 'x', status: 'aberta' }, momentos: [
          { s: -412, tipo: 'diario', nivel: 'info', texto: 'Ajuste no PC: Plano de energia trocado para Alto desempenho' },
          { s: -14, tipo: 'medida', nivel: 'info', texto: 'memória da placa de vídeo em uso: de 7,1 GB para 7,9 GB' },
          { s: -11, tipo: 'medida', nivel: 'info', texto: 'memória do PC emprestada à placa de vídeo: de 210 MB para 1,4 GB' },
          { s: -8, tipo: 'medida', nivel: 'info', texto: 'quadros por segundo: de 143 para 58' },
          { s: -1.4, tipo: 'quadro', nivel: 'aviso', texto: 'O quadro ruim: 312 ms com a imagem parada' },
          { s: 0, tipo: 'travada', nivel: 'aviso', texto: 'o FPS caiu pela metade' },
          { s: 0.3, tipo: 'placa', nivel: 'info', texto: 'Placa de vídeo logo depois: 74 °C, 61% de uso' }] };
      },
      cortexIncidenteExportar: async () => ({ ok: true, file: 'nexo-1.nexotrace' }),
      cortexTravouAgora: async () => ({ ok: true, id: 2, n: 30, sinais: [] }),
      cortexConvite: async (inv, escolha) => { mockInvites = mockInvites.filter((x) => x.inv !== inv); return escolha === 'agora' ? { ok: true, status: 'continua' } : { ok: true }; },
      cortexColateral: async (knob) => { mockInvites = mockInvites.filter((x) => x.knob !== knob); return { ok: true }; },
      cortexTestNow: async (inv) => { const r = await answer(inv, true); return r?.ok ? { ok: true, status: 'continua' } : r; },
      cortexExport: async () => ({ ok: true, file: 'nexo-cortex-memoria-demo.db' }),
      cortexApprove: async (inv) => answer(inv, true), cortexDeny: async (inv) => answer(inv, false),
      cortexRhythm: async () => ({ state: deep ? 'profundo' : 'leve', reason: deep ? 'o PC está parado há 12 min e sem jogo' : 'você está usando o PC', at: now, testando }),
      onCortexUpdate: (cb) => { listeners.add(cb); return () => listeners.delete(cb); }
    };
  })();
  window.nexoDesktop = {
    ...cortexMock, // Cortex: duas investigações de exemplo
    getSystemSnapshot: async () => { tick += 1; return {
      hostname: 'DESKTOP-NEXO', operatingSystem: 'Windows_NT 10.0.26100', cpuModel: 'AMD Ryzen 7 5700X', logicalCpuCount: 16,
      cpuUsage: wave(22, 14, 5), memoryTotalBytes: 32e9, memoryUsedBytes: 17.6e9, memoryPercent: Math.round(wave(55, 3, 9)),
      networkConnected: true, uptimeSeconds: 3 * 86400 + 4 * 3600, drives, primaryDrive: drives[0], version: '0.5.0',
      temperatureReadings: { acpiSensors: [{ celsius: 41 }], gpuSensors: [{ temperatureCelsius: 47, usagePercent: 9 }] } }; },
    getHardwareSensors: async () => { const [gpu] = sensors.devices[1].sensors; gpu.value = window.__mockGameMode ? 94 + Math.random() * 5 : 9; return { ...sensors, collectedAt: Date.now() }; },
    getTopProcesses: async () => ({ byCpu: [{ processId: 4120, name: 'chrome', cpuPercent: 31, memoryBytes: 2.1e9, memoryPercent: 6 }, { processId: 912, name: 'Code', cpuPercent: 9, memoryBytes: 1.1e9, memoryPercent: 3 }], byMemory: [{ processId: 4120, name: 'chrome', cpuPercent: 31, memoryBytes: 2.1e9, memoryPercent: 6 }, { processId: 77, name: 'dwm', cpuPercent: 3, memoryBytes: 0.4e9, memoryPercent: 1 }] }),
    scanCleanup: async () => ({ categories: [
      { id: 'temp', label: 'Temporários antigos', description: 'Arquivos com mais de 7 dias na pasta temporária do usuário (sem subpastas).', fileCount: 842, bytes: 1.9e9, destructive: false },
      { id: 'crashdumps', label: 'Relatórios de falha de programas', description: 'Despejos de memória (.dmp) de programas que travaram, com mais de 7 dias.', fileCount: 6, bytes: 640e6, destructive: false },
      { id: 'wer', label: 'Relatórios de erro do Windows', description: 'Relatórios antigos, enviados ou pendentes, do Relatório de Erros do Windows.', fileCount: 0, bytes: 0, destructive: false },
      { id: 'recycle', label: 'Lixeira', description: 'Esvazia a Lixeira de todas as unidades. Os arquivos não poderão ser recuperados.', fileCount: 31, bytes: 3.2e9, destructive: true }] }),
    getCleanupPreview: async () => ({ fileCount: 842, bytes: 1.9e9 }),
    runCleanup: async () => ({ results: [], removedCount: 848, bytesFreed: 2.5e9 }),
    cleanupTempFiles: async () => ({ removedCount: 0, bytesFreed: 0 }),
    listPowerPlans: async () => plans.map((plan) => ({ ...plan })),
    setPowerPlan: async (guid) => { plans.forEach((plan) => { plan.active = plan.guid === guid; }); return { ok: true, plans: plans.map((plan) => ({ ...plan })) }; },
    getPowerSource: async () => ({ onBattery: false }),
    gameProfile: async (id) => ({ planos: plans.map((plan) => ({ ...plan })), perfil: perfis[id] || null, valendo: false, sumiu: false }),
    saveGameProfile: async ({ id, plano }) => { if (plano) perfis[id] = { plano }; else delete perfis[id]; return { ok: true }; },
    activePowerPlan: async () => plans.find((plan) => plan.active) || null, onGameProfile: () => () => {},
    linuxParts: async () => (window.__nexoPlatform === 'linux' ? pecasLinux : null), onLinuxParts: () => () => {},
    setLinuxPart: async (peca, ligar) => { pecasLinux[peca] = { ...pecasLinux[peca], estado: ligar ? 'ligado' : 'desligado' }; return pecasLinux; },
    cancelCpuBench: async () => ({ ok: true }),
    runCpuBench: async ({ mode, ms }) => { await new Promise((resolve) => { setTimeout(resolve, ms > 500 ? 220 : 80); }); const boost = plans.find((plan) => plan.active)?.guid === 'b' ? 1.09 : 1; return { mode, threads: mode === 'single' ? 1 : 7, ms, mopsPerSec: (mode === 'single' ? 152 : 880) * boost * (1 + (Math.random() - 0.5) * 0.024) }; },
    openDoc: async () => ({ ok: true }),
    listStartupItems: async () => [{ name: 'Discord', command: 'C:\\Users\\voce\\AppData\\Local\\Discord\\Update.exe --processStart Discord.exe' }, { name: 'SecurityHealth', command: '%windir%\\system32\\SecurityHealthSystray.exe' }, { name: 'Steam', command: '"C:\\Program Files (x86)\\Steam\\steam.exe" -silent' }, { name: 'GoogleDriveFS', command: '"C:\\Program Files\\Google\\Drive File Stream\\129.0.1.0\\GoogleDriveFS.exe" --startup_mode --some-very-long-argument-that-keeps-going-and-going-forever' }],
    openWindowsSettings: async () => ({ ok: true }), getAppInfo: async () => ({ version: '0.5.0', packaged: /[?&]loja/.test(location.search), loja: /[?&]loja/.test(location.search), userDataPath: 'C:\\Users\\voce\\AppData\\Roaming\\nexo-device-care', userDataBytes: 1.4e6 }),
    getWallpaper: async () => ({ url: null }), getPrivacy: async () => ({ shareWithCreator: false }), setPrivacy: async () => ({}),
    listDrives: async () => drives, optimizeDrive: async () => ({}), repairSystemFiles: async () => ({}), openTaskManager: async () => ({}), openLink: async () => ({}), openSupportLink: async () => ({}),
    checkForUpdates: async () => ({ state: /[?&]loja/.test(location.search) ? 'store' : 'current' }), onUpdateStatus: () => () => {}, getWindowState: async () => ({ maximized: false }), onWindowState: () => () => {},
    minimizeWindow() {}, toggleMaximizeWindow() {}, closeWindow() {}
  };
  // ---- sessões de observação (simulado)
  const listeners = { probe: new Set(), fps: new Set(), fpsError: new Set(), fpsEnded: new Set() };
  let probeTimer = null; let fpsTimer = null; let fpsFrames = [];
  Object.assign(window.nexoDesktop, {
    sampleSession: async () => ({ t: Date.now(), cpu: window.__mockGameMode ? 31 + Math.random() * 4 : 18 + Math.random() * 8, maxCore: window.__mockGameMode ? 58 + Math.random() * 12 : 35 + Math.random() * 10, mem: 57 + Math.random() * 2, appCpu: 0.6, appMemMB: 190 }),
    startProbe: async () => { clearInterval(probeTimer); probeTimer = setInterval(() => { const sample = { t: Date.now(), fg: { pid: 4242, name: window.__mockGameMode ? 'eldenring' : 'Code', isGame: Boolean(window.__mockGameMode) }, cpu: [{ pid: 4242, name: 'eldenring', cpu: 16 }, { pid: 77, name: 'chrome', cpu: 21 }], gpu: [{ pid: 4242, name: 'eldenring', util: 94 }], self: { cpu: 0.7, memMB: 88 } }; listeners.probe.forEach((cb) => cb(sample)); }, 1000); return { ok: true }; },
    stopProbe: async () => { clearInterval(probeTimer); return { ok: true }; },
    testProbe: async () => ({ ok: true, sample: { t: Date.now(), fg: { pid: 1, name: 'Code', isGame: false }, cpu: [{ name: 'chrome', cpu: 12 }], gpu: [], self: { cpu: 0.5, memMB: 84 } } }),
    onProbe: (cb) => { listeners.probe.add(cb); return () => listeners.probe.delete(cb); },
    getFpsStatus: async () => ({ available: true, source: 'escolhido', conferido: true, name: 'PresentMon-2.6.0-x64.exe', platform: 'win32' }),
    chooseFps: async () => ({ canceled: false, available: true, source: 'escolhido', conferido: true, name: 'PresentMon-2.6.0-x64.exe', platform: 'win32' }),
    clearFps: async () => ({ available: false, source: null, name: null, platform: 'win32' }),
    startFps: async () => { fpsFrames = []; clearInterval(fpsTimer); fpsTimer = setInterval(() => { for (let i = 0; i < 75; i += 1) { fpsFrames.push({ ms: i % 40 === 0 ? 75 : 12.5 + Math.random() }); } listeners.fps.forEach((cb) => cb({ fps: 72 + Math.random() * 6, worstMs: 20, frames: fpsFrames.length })); }, 1000); return { ok: true }; },
    stopFps: async () => { clearInterval(fpsTimer); const frames = fpsFrames.map((frame) => ({ ...frame, cpuBusy: 5, gpuBusy: frame.ms * 0.97 })); return { summary: NexoFps.summarize(frames), series: NexoFps.perSecond(frames), frames: frames.length }; },
    onFpsUpdate: (cb) => { listeners.fps.add(cb); return () => listeners.fps.delete(cb); },
    onFpsError: (cb) => { listeners.fpsError.add(cb); return () => listeners.fpsError.delete(cb); },
    onFpsEnded: (cb) => { listeners.fpsEnded.add(cb); return () => listeners.fpsEnded.delete(cb); }
  });
})();
