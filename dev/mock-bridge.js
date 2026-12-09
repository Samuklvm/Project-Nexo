window.__nexoPlatform = /[?&]linux/.test(location.search) ? 'linux' : 'win32';
/* Ponte simulada: permite abrir a interface num navegador comum (dev/preview.html) sem o Electron.
   Gera uma semana de histórico fictício para mostrar gráficos, rotina e análise. Não entra no instalador. */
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

  const plans = [{ guid: 'a', name: 'Equilibrado', active: true }, { guid: 'b', name: 'Alto desempenho', active: false }, { guid: 'c', name: 'Economia de energia', active: false }];
  let tick = 0;
  const wave = (base, amp, speed) => Math.max(1, Math.min(99, base + Math.sin(tick / speed) * amp + (Math.random() - 0.5) * 4));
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
    const settings = { permission: ia ? 'sozinho' : 'observar', maxRisk: 'baixo', chosen: false, recommended: ia ? 'sozinho' : 'observar', iaLocal: ia, extremo: { on: false, modo: 'botao' },
      semInterrupcoes: { on: false, desde: null, ultimo: /[?&]resumo\b/.test(location.search) ? { desde: Date.now() - 2.5 * 3600e3, ate: Date.now() - 60e3 } : null } };
    let testando = null;
    let mockInvites = [{ id: "inv:7", tipo: "teste", inv: 7, objetivo: "Descobrir a causa de “Processador quente”.", alvo: "Plano de energia equilibrado", duracao: "cerca de 10 minutos", alteracoes: "Muda “Plano de energia equilibrado” só durante o teste.", volta: "Volta ao original no fim, mesmo se der errado (fica no Diário de alterações).", risco: "baixo" }];
    let ativosHoje = 1;
    const t1 = now - 3 * DAY - 5 * 3600e3;
    const t2 = now - 26 * 3600e3;
    const H = (cause, symptom, prior, source = 'mapa') => ({ key: `${cause}>${symptom}`, cause, symptom, source, prior, via: source === 'mapa' ? [`${cause}>${symptom}`] : [] });
    const thought = (at, step) => ({ at, text: say(step), type: step.type });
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
      // Descobertas da IA na internet (0.11.14): uma testada, uma na fila, uma acima do risco e uma ideia para a Forja.
      cortexDiscoveries: async () => ({ at: now - 5 * 3600e3, tried: now - 5 * 3600e3, ativo: true, items: [
        { key: 'ajuste:mincores', titulo: 'Desligar o estacionamento de núcleos em jogos', porque: 'Várias respostas contam que núcleos “dormindo” atrasam a resposta em jogos com picos de carga.', fonte: 'https://superuser.com/q/1745210', at: now - 5 * 3600e3, ajuste: 'mincores', label: 'Mínimo de núcleos não estacionados', risco: 'baixo', status: 'testado', verdict: 'melhorou', delta: 2.7 },
        { key: 'ajuste:perfcheck', titulo: 'Checar o desempenho com mais frequência', porque: 'Um intervalo menor faz o processador subir de frequência mais rápido quando o jogo pede.', fonte: 'https://superuser.com/q/1650388', at: now - 5 * 3600e3, ajuste: 'perfcheck', label: 'Intervalo de checagem de desempenho', risco: 'baixo', status: 'na-fila', verdict: null, delta: null },
        { key: 'ajuste:boostmode', titulo: 'Trocar o modo de turbo para “agressivo”', porque: 'Em processadores parecidos com o seu, o modo agressivo segura o turbo por mais tempo.', fonte: 'https://superuser.com/q/1543902', at: now - 5 * 3600e3, ajuste: 'boostmode', label: 'Modo de aceleração (boost)', risco: 'moderado', status: 'acima-do-risco', verdict: null, delta: null },
        { key: 'ideia:shader cache maior', titulo: 'Aumentar o cache de shaders do driver de vídeo', porque: 'Menos travadinhas na primeira vez que um efeito aparece no jogo.', como: 'Aumentar o tamanho do cache de shaders no painel do driver de vídeo e medir os travamentos nas primeiras partidas.', fonte: 'https://superuser.com/q/1802231', at: now - 5 * 3600e3, ajuste: null, label: null, risco: null, status: 'ideia', verdict: null, delta: null }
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
        return { card: { ...card }, resumo, timeline, fpsSeries: old ? [] : Array.from({ length: 400 }, (_, k) => 90 + 12 * Math.sin(k / 13)), serieGone: old };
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
          nvme: [{ id: 'sdemo', nome: 'Samsung SSD 980 PRO 1TB', log: I ? I.nvmeLog(hex.match(/../g).map((h) => parseInt(h, 16))) : null, historico: [{ at: now - 60 * 86400e3, used: 19 }, { at: now - 30 * 86400e3, used: 21 }], err: null }],
          dumps: [{ arquivo: '120826-9015-01.dmp', at: now - 2 * 86400e3, bugcheck: 0x116, modulos: [{ nome: 'nvlddmkm.sys', hits: 9 }, { nome: 'dxgkrnl.sys', hits: 4 }] },
            { arquivo: '112926-8031-01.dmp', at: now - 11 * 86400e3, bugcheck: 0x116, modulos: [{ nome: 'nvlddmkm.sys', hits: 6 }] }],
          eventos: { whea: [{ at: now - 20 * 86400e3, id: 19 }], tdr: [{ at: now - 2 * 86400e3 - 60000, driver: 'nvlddmkm' }], firmware37: 0 },
          drivers: { platform: 'win32', drivers: [{ nome: 'PawnIO.sys', status: 'Valid', assinante: 'namazso' }, { nome: 'nvlddmkm.sys', status: 'Valid', assinante: 'NVIDIA' }, { nome: 'WinRing0x64.sys', status: 'Valid', assinante: 'Noriyuki MIYAZAKI' }],
            hvci: { configured: true, running: true, emulado: false }, blocklist: true, certPadding: null, pawnio: { presente: true, assinado: true } },
          gpus: [{ name: 'NVIDIA GeForce RTX 4070', ver: '32.0.15.6614' }], driverMudouEm: now - 3 * 86400e3, aberturasDesde: 2,
          shaders: [{ id: 'd3d', nome: 'DirectX (D3DSCache)', bytes: 1.3e9, arquivos: 812 }, { id: 'nv-dx', nome: 'NVIDIA DXCache', bytes: 2.4e9, arquivos: 1900 }], discoLivreGB: 182,
          windowsUpdate: { tarefas: [{ nome: 'Schedule Scan', proxima: Date.now() + 38 * 60000 }], servicing: { reinicioPendente: true, trabalhando: false }, waketimers: 1, pausadoAte: null, nexoPausou: false } };
      },
      imunidadeAdiar: async () => ({ ok: true, ate: Date.now() + 2 * 3600e3 }),
      imunidadeDesfazer: async () => ({ ok: true }),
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
      cortexSetSettings: async (patch = {}) => {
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
      cortexRepouso: async () => ({ ativo: true, hoje: 2, max: 6, humor: { humor: 'curioso', instrucao: 'fale com entusiasmo curioso', intensidade: 0.4 }, itens: [
        { at: now - 40 * 60000, tipo: 'reflexao', texto: '"Lentidão do processador" voltou 4 vezes desde a última vez que pensei nisso: é um padrão deste PC, não um acaso.' },
        { at: now - 90 * 60000, tipo: 'preparada', pergunta: 'Como está o meu PC hoje?', texto: 'Tudo estável: a temperatura com carga ficou no patamar de sempre e nenhuma investigação nova abriu desde ontem.' }] }),
      cortexConvites: async () => ({ testando: null, itens: mockInvites }),
      cortexIncidentes: async () => [{ id: 1, at: now - 26 * 3600e3, motivo: 'fps', porque: 'o FPS caiu pela metade', jogo: true, n: 120, sinais: [
        { id: 'vram', nivel: 'aviso', texto: 'A memória da placa de vídeo encheu e o jogo passou a usar a RAM do PC (a memória compartilhada subiu 1,2 GB). Isso trava: baixe a qualidade das texturas ou a resolução.' },
        { id: 'shader', nivel: 'info', texto: 'O driver de vídeo mudou em 07/12 e esta é uma das primeiras aberturas de jogo depois disso: o jogo provavelmente estava recompilando o cache de shader.' }] }],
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
    cancelCpuBench: async () => ({ ok: true }),
    runCpuBench: async ({ mode, ms }) => { await new Promise((resolve) => { setTimeout(resolve, ms > 500 ? 220 : 80); }); const boost = plans.find((plan) => plan.active)?.guid === 'b' ? 1.09 : 1; return { mode, threads: mode === 'single' ? 1 : 7, ms, mopsPerSec: (mode === 'single' ? 152 : 880) * boost * (1 + (Math.random() - 0.5) * 0.024) }; },
    openDoc: async () => ({ ok: true }),
    listStartupItems: async () => [{ name: 'Discord', command: 'C:\\Users\\voce\\AppData\\Local\\Discord\\Update.exe --processStart Discord.exe' }, { name: 'SecurityHealth', command: '%windir%\\system32\\SecurityHealthSystray.exe' }, { name: 'Steam', command: '"C:\\Program Files (x86)\\Steam\\steam.exe" -silent' }, { name: 'GoogleDriveFS', command: '"C:\\Program Files\\Google\\Drive File Stream\\129.0.1.0\\GoogleDriveFS.exe" --startup_mode --some-very-long-argument-that-keeps-going-and-going-forever' }],
    openWindowsSettings: async () => ({ ok: true }), getAppInfo: async () => ({ version: '0.5.0', packaged: false, userDataPath: 'C:\\Users\\voce\\AppData\\Roaming\\nexo-device-care', userDataBytes: 1.4e6 }),
    getWallpaper: async () => ({ url: null }), getPrivacy: async () => ({ shareWithCreator: false }), setPrivacy: async () => ({}),
    listDrives: async () => drives, optimizeDrive: async () => ({}), repairSystemFiles: async () => ({}), openTaskManager: async () => ({}), openLink: async () => ({}),
    checkForUpdates: async () => ({ state: 'current' }), onUpdateStatus: () => () => {}, getWindowState: async () => ({ maximized: false }), onWindowState: () => () => {},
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
    getFpsStatus: async () => ({ available: true, source: 'escolhido', name: 'PresentMon-2.6.0-x64.exe', platform: 'win32' }),
    chooseFps: async () => ({ canceled: false, available: true, source: 'escolhido', name: 'PresentMon-2.6.0-x64.exe', platform: 'win32' }),
    clearFps: async () => ({ available: false, source: null, name: null, platform: 'win32' }),
    startFps: async () => { fpsFrames = []; clearInterval(fpsTimer); fpsTimer = setInterval(() => { for (let i = 0; i < 75; i += 1) { fpsFrames.push({ ms: i % 40 === 0 ? 75 : 12.5 + Math.random() }); } listeners.fps.forEach((cb) => cb({ fps: 72 + Math.random() * 6, worstMs: 20, frames: fpsFrames.length })); }, 1000); return { ok: true }; },
    stopFps: async () => { clearInterval(fpsTimer); const frames = fpsFrames.map((frame) => ({ ...frame, cpuBusy: 5, gpuBusy: frame.ms * 0.97 })); return { summary: NexoFps.summarize(frames), series: NexoFps.perSecond(frames), frames: frames.length }; },
    onFpsUpdate: (cb) => { listeners.fps.add(cb); return () => listeners.fps.delete(cb); },
    onFpsError: (cb) => { listeners.fpsError.add(cb); return () => listeners.fpsError.delete(cb); },
    onFpsEnded: (cb) => { listeners.fpsEnded.add(cb); return () => listeners.fpsEnded.delete(cb); }
  });
})();
// ---- 0.5.0 (simulado): biblioteca, laboratório, Atlas, conta e segundo plano. Nomes de jogos inventados.
(function () {
  const cover = (title, hue, shape) => {
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='600' height='900'><defs><linearGradient id='g' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='hsl(${hue},70%,55%)'/><stop offset='1' stop-color='hsl(${hue + 40},60%,12%)'/></linearGradient><radialGradient id='s' cx='.7' cy='.3' r='.6'><stop offset='0' stop-color='hsl(${hue + 180},90%,75%)' stop-opacity='.9'/><stop offset='1' stop-color='hsl(${hue + 180},90%,75%)' stop-opacity='0'/></radialGradient></defs><rect width='600' height='900' fill='url(#g)'/><circle cx='420' cy='260' r='${shape}' fill='url(#s)'/><path d='M0 700 L160 560 L300 650 L460 500 L600 620 L600 900 L0 900Z' fill='hsl(${hue + 20},50%,8%)' opacity='.85'/><text x='40' y='800' font-family='Segoe UI,Arial' font-weight='800' font-size='58' fill='white'>${title}</text></svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  };
  const day = 86400000; const now = Date.now();
  const games = [
    ['Aurora Drift', 'steam', 'Steam', 205, 140, 1], ['Cinder Vale', 'steam', 'Steam', 18, 200, 3], ['Hollow Signal', 'epic', 'Epic Games', 280, 0, 6], ['Neon Tide', 'steam', 'Steam', 320, 180, 9],
    ['Lumen Protocol', 'xbox', 'Xbox', 160, 160, 0], ['Starfall Tactics', 'gog', 'GOG', 45, 0, 14], ['Pale Harbor', 'steam', 'Steam', 190, 120, 30], ['Ironbloom', 'ea', 'EA', 10, 0, 0],
    ['Velvet Circuit', 'steam', 'Steam', 300, 220, 2], ['Rift Runner', 'riot', 'Riot', 0, 0, 1], ['Moss & Meteor', 'manual', 'Adicionado por você', 110, 0, 0], ['Echoes of Kaur', 'ubisoft', 'Ubisoft', 25, 150, 60]
  ].map(([name, source, sourceLabel, hue, shape, daysAgo], index) => ({ id: `${source}-${index}`, name, source, sourceLabel, hue, sizeBytes: (8 + index * 7) * 1e9, lastPlayed: daysAgo ? now - daysAgo * day : null,
    cover: shape ? cover(name, hue, shape) : null, icon: null, canLaunch: source !== 'xbox', coverSource: shape ? (source === 'steam' ? 'cache local da Steam' : 'pasta do jogo') : null }));
  const sessions = JSON.parse(localStorage.getItem('nexo-sessions-v1') || '[]');
  if (!sessions.length) {
    const t = now - 2 * day;
    localStorage.setItem('nexo-sessions-v1', JSON.stringify([{ id: 's1', name: 'Aurora Drift', gameId: 'steam-0', auto: true, startedAt: t, endedAt: t + 3600e3, profile: 'jogos', timeline: [{ s: 0, cpu: 30, maxCore: 60, mem: 55, gpu: 96 }, { s: 3600, cpu: 32, maxCore: 64, mem: 57, gpu: 97 }], fpsSeries: [88, 91, 86, 90],
      report: { conclusion: 'A placa de vídeo foi o limite em 94% do tempo: o processador tem folga.', findings: [], game: { name: 'Aurora Drift' }, fps: { avgFps: 89, p1LowFps: 61, p01LowFps: 48, frameMs: { p50: 11.2, p99: 16.4 }, stutterCount: 3, hasBusy: true, gpuBoundShare: 0.94, cpuBoundShare: 0.04 }, meta: { durationS: 3600, hasFps: true, hasGpuSensor: true }, foreground: [], background: {}, limits: 'Simulado.' } }]));
  }
  const listeners = { lab: new Set(), settings: new Set() };
  const settings = { autoSession: false, tray: false, openAtLogin: false, onlineCovers: false, packaged: true, platform: 'win32' };
  let account = { configured: true, configSource: 'build', encrypted: true, profile: null, avatar: null };
  let cancelled = false;
  const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
  const reboot = { state: null, history: [], listeners: new Set(), busy: false };
  const rebootView = () => {
    const { state } = reboot;
    const action = state && state.status === 'running' ? NexoRebootTest.nextAction(state, { bootAt: state.armedAt - 1, now: Date.now() }).type : 'idle';
    return { supported: true, state, action, busy: reboot.busy, restartAt: null, permissions: state ? NexoRebootTest.permissionCount(state.order, state.admin) : 0, preview: state && state.boots.length >= 2 ? NexoRebootTest.verdict(state) : null, history: reboot.history };
  };
  /** Prévia: simula um boot do teste com reinício (etapas, medição e veredito) sem reiniciar nada. */
  async function simulateBoot() {
    let { state } = reboot;
    if (!state || state.status !== 'running') return;
    reboot.busy = true;
    const config = state.order[state.step];
    const steps = ['Esperando o Windows terminar de ligar (120 s)', 'Esperando o processador sossegar (12%)', 'Medindo o processador em repouso', 'Teste ritmo de quadros (rodada 2 de 3)', 'Teste disco (rodada 3 de 3)'];
    for (const [index, text] of steps.entries()) {
      reboot.listeners.forEach((cb) => cb({ stage: 'medindo', text, pct: Math.round((index / steps.length) * 100), step: state.step, steps: state.order.length, config }));
      // eslint-disable-next-line no-await-in-loop -- simula as etapas uma depois da outra, como no teste real
      await wait(500);
    }
    const gain = config === 'B' ? 1.06 : 1;
    const jitter = () => 1 + (Math.random() - 0.5) * 0.02;
    const metrics = { desktop: 9.4 / gain * jitter(), boot: 21 * jitter(), idleCpu: 2.4 / gain * jitter(), memUsed: 4.1 / (config === 'B' ? 1.04 : 1) * jitter(), processes: Math.round((config === 'B' ? 196 : 214) * jitter()), services: Math.round((config === 'B' ? 92 : 104) * jitter()) };
    for (const mode of NexoRebootTest.BENCHES) metrics[mode] = (mode === 'frames' || mode === 'latency' ? 1000 * gain : 1000) * jitter();
    state = NexoRebootTest.recordBoot(state, { bootAt: Date.now() - 200000, metrics, rounds: {}, quiet: true, viaRunOnce: true }, Date.now());
    const next = NexoRebootTest.nextAction(state, { bootAt: 0, now: Date.now() });
    if (next.type === 'switch') state = NexoRebootTest.markSwitched(state, next.config, Date.now());
    if (next.type === 'finish') {
      const result = NexoRebootTest.verdict(state);
      state = { ...state, status: 'done', phase: 'done', result, kept: result.keep, applied: result.keep, finishedAt: Date.now() };
      reboot.history.unshift(state);
    }
    reboot.state = { ...state, armedAt: Date.now() };
    reboot.busy = false;
    reboot.listeners.forEach((cb) => cb({ stage: next.type === 'finish' ? 'pronto' : 'aguardando', text: '', pct: 100 }));
  }
  // Contas: Steam encontrada neste PC; "Entrar com a Steam" simula o login oficial.
  const conn = { steam: { installed: true, connected: false, steamId: null, personaName: null, avatar: null, hasKey: false, owned: null, signedIn: false, visible: null, loginAvailable: true,
    detected: [{ steamId: '76561198000000001', personaName: 'Viajante', avatar: null, mostRecent: true }] }, xbox: { configured: false, connected: false }, discord: { configured: true, enabled: false, showGame: true, showNexo: false, ready: false } };
  // IA na nuvem (OpenRouter): conectar simula o navegador; "Testar" responde depois de um instante.
  const iaState = { connected: false, source: null, persistent: true, vault: true, invalid: false, key: null, recommended: null, alternatives: [], freeCount: 0, modelsAt: null, changed: null, exhaustedUntil: 0, usedToday: 0,
    paid: { on: false, capUsd: 0 }, paidNotice: 'Chaves e modelos pagos ainda estão em construção: essa parte deve mudar nas próximas versões. O que você configurar aqui continua funcionando.',
    ready: false, groq: null, providers: [] };
  // A fila depois do OpenRouter (0.11.15): Groq → NVIDIA NIM → Google AI Studio → Mistral.
  const MOCK_PROV = [
    { id: 'groq', name: 'Groq', keyHint: 'começa com “gsk_”', trains: false, re: /^gsk_[A-Za-z0-9]{20,200}$/, model: { id: 'openai/gpt-oss-120b', name: 'openai/gpt-oss-120b', reasons: ['120 bilhões de parâmetros', 'contexto de 131 mil tokens', 'muito rápido (hardware próprio do Groq)'] }, alternatives: [{ id: 'qwen/qwen3.8-27b', name: 'qwen/qwen3.8-27b' }] },
    { id: 'nvidia', name: 'NVIDIA NIM', keyHint: 'começa com “nvapi-”', trains: false, re: /^nvapi-[A-Za-z0-9_-]{20,200}$/, model: { id: 'nvidia/llama-3.1-nemotron-ultra-253b-v1', name: 'nvidia/llama-3.1-nemotron-ultra-253b-v1', reasons: ['253 bilhões de parâmetros', 'roda nos servidores da NVIDIA', 'a NVIDIA não treina com o que você manda'] }, alternatives: [{ id: 'meta/llama-3.3-70b-instruct', name: 'meta/llama-3.3-70b-instruct' }] },
    { id: 'cloudflare', name: 'Cloudflare Workers AI', keyHint: 'o ID da conta e um token de API', trains: false, re: /^[a-f0-9]{32}:[A-Za-z0-9_-]{35,80}$/, model: { id: '@cf/openai/gpt-oss-120b', name: 'openai/gpt-oss-120b', reasons: ['120 bilhões de parâmetros', 'roda na rede da Cloudflare', 'a Cloudflare não treina com o que você manda'] }, alternatives: [{ id: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', name: 'meta/llama-3.3-70b-instruct-fp8-fast' }] },
    { id: 'gemini', name: 'Google AI Studio', keyHint: 'começa com “AIza”', trains: true, re: /^AIza[A-Za-z0-9_-]{30,60}$/, model: { id: 'gemini-2.5-flash', name: 'gemini-2.5-flash', reasons: ['rápido e com cota grátis maior (Flash)', 'contexto de até 1 milhão de tokens'] }, alternatives: [{ id: 'gemini-2.5-flash-lite', name: 'gemini-2.5-flash-lite' }] },
    { id: 'mistral', name: 'Mistral', keyHint: '32 letras e números', trains: true, re: /^[A-Za-z0-9]{32}$/, model: { id: 'mistral-medium-latest', name: 'mistral-medium-latest', reasons: ['contexto de 131 mil tokens', 'usa ferramentas', 'modelo europeu da Mistral'] }, alternatives: [{ id: 'mistral-small-latest', name: 'mistral-small-latest' }] },
    { id: 'llamacpp', name: 'llama.cpp no seu PC', keyHint: 'o endereço do llama-server, como http://127.0.0.1:8080', trains: false, re: /^http:\/\/(?:127\.0\.0\.1|localhost):\d{2,5}\/?$/, model: { id: 'qwen3-8b-q4_k_m.gguf', name: 'qwen3-8b-q4_k_m.gguf', reasons: ['roda no seu PC: nada sai dele', 'sem cota'] }, alternatives: [] }
  ];
  iaState.providers = MOCK_PROV.map(({ re, model, alternatives, ...p }) => ({ ...p, connected: false, persistent: true, invalid: false, model: null, alternatives: [], modelCount: 0, limitedUntil: 0, usedToday: 0 }));
  iaState.groq = iaState.providers[0];
  iaState.byok = { capUsd: 0, spentUsd: 0, month: new Date().toISOString().slice(0, 7) };
  iaState.paidKeys = [
    { id: 'openai', name: 'OpenAI', keyHint: 'começa com “sk-”', connected: false, persistent: true, invalid: false, model: 'gpt-6.2-sol', models: [{ id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', in: 2, out: 10 }, { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra', in: 1, out: 5 }, { id: 'gpt-6-luna', label: 'GPT-6 Luna', in: 0.1, out: 0.5 }] },
    { id: 'googlepago', name: 'Google (chave paga)', keyHint: 'começa com “AIza”, de um projeto com faturamento', connected: false, persistent: true, invalid: false, model: 'gemini-3.5-flash', models: [{ id: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash', in: 1.5, out: 9 }, { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', in: 1.25, out: 10 }, { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', in: 0.3, out: 2.5 }] },
    { id: 'anthropic', name: 'Anthropic (Claude)', keyHint: 'começa com “sk-ant-”', connected: false, persistent: true, invalid: false, model: 'claude-haiku-5-5', models: [{ id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', in: 0.1, out: 0.5 }, { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', in: 2, out: 10 }, { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', in: 4, out: 20 }] }
  ];
  const iaReady = () => { iaState.ready = iaState.connected || iaState.providers.some((p) => p.connected); };
  const provOn = async (id, key) => {
    await wait(400);
    const paidKey = iaState.paidKeys.find((k) => k.id === id);
    if (paidKey) { if (String(key || '').trim().length < 20) throw new Error('Chave curta demais.'); paidKey.connected = true; return JSON.parse(JSON.stringify(iaState)); }
    const m = MOCK_PROV.find((p) => p.id === id);
    const st = iaState.providers.find((p) => p.id === id);
    if (!m || !m.re.test(String(key || '').trim())) throw new Error(`Isso não parece uma chave do ${m ? m.name : id} (ela ${m ? m.keyHint : ''}).`);
    Object.assign(st, { connected: true, model: m.model, alternatives: m.alternatives, modelCount: 1 + m.alternatives.length });
    iaReady(); return JSON.parse(JSON.stringify(iaState));
  };
  const provOff = (id) => { const pk = iaState.paidKeys.find((k) => k.id === id); if (pk) { pk.connected = false; return JSON.parse(JSON.stringify(iaState)); } return provOffQueue(id); };
  const provOffQueue = (id) => { Object.assign(iaState.providers.find((p) => p.id === id), { connected: false, model: null, alternatives: [], modelCount: 0 }); iaReady(); return JSON.parse(JSON.stringify(iaState)); };
  const iaOn = () => Object.assign(iaState, { connected: true, source: 'oauth', key: { freeTier: true, daily: { used: 3, limit: 50, remaining: 47 }, usageMonthly: 0, limitRemaining: null },
    recommended: { id: 'nvidia/nemotron-3-super-120b-a12b:free', name: 'NVIDIA: Nemotron 3 Super (free)', reasons: ['usa ferramentas', 'responde em JSON estrito', 'contexto de 262 mil tokens', '120 bilhões de parâmetros'] },
    alternatives: [{ id: 'google/gemma-4-31b-it:free', name: 'Google: Gemma 4 31B (free)' }, { id: 'qwen/qwen3-coder:free', name: 'Qwen3 Coder (free)' }], freeCount: 23, modelsAt: Date.now() });
  Object.assign(window.nexoDesktop, {
    iaGet: async () => JSON.parse(JSON.stringify(iaState)),
    iaConnect: async () => { await wait(900); iaOn(); iaReady(); return JSON.parse(JSON.stringify(iaState)); },
    iaSetKey: async () => { await wait(400); iaOn(); iaReady(); iaState.source = 'manual'; return JSON.parse(JSON.stringify(iaState)); },
    iaDisconnect: async () => { Object.assign(iaState, { connected: false, source: null, key: null }); iaReady(); return JSON.parse(JSON.stringify(iaState)); },
    iaSetGroqKey: (key) => provOn('groq', key),
    iaDisconnectGroq: async () => provOff('groq'),
    iaSetProviderKey: (id, key) => provOn(id, key),
    iaDisconnectProvider: async (id) => provOff(id),
    iaSetByok: async (patch) => { if (Number.isFinite(patch.capUsd)) iaState.byok.capUsd = patch.capUsd; for (const [k, v] of Object.entries(patch.model || {})) { const pk = iaState.paidKeys.find((x) => x.id === k); if (pk) pk.model = v; } return JSON.parse(JSON.stringify(iaState)); },
    iaSetPaid: async (p) => { iaState.paid = { on: p.on ?? iaState.paid.on, capUsd: Number.isFinite(p.capUsd) ? p.capUsd : iaState.paid.capUsd }; return JSON.parse(JSON.stringify(iaState)); },
    iaRefreshModels: async () => { await wait(500); iaState.modelsAt = Date.now(); return JSON.parse(JSON.stringify(iaState)); },
    iaDismissChange: async () => { iaState.changed = null; return JSON.parse(JSON.stringify(iaState)); },
    iaTest: async () => {
      await wait(1200);
      const first = iaState.connected ? null : iaState.providers.find((p) => p.connected);
      if (iaState.key) { iaState.usedToday += 1; iaState.key.daily.used += 1; } else if (first) first.usedToday += 1;
      return { text: 'Conexão funcionando: estou pronto para ajudar a cuidar do seu PC.', model: first ? first.model.id : iaState.recommended.id, via: first ? first.id : 'gratis', ms: 1180, state: JSON.parse(JSON.stringify(iaState)) };
    }
  });
  // Sala Conversa: várias conversas; responde depois de um instante, mostrando os passos (juntando → perguntando → trocando).
  const conv = { convs: [], atual: null, busy: null, seq: 0 };
  const stepHandlers = new Set();
  const deltaHandlers = new Set();
  const thoughtHandlers = new Set();
  const stepTo = (s) => { for (const fn of stepHandlers) fn(s); };
  const cview = () => { const c = conv.convs.find((x) => x.id === conv.atual); return { atual: conv.atual, convs: conv.convs.map((x) => ({ id: x.id, titulo: x.titulo, at: x.at, n: x.msgs.length, ...(x.fixada ? { fixada: true } : {}) })).sort((a, b) => (b.fixada ? 1 : 0) - (a.fixada ? 1 : 0)), conv: c ? { id: c.id, titulo: c.titulo, msgs: c.msgs.slice(), modelo: c.modelo || null } : { id: null, titulo: 'Nova conversa', msgs: [], modelo: null }, busy: conv.busy }; };
  const seedAt = Date.now();
  conv.convs.push({ id: 'cmock1', titulo: 'Por que o jogo travou ontem à noite?', at: seedAt - 86400000, msgs: [{ role: 'user', text: 'Por que o jogo travou ontem à noite?', at: seedAt - 86400000 }, { role: 'assistant', text: 'Ainda é **suspeita**: o disco estava cheio na hora.', at: seedAt - 86390000, model: 'nvidia/nemotron-3-ultra-550b-a55b:free', via: 'gratis', ms: 4100 }] });
  conv.convs.push({ id: 'cmock2', titulo: 'Vale trocar o plano de energia?', at: seedAt - 3 * 86400000, msgs: [{ role: 'user', text: 'Vale trocar o plano de energia?', at: seedAt - 3 * 86400000 }] });
  Object.assign(window.nexoDesktop, {
    conversaGet: async (id) => { if (id && conv.convs.some((c) => c.id === id)) conv.atual = id; return cview(); },
    conversaNew: async () => { conv.atual = null; return cview(); },
    conversaSend: async (id, text, options) => {
      let c = conv.convs.find((x) => x.id === id);
      if (!c) { conv.seq += 1; c = { id: `cnovo${conv.seq}`, titulo: text.slice(0, 80), at: Date.now(), msgs: [] }; conv.convs.unshift(c); }
      else if (options?.refazer) { const last = c.msgs.map((m) => m.role).lastIndexOf('user'); if (last >= 0) c.msgs = c.msgs.slice(0, last); }
      conv.atual = c.id; conv.busy = c.id; const at = Date.now(); c.msgs.push({ role: 'user', text, at }); c.at = at;
      stepTo({ step: 'juntando' }); await wait(500);
      stepTo({ step: 'perguntando', model: 'nvidia/nemotron-3-ultra-550b-a55b:free', via: 'gratis' }); await wait(700);
      stepTo({ step: 'pensando', model: 'nvidia/nemotron-3-ultra-550b-a55b:free', via: 'gratis' });
      // 0.11.16: o raciocínio chega antes ("Pensando… N s") e fica recolhido em "Pensou por N s".
      const why = 'A pessoa quer saber o que já investiguei. Olho a memória: duas investigações abertas.\n\nA do processador foi provada por teste; a da memória ainda é suspeita. Vale sugerir o Laboratório.';
      const thinkAt = Date.now();
      for (const piece of why.split(/(?=\s)/)) { for (const fn of thoughtHandlers) fn({ add: piece }); await wait(window.__mockThinkMs ?? 60); }
      // Fatia 3: a resposta chega palavra por palavra; no meio o Nemotron "cai" e o Gemma continua da mesma frase.
      const full = 'Até agora eu tenho **2 investigações** neste PC:\n\n- Lentidão do processador na terça: **provado** por teste que era o plano de energia.\n- Memória cheia à noite: ainda é **suspeita** (o Chrome aparece junto, mas não testei).\n\nSe quiser, a sala `Laboratório` pode testar a segunda com o PC parado. <script>alert(1)</script>';
      const words = full.split(/(?=\s)/);
      const cut = Math.floor(words.length * 0.45);
      for (let i = 0; i < words.length; i += 1) {
        if (i === cut) { stepTo({ step: 'retomando', model: 'google/gemma-4-31b-it:free', via: 'gratis' }); await wait(window.__mockSwapMs ?? 1400); }
        for (const fn of deltaHandlers) fn({ add: words[i] });
        await wait(window.__mockWordMs ?? 45);
      }
      const reply = { role: 'assistant', at: Date.now(), model: 'google/gemma-4-31b-it:free', via: 'gratis', ms: Date.now() - at, writers: ['nvidia/nemotron-3-ultra-550b-a55b:free', 'google/gemma-4-31b-it:free'], resumed: 1, text: full, pensamento: why, pensouMs: Date.now() - thinkAt };
      c.msgs.push(reply); conv.busy = null; return { ...cview(), reply };
    },
    conversaControl: async (id, text, answer) => {
      let c = conv.convs.find((x) => x.id === id);
      if (!c) { conv.seq += 1; c = { id: `cnovo${conv.seq}`, titulo: text.slice(0, 80), at: Date.now(), msgs: [] }; conv.convs.unshift(c); }
      conv.atual = c.id; const at = Date.now(); const reply = { role: 'assistant', text: answer, at, model: 'Nexo', via: 'local' };
      c.msgs.push({ role: 'user', text, at }, reply); c.at = at; return { ...cview(), reply };
    },
    conversaCancel: async () => ({ ok: false }),
    conversaDelete: async (id) => { conv.convs = conv.convs.filter((c) => c.id !== id); if (conv.atual === id) conv.atual = null; return cview(); },
    conversaRename: async (id, t) => { const c = conv.convs.find((x) => x.id === id); if (c) c.titulo = t; return cview(); },
    conversaRate: async (id, i, voto) => { const c = conv.convs.find((x) => x.id === id); if (c?.msgs[i]) { if (voto) c.msgs[i].voto = voto; else delete c.msgs[i].voto; } return cview(); },
    conversaPreview: async () => ({ pack: 'PC: sistema Windows_NT 10.0.26100, processador AMD Ryzen 7 5800X3D (16 threads), 32 GB de RAM.\nAgora: processador 12%, memória 48%.\nCortex: memória desde 01/11; 28 dias observando; 1 relação provada por teste.', identity: '' }),
    onConversaStep: (fn) => { stepHandlers.add(fn); return () => stepHandlers.delete(fn); },
    onConversaDelta: (fn) => { deltaHandlers.add(fn); return () => deltaHandlers.delete(fn); },
    onConversaThought: (fn) => { thoughtHandlers.add(fn); return () => thoughtHandlers.delete(fn); },
    conversaPin: async (id, on) => { const c = conv.convs.find((x) => x.id === id); if (c) { if (on) c.fixada = true; else delete c.fixada; } return cview(); },
    conversaModel: async (id, prefer) => { const c = conv.convs.find((x) => x.id === id); if (c) c.modelo = prefer === 'auto' ? null : prefer; return cview(); },
    conversaExport: async () => ({ ok: true, file: 'C:\\Users\\voce\\Documents\\cortex-conversa.md' }),
    conversaOpenLink: async () => ({ ok: true })
  });
  Object.assign(window.nexoDesktop, {
    getConnections: async () => JSON.parse(JSON.stringify(conn)),
    connectSteam: async (id) => { Object.assign(conn.steam, { connected: true, steamId: id, personaName: 'Viajante' }); return JSON.parse(JSON.stringify(conn)); },
    disconnectSteam: async () => { Object.assign(conn.steam, { connected: false, signedIn: false, steamId: null, personaName: null, owned: null, visible: null }); return JSON.parse(JSON.stringify(conn)); },
    signInSteam: async () => { await wait(800); Object.assign(conn.steam, { connected: true, signedIn: true, steamId: '76561198000000001', personaName: 'Viajante', owned: 214, visible: true }); return JSON.parse(JSON.stringify(conn)); },
    setSteamKey: async () => JSON.parse(JSON.stringify(conn)),
    scanGames: async () => { await wait(500); return games; }, listGames: async () => games, launchGame: async () => ({ ok: true }), revealGame: async () => ({ ok: true }),
    setGameCover: async () => ({ canceled: true }), addGame: async () => ({ canceled: true }), removeManualGame: async () => ({ games }), onGamesUpdated: () => () => {},
    getSettings: async () => ({ ...settings }), setSettings: async (patch) => { Object.assign(settings, patch); listeners.settings.forEach((cb) => cb({ ...settings })); return { ...settings }; },
    onSettingsChanged: (cb) => { listeners.settings.add(cb); return () => listeners.settings.delete(cb); }, onWatchGame: () => () => {}, currentWatchedGame: async () => null,
    // Página do jogo: loja, conquistas e novidades de exemplo (o formato que o processo principal devolve).
    getGameDetails: async (id) => {
      if (!settings.onlineCovers) return { consent: false };
      await wait(300);
      const game = games.find((item) => item.id === id) || games[0];
      const shot = (hue) => cover(game.name, hue, 120);
      return {
        consent: true, appid: 1234560, matched: game.source !== 'steam',
        store: { appid: 1234560, description: `${game.name} é um jogo de exemplo da prévia.`, about: 'Texto longo da loja, só para a prévia.', developers: ['Estúdio Exemplo'], publishers: ['Editora Exemplo'], release: '12 de mar. de 2024', comingSoon: false,
          genres: ['Ação', 'Aventura', 'Indie', 'RPG'], price: 'R$ 59,99', recommendations: 12345, achievementsTotal: 3, controller: 'partial', screenshots: [{ thumb: shot(30), full: shot(30) }, { thumb: shot(200), full: shot(200) }],
          categories: ['Um jogador', 'Conquistas da Steam'], requirements: { minimum: 'SO: Windows 10\nMemória: 8 GB', recommended: 'SO: Windows 11\nMemória: 16 GB' }, header: shot(260), metacritic: 64 },
        achievements: { state: 'ok', unlocked: 1, total: 3, list: [
          { name: 'Primeiros passos', description: 'Termine o tutorial.', icon: shot(120), achieved: true, unlockedAt: Date.now() - 3 * 86400000, percent: 71.5, hidden: false },
          { name: 'Raridade', description: 'Algo difícil.', icon: null, achieved: false, unlockedAt: null, percent: 2.4, hidden: false },
          { name: 'Segredo', description: '', icon: null, achieved: false, unlockedAt: null, percent: null, hidden: true }] },
        news: [{ kind: 'atualizacao', date: Date.now() - 86400000, source: 'Steam', title: 'Atualização 1.2', summary: 'Correções e desempenho.', url: 'https://store.steampowered.com/news/' },
          { kind: 'noticia', date: null, source: 'Blog', title: 'Notícia', summary: 'Algo aconteceu.', url: null }]
      };
    },
    getFpsAccess: async () => ({ platform: 'win32', inToken: false, member: false, admin: false, ready: false, needsRelogin: false }),
    grantFpsAccess: async () => ({ ok: true, changed: true, declined: false, access: { platform: 'win32', inToken: false, member: true, admin: false, ready: false, needsRelogin: true } }), revokeFpsAccess: async () => ({ ok: true }),
    getSystemFacts: async () => ({ platform: 'win32', memory: [{ speed: 3600, configured: 2666, capacity: 16e9 }, { speed: 3600, configured: 2666, capacity: 16e9 }], displays: [{ name: 'NVIDIA GeForce RTX 4060', current: 60, max: 165 }], hags: 2, gameMode: 1, capture: 1, vbs: 2, hvci: true }),
    getAccount: async () => account, signIn: async () => { await wait(600); account = { ...account, profile: { name: 'Sam Exemplo', email: 'voce@exemplo.com', signedInAt: Date.now() } }; return account; },
    signOut: async () => { account = { ...account, profile: null }; return account; }, importOAuthConfig: async () => account,
    getLabStatus: async () => ({ running: false, pending: false, platform: 'win32', space: NexoLab.SPACE }),
    scanSystem: async () => { await wait(500); return { supported: true, scannedAt: Date.now(), ...window.__scanPreview }; },
    reportError: (payload) => { (window.__errors = window.__errors || []).push(payload); },
    listErrors: async () => ({ total: 3, dir: 'C:\\Users\\<usuário>\\AppData\\Roaming\\nexo-device-care\\logs', groups: [
      { signature: 'a1', level: 'erro', source: 'interface', message: "Cannot read properties of undefined (reading 'devices')", context: '{"tela":"hardware"}', count: 2, firstAt: Date.now() - 3600000, lastAt: Date.now() - 60000, versions: ['0.8.1'], stack: "TypeError: Cannot read properties of undefined (reading 'devices')\n    at renderSensorExplorer (view-hardware.js:62:20)" },
      { signature: 'b2', level: 'aviso', source: 'ipc', message: 'Você recusou a permissão do Windows; os ajustes do sistema não foram aplicados.', context: '{"acao":"scan:apply"}', count: 1, firstAt: Date.now() - 7200000, lastAt: Date.now() - 7200000, versions: ['0.8.1'], stack: '' }] }),
    exportErrors: async () => 'Nexo Device Care 0.8.1 (win32) · 3 ocorrência(s)',
    // Servidor do Nexo na prévia: sincronização e telemetria desligadas até a pessoa ligar, erros sempre ligados; um "outro PC" de exemplo para trazer dados.
    ...(() => {
      const cloud = { sync: false, telemetry: false, errors: true, errorEmail: true, asked: false, count: true, lastPulseDay: new Date().toISOString().slice(0, 10), connected: false, admin: false, lastSyncAt: null };
      const view = () => ({ configured: true, ...cloud, email: cloud.connected ? account.profile?.email || null : null, deviceId: 'pc-previa0001' });
      const other = { deviceId: 'pc-notebook01', name: 'NOTEBOOK-SALA', sections: ['atividade', 'perfil', 'preferencias', 'preferenciasapp', 'sessoes'], size: 48210, appVersion: '0.9.0', updatedAt: Date.now() - 5 * 3600000, current: false };
      return {
        cloudStatus: async () => view(),
        cloudSet: async (patch) => { for (const key of ['telemetry', 'errorEmail', 'asked', 'count']) if (typeof patch[key] === 'boolean') { cloud[key] = patch[key]; } return view(); },
        cloudConnect: async () => { if (!account.profile) { throw new Error('Entre com o Google primeiro.'); } await wait(700); Object.assign(cloud, { connected: true, sync: true, admin: new URLSearchParams(location.search).has('admin') }); return view(); },
        cloudDisconnect: async () => { Object.assign(cloud, { connected: false, sync: false, admin: false }); return view(); },
        cloudDeleteRemote: async () => { await wait(400); Object.assign(cloud, { connected: false, sync: false, admin: false, lastSyncAt: null }); return view(); },
        cloudPush: async (sections) => { await wait(300); cloud.lastSyncAt = Date.now(); window.__pushed = sections; return { ok: true, size: JSON.stringify(sections).length }; },
        cloudDevices: async () => ({ devices: [{ ...other }, { deviceId: 'pc-previa0001', name: 'ESTE-PC', sections: ['atividade', 'perfil', 'preferencias', 'sessoes'], size: 12000, appVersion: '0.9.0', updatedAt: cloud.lastSyncAt || Date.now(), current: true }] }),
        cloudPull: async (_id, only) => { await wait(500); const all = { perfil: 'jogos', preferencias: { effects: 'full', liveRate: 'balanced' }, atividade: [{ title: 'Raio-X aplicado', detail: '3 ajustes no NOTEBOOK-SALA', timestamp: Date.now() - 4 * 3600000 }], sessoes: [] }; return { deviceId: other.deviceId, name: other.name, sections: Object.fromEntries(Object.entries(all).filter(([name]) => !only?.length || only.includes(name))) }; },
        cloudForget: async () => ({ ok: true }),
        cloudTelemetry: async (usage) => { window.__telemetry = usage; return { sent: cloud.telemetry }; },
        cloudSendErrors: async () => ({ sent: 0 }),
        cloudAdmin: async () => ({ ok: true })
      };
    })(),
    clearErrors: async () => ({ ok: true }), openErrorFolder: async () => ({ ok: true }),
    applyTweaks: async () => { await wait(600); return { ok: true, failed: [], after: null }; },
    // Teste com reinício na prévia: o motor de verdade (src/reboot-test.js); "reiniciar" simula um boot medido.
    rebootStatus: async () => rebootView(),
    rebootStart: async (options) => { reboot.state = NexoRebootTest.createPlan({ ...options, now: Date.now() - 10 }); return rebootView(); },
    rebootRestart: async () => { simulateBoot(); return { ok: true }; },
    rebootAbortRestart: async () => ({ ok: true }),
    rebootContinue: async () => rebootView(),
    rebootCancel: async () => { if (reboot.state) { reboot.state = { ...reboot.state, status: 'cancelled', kept: 'A', applied: 'A', finishedAt: Date.now(), result: reboot.state.boots.length >= 2 ? NexoRebootTest.verdict(reboot.state) : null }; reboot.history.unshift(reboot.state); } return rebootView(); },
    rebootAck: async () => { if (reboot.state) { reboot.state.journaled = true; } return { ok: true }; },
    onRebootProgress: (cb) => { reboot.listeners.add(cb); return () => reboot.listeners.delete(cb); },
    onRebootStatus: () => () => {}, onRebootShow: () => () => {},
    labPreflight: async () => ({ platform: 'win32', onBattery: false, tempC: 47, cpuLoad: 9, pending: false, knobs: Object.fromEntries(NexoLab.SPACE.map((knob) => [knob.id, { available: knob.id !== 'boostpol', current: knob.values[0] }])) }),
    cancelLab: async () => { cancelled = true; return { ok: true }; }, recoverLab: async () => ({ recovered: false }), onLabRecovered: () => () => {},
    onLabEvent: (cb) => { listeners.lab.add(cb); return () => listeners.lab.delete(cb); },
    // Cortex: as funções vêm do cortexMock (no começo deste arquivo).
    adoptLab: async () => ({ guid: 'x', name: 'Nexo — Ajustado (simulado)', before: { guid: 'a', name: 'Equilibrado' } }),
    // Prévia: o motor de verdade (src/lab.js) com um PC simulado, rápido, para ver a interface como ela é.
    runLab: async (options) => {
      cancelled = false;
      const emit = (event) => listeners.lab.forEach((cb) => cb(event));
      const baseline = Object.fromEntries(NexoLab.SPACE.map((knob) => [knob.id, knob.values[knob.values.length - 1]]));
      let config = { ...baseline };
      let seed = 3;
      const noise = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - 0.5) * 0.012; };
      const effect = (bench) => {
        let gain = 1;
        if (['burst', 'latency'].includes(bench) && config.minstate === 100) gain *= 1.07;
        if (bench === 'latency' && config.idlestatemax === 1) gain *= 1.12;
        if (bench === 'disk' && config.aspm === 0) gain *= 1.09;
        if (bench === 'single' && config.boostmode === 2) gain *= 1.04;
        if (bench === 'multi' && config.boostmode === 2) gain *= 0.95;
        return gain;
      };
      const system = {
        now: () => Date.now(), sleep: (ms) => wait(Math.min(ms, 30)),
        preflight: async () => ({ platform: 'win32', onBattery: false, tempC: 47, cpuLoad: 9, pending: false, hybrid: false, knobs: Object.fromEntries(NexoLab.SPACE.map((knob) => [knob.id, { available: true, current: baseline[knob.id] }])) }),
        createRestorePoint: async () => { await wait(300); return { ok: true, created: true }; },
        begin: async () => { await wait(200); }, readConfig: async () => ({ ...baseline }),
        apply: async (changes) => { for (const change of changes) config[change.id] = change.value; },
        bench: async (bench) => { await wait(25); if (cancelled) { throw new NexoLab.GuardError('cancelado', 'Você cancelou o teste.'); } return 100 * effect(bench) * (1 + noise()); },
        sample: async () => ({ tempC: 55, onBattery: false, cpuLoad: 20 }), errorEventsSince: async () => 0,
        restore: async () => { config = { ...baseline }; await wait(200); return { ok: true }; },
        adopt: async (cfg) => ({ guid: 'adj', name: 'Nexo — Ajustado (simulado)', before: { guid: 'a', name: 'Equilibrado' }, config: cfg }),
        finish: async () => {}
      };
      const result = await NexoLab.run(system, { ...options, limits: { budgetMs: (options.budgetMin || 30) * 60000 }, emit: (event) => emit(event.type === 'done' ? { type: 'done' } : event) });
      return result;
    },
    openStoreUrl: async () => ({ ok: true })
  });
})();
// ---- Linux (simulado): abra dev/preview.html?linux
if (window.__nexoPlatform === 'linux') {
  Object.assign(window.nexoDesktop, {
    getLabStatus: async () => ({ running: false, pending: false, platform: 'linux', space: NexoLab.LINUX_SPACE }),
    getFpsStatus: async () => ({ available: true, source: 'mangohud', name: 'MangoHud', platform: 'linux', launchOption: 'MANGOHUD_CONFIG="output_folder=/home/voce/.config/Nexo Device Care/mangohud,autostart_log=1,log_interval=0" mangohud %command%' }),
    getFpsAccess: async () => ({ platform: 'linux', ready: true, inToken: true, member: false, admin: false, needsRelogin: false }),
    listPowerPlans: async () => [{ guid: 'power-saver', name: 'Economia de energia', active: false }, { guid: 'balanced', name: 'Equilibrado', active: true }, { guid: 'performance', name: 'Desempenho', active: false }],
    getSystemFacts: async () => ({ platform: 'linux', session: 'wayland', kernel: '6.11.5', powerProfile: 'balanced', ppd: true, mangohud: true, gamemode: false, governor: 'powersave' }),
    listDrives: async () => [{ driveLetter: '/', name: '/ (sistema)', fileSystem: 'btrfs', sizeBytes: 953e9, usedBytes: 512e9, freeBytes: 441e9, usedPercent: 54 }, { driveLetter: '/mnt/Jogos', name: '/mnt/Jogos', fileSystem: 'ext4', sizeBytes: 2e12, usedBytes: 1.1e12, freeBytes: 0.9e12, usedPercent: 55 }]
  });
}
// ---- Análise profunda (simulada com os módulos de verdade: NexoHardware + NexoDeep) ----
// Prévia acelerada (~16 s); dev/preview.html?deep=real roda no tempo real (60 s ou mais).
(function () {
  const speed = /[?&]deep=real/.test(location.search) ? 1 : 0.22;
  const progressListeners = new Set();
  const wakeListeners = new Set();
  const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms * speed); });
  let state = null;
  let saved = null;
  const GB = 1024 ** 3;
  const inventory = {
    platform: 'win32',
    cpu: { name: 'AMD Ryzen 7 5700X3D 8-Core Processor', manufacturer: 'AuthenticAMD', cores: 8, threads: 16, baseMHz: 3000 },
    board: { manufacturer: 'ASUSTeK COMPUTER INC.', product: 'TUF GAMING B550M-PLUS (WI-FI)' }, bios: { vendor: 'American Megatrends Inc.', version: '3404', date: '2024-02-21' },
    system: { manufacturer: 'System manufacturer', model: 'System Product Name', chassis: [3] },
    memory: { modules: [{ capacity: 8 * GB, speed: 2133, configured: 2133, manufacturer: 'G Skill Intl', part: 'F4-3600C16-8GVKC', type: 26, formFactor: 8, locator: 'DIMM_A2', bank: 'BANK 1' }, { capacity: 8 * GB, speed: 2133, configured: 2133, manufacturer: 'G Skill Intl', part: 'F4-3600C16-8GVKC', type: 26, formFactor: 8, locator: 'DIMM_B2', bank: 'BANK 3' }], slots: 4 },
    gpus: [{ name: 'NVIDIA GeForce RTX 4060 Ti', vendorId: '10DE', deviceId: '2803', driverVersion: '32.0.15.8180', driverDate: '2026-09-18', vramBytes: 8 * GB, link: { curSpeed: 1, maxSpeed: 4, curWidth: 8, maxWidth: 8 } }],
    nvme: [{ name: 'Controlador NVM Express padrão', link: { curSpeed: 3, maxSpeed: 4, curWidth: 4, maxWidth: 4 } }],
    displays: [{ adapter: 'NVIDIA GeForce RTX 4060 Ti', name: 'LG ULTRAGEAR', output: 'DisplayPort', width: 2560, height: 1440, hz: 165, maxHz: 165, primary: true }],
    disks: [{ model: 'KINGSTON SNV2S1000G', media: 'SSD', bus: 'NVMe', size: 1e12, health: 'Healthy', system: true }, { model: 'ST2000DM008-2FR102', media: 'HDD', bus: 'SATA', size: 2e12, health: 'Healthy', rpm: 7200 }],
    network: [{ name: 'Wi-Fi', description: 'Realtek RTL8852BE WiFi 6 802.11ax PCIe Adapter', up: true, linkMbps: 960, kind: 'wifi', wifi: { signal: 82, standard: '802.11ax', band: 5 } }],
    os: { platform: 'win32', caption: 'Microsoft Windows 11 Pro', build: 26100 }
  };
  const procs = new Map([[4100, { name: 'RobloxPlayerBeta', path: 'C:\\Users\\voce\\AppData\\Local\\Roblox\\Versions\\v\\RobloxPlayerBeta.exe', window: true }], [4200, { name: 'steamwebhelper' }], [4300, { name: 'chrome' }], [4301, { name: 'chrome' }], [4400, { name: 'Discord' }], [4500, { name: 'wallpaper64' }], [4600, { name: 'MsMpEng' }], [4700, { name: 'Nexo Device Care' }], [4800, { name: 'svchost' }]]);
  const services = new Map([[4800, ['DoSvc']]]);
  const ticks = Array.from({ length: 11 }, (_, i) => ({ kind: 'tick', i, t: Date.now() + i * 3000,
    procs: [{ pid: 4100, cpu: 24, io: 2e5, mem: 1.9e9 }, { pid: 4200, cpu: 1.2, io: 0, mem: 4e8 }, { pid: 4300, cpu: i % 3 ? 3.2 : 11, io: 1e5, mem: 1.4e9 }, { pid: 4301, cpu: 1.1, io: 0, mem: 6e8 }, { pid: 4400, cpu: 2.6, io: 0, mem: 5e8 }, { pid: 4500, cpu: 0.8, io: 0, mem: 2e8 }, { pid: 4600, cpu: 0.4, io: 0, mem: 2e8 }, { pid: 4700, cpu: 1.4, io: 0, mem: 3e8 }, { pid: 4800, cpu: 1.6, io: 6e6, mem: 6e7 }],
    gpu: [{ pid: 4100, util: 78, engine: '3D', d3: 78 }, { pid: 4400, util: 4, engine: '3D', d3: 4 }, { pid: 4500, util: 6, engine: '3D', d3: 6 }],
    cpu: { total: 36, dpc: 0.6, irq: 0.2, maxFreq: 100, limit: 0 }, mem: { availMB: 6100, hardFaults: 12, commit: 14e9, limit: 26e9 }, disk: { busy: 14, queue: 0.1 }, sys: { queue: 0.4 } }));
  const push = () => { const copy = JSON.parse(JSON.stringify(state)); progressListeners.forEach((cb) => cb(copy)); };
  const facts = (node, text, level = 'info') => { state.facts.push({ node, text, level }); state.facts = state.facts.slice(-5); push(); };
  const go = (index, action) => { state.stageIndex = index; state.action = action; push(); };
  const nodes = (map) => { Object.assign(state.nodes, map); push(); };
  Object.assign(window.nexoDesktop, {
    onAnalysisProgress: (cb) => { progressListeners.add(cb); return () => progressListeners.delete(cb); },
    onGpuWake: (cb) => { wakeListeners.add(cb); return () => wakeListeners.delete(cb); },
    getDeepAnalysisStatus: async () => (state && state.status === 'running' ? JSON.parse(JSON.stringify(state)) : null),
    getLastDeepAnalysis: async () => saved,
    cancelDeepAnalysis: async () => { if (state) state.cancel = true; return { ok: true }; },
    runDeepAnalysis: async () => {
      const startedAt = Date.now();
      state = { status: 'running', stageIndex: 0, total: NexoDeep.STAGES.length, nodes: Object.fromEntries(NexoDeep.NODES.map((n) => [n.id, 'pending'])), facts: [], action: 'começando…', elapsedMs: 0, minMs: NexoDeep.MIN_TOTAL_MS };
      const tick = setInterval(() => { state.elapsedMs = (Date.now() - startedAt) / speed; }, 250);
      const stop = () => { clearInterval(tick); state.status = 'cancelled'; push(); return { cancelled: true }; };
      const profile = NexoHardware.identify(inventory);
      const lines = NexoHardware.factLines(profile);
      state.names = NexoHardware.shortNames(profile);
      const pick = (node) => lines.filter((line) => line.node === node);
      nodes({ cpu: 'active', board: 'active' }); go(0, 'lendo processador, placa-mãe, memória, vídeo, discos e rede…');
      await wait(2500); facts('cpu', pick('cpu')[0].text); nodes({ cpu: 'done' });
      await wait(1800); go(0, 'decodificando o chipset da placa-mãe…'); facts('board', pick('board')[0].text);
      await wait(1500); facts('board', 'B550: PCIe 4.0 no slot da placa de vídeo e no primeiro M.2; 3.0 nos demais'); nodes({ board: 'done', memory: 'seen', gpu: 'seen', disk: 'seen', network: 'seen', windows: 'seen' });
      if (state.cancel) return stop();
      // Memória: o teste de estabilidade.
      nodes({ memory: 'active' }); go(1, 'conferindo pentes, canais e a velocidade nominal…');
      await wait(1500); facts('memory', pick('memory')[0].text);
      await wait(1500); facts('memory', 'F4-3600C16-8GVKC: vendido para 3600 CL16');
      const patterns = ['endereço', 'xadrez', 'xadrez inverso', 'aleatório', 'bits andando'];
      for (let pass = 1; pass <= 10; pass += 1) { if (state.cancel) return stop(); go(1, `teste de estabilidade da memória: passada ${pass} (${patterns[(pass - 1) % 5]}) em 2 GB · nenhum erro`); await wait(1000); }
      facts('memory', '2 GB testados em 10 passadas: nenhum erro', 'ok');
      await wait(1200); facts('memory', 'Memória abaixo da velocidade da caixa: 2133 em vez de 3600', 'warn'); nodes({ memory: 'warn' });
      if (state.cancel) return stop();
      // Vídeo: a placa sob carga.
      nodes({ gpu: 'active' }); go(2, 'lendo placas de vídeo, drivers e monitores…');
      await wait(1600); facts('gpu', pick('gpu')[0].text);
      wakeListeners.forEach((cb) => cb({ ms: 8000 }));
      for (let i = 0; i < 6; i += 1) { if (state.cancel) return stop(); go(2, `placa de vídeo trabalhando · ${58 + i * 3} °C · ${1815 + i * 6} MHz · ${150 + i * 4} W · faltam ${45 - i * 7} s`); await wait(1300); }
      facts('gpu', 'sob carga: 73 °C, 1.845 MHz');
      await wait(1200); go(2, 'comparando a taxa do monitor com o máximo que ele aceita…'); facts('gpu', 'Monitor na taxa máxima (165 Hz)', 'ok'); nodes({ gpu: 'done' });
      // Disco: gravação de verdade.
      nodes({ disk: 'active' }); go(3, 'conferindo tipo, saúde e link dos discos…');
      await wait(1400); facts('disk', pick('disk')[0].text);
      for (let mb = 32; mb <= 256; mb += 64) { go(3, `gravando no disco: ${mb} MB…`); await wait(700); }
      go(3, 'gravações pequenas confirmadas: 150…'); await wait(1200);
      facts('disk', 'gravação: 2.140 MB/s · resposta 0,4 ms', 'ok'); nodes({ disk: 'done' });
      if (state.cancel) return stop();
      // Drivers.
      nodes({ board: 'active' }); go(4, 'lendo os drivers instalados de cada peça…');
      await wait(1500); facts('board', 'vídeo: NVIDIA GeForce RTX 3060 32.0.15.6094 (ago de 2026)');
      await wait(1300); facts('board', 'rede: Realtek RTL8852BE WiFi 6 6001.15.152.100 (fev de 2022)');
      await wait(1300); facts('board', '118 drivers conferidos'); nodes({ board: 'done' });
      // Windows: eventos.
      nodes({ windows: 'active' }); go(5, 'lendo 30 dias de eventos do sistema…');
      await wait(1700); facts('windows', 'Windows 11 24H2');
      await wait(1600); facts('windows', '30 dias: nenhuma tela azul', 'ok');
      await wait(1400); go(5, 'conferindo reinício pendente, inicialização e plano de energia…'); facts('windows', 'O Windows está esperando reiniciar', 'warn'); nodes({ windows: 'warn' });
      if (state.cancel) return stop();
      // Rede: um minuto medindo.
      nodes({ network: 'active' }); go(6, 'medindo a rede: roteador, internet e DNS…');
      await wait(1200); facts('network', pick('network')[0].text);
      for (let i = 0; i <= 90; i += 15) { go(6, `medindo a rede: ${i} de 90 pacotes até a internet…`); await wait(700); }
      go(6, 'conferindo DNS, proxy e a abertura de um site…'); await wait(1400);
      facts('network', 'internet: 14 ms · oscila 2,1 ms · perdeu 0%', 'ok'); nodes({ network: 'done' });
      // O que roda por trás.
      go(7, 'observando o que roda por trás (o próprio Nexo, jogos e launchers ficam de fora)…');
      for (let i = 1; i <= 10; i += 1) {
        if (state.cancel) return stop();
        await wait(1500);
        state.observed = { done: i * 3, of: 30, seconds: i * 9 };
        if (i === 1) facts(null, 'Roblox aberto: é o jogo, fica fora da lista de culpados');
        if (i === 3) facts(null, 'Navegador (chrome): 5,6% do processador', 'warn');
        go(7, `observando o que roda por trás: leitura ${i * 3} de 30`);
      }
      // Teste de carga.
      nodes({ cpu: 'active' });
      for (let left = 75; left > 0; left -= 15) { if (state.cancel) return stop(); go(8, `todos os núcleos no máximo · ${62 + (75 - left) / 5} °C · faltam ${left} s`); await wait(1500); }
      go(8, 'um núcleo só, para ver o turbo…'); await wait(2500); nodes({ cpu: 'done' });
      facts('cpu', 'sob carga: 71 °C, 4.080 MHz em todos os núcleos');
      // Juntando as pistas.
      go(9, 'conferindo se algo errou durante os testes…'); await wait(1500);
      go(9, 'relacionando 31 pistas de todas as etapas…'); facts(null, 'nenhum erro de hardware durante os testes', 'ok');
      await wait(1800); facts(null, '3 ponto(s) para ajustar, sem sinal de defeito', 'info');
      await wait(1200);
      clearInterval(tick);
      const observation = NexoDeep.summarizeObservation({ ticks, procs, services, selfPids: new Set([4700]), classify: NexoSession.classifyForeground, memoryTotalBytes: 16 * GB });
      const load = { multiSeconds: 10, bench: { multi: 4120, single: 612, threads: 15 }, clock: { allCoreMHz: 4080, singleMHz: 4110, startMHz: 4090, endMHz: 4070, dropPct: 0.5 }, limits: { maxFreqAvg: 100, perfLimitPeak: 0 }, temps: { cpuIdle: 42, cpuPeak: 71, gpuPeak: 58 }, gpu: { pcieGen: 4, pcieGenMax: 4, pcieGenHostMax: 4, pcieWidth: 8, pcieWidthMax: 8, clockMHz: 2655, clockMaxMHz: 2655, bar1MB: 8192, vramMB: 8188 }, links: [] };
      const health = { platform: 'win32', events: { bugcheck: { count: 0 }, unexpected: { count: 0 }, tdr: { count: 0 }, disk: { count: 0 }, storReset: { count: 0 }, ntfs: { count: 0 }, firmwareLimit: { count: 0 }, appCrash: { count: 2 }, updateFail: { count: 0 } }, wheaIds: [], crashes: [], rebootPending: { update: true }, fastStartup: true, lastBoot: new Date(Date.now() - 3 * 86400e3).toISOString(), pagefile: { automatic: true, files: [] }, software: ['AMD Chipset Software'], vcacheService: false, gameBar: true };
      // ?crash na prévia: um PC com telas azuis, para ver a causa provável (memória errando no teste).
      const crashy = /[?&]crash/.test(location.search);
      if (crashy) Object.assign(health, { events: { ...health.events, bugcheck: { count: 3, last: new Date(Date.now() - 2 * 86400e3).toISOString() } }, bugCodes: [{ code: '0x0000001a', count: 2 }, { code: '0x0000003b', count: 1 }], powerLoss: { bugcheck: 3, button: 2, silent: 0, sleep: 0 } });
      const tests = {
        memtest: { testedMB: 2048, passes: 10, errors: crashy ? 6 : 0, samples: crashy ? [{ bits: 1 }] : [], bandwidthMBs: 8800 },
        gpuStress: NexoDeep.summarizeGpuStress({ samples: [58, 61, 64, 67, 70, 73].map((temp, i) => ({ temp, clock: 1815 + i * 6, power: 150 + i * 4, powerLimit: 170, limits: { power: i > 3, thermal: false } })), seconds: 45 }),
        diskTest: { ok: true, sizeMB: 256, seqWriteMBs: 2140, latency: { p50Ms: 0.4, p99Ms: 1.9, maxMs: 7.2 } },
        drivers: NexoDeep.summarizeDrivers([{ name: 'NVIDIA GeForce RTX 3060', cls: 'DISPLAY', provider: 'NVIDIA', version: '32.0.15.6094', date: '2026-08-12', signed: true }, { name: 'Realtek RTL8852BE WiFi 6 802.11ax PCIe Adapter', cls: 'NET', provider: 'Realtek Semiconductor Corp.', maker: 'Realtek', version: '6001.15.152.100', date: '2022-02-10', signed: true }, { name: 'Realtek High Definition Audio', cls: 'MEDIA', provider: 'Realtek', version: '6.0.9235.1', date: '2021-09-01', signed: true }], Date.now()),
        network: { gateway: NexoDeep.summarizePings([3.1, 2.9, 3.4, 3.0, 6.2, 3.1], 0), internet: NexoDeep.summarizePings([14, 15, 13.8, 14.6, 21, 14.2], 0), doctor: null },
        during: { whea: 0, tdr: 0, disk: 0, gpu: 0 }
      };
      const findings = NexoDeep.buildFindings({ profile, health, facts: { hags: 2, historical: 0, gameMode: 1 }, observation, load, drives: [{ driveLetter: 'C', system: true, sizeBytes: 1e12, freeBytes: 3.1e11 }], startup: Array.from({ length: 9 }, (_, i) => ({ name: `App ${i}` })), ...tests });
      const report = { id: 'mock', at: Date.now(), durationMs: Math.max(NexoDeep.MIN_TOTAL_MS, (Date.now() - startedAt) / speed), platform: 'win32', onBattery: false, profile, lines, health, observation, load, findings, tests: { ...tests, drivers: tests.drivers.groups }, score: NexoDeep.healthScore(findings), history: [{ at: Date.now() - 20 * 86400e3, score: 52 }, { at: Date.now() - 9 * 86400e3, score: 58 }, { at: Date.now(), score: NexoDeep.healthScore(findings) }], comparison: saved ? NexoDeep.compareRuns(NexoDeep.runRecord({ at: Date.now(), profile, load, findings, observation }), NexoDeep.runRecord({ at: saved.at, profile, load: { ...load, bench: { multi: 4300, single: 620 } }, findings: saved.findings, observation })) : null };
      state.status = 'done'; state.stageIndex = NexoDeep.STAGES.length; push();
      saved = report;
      return report;
    }
  });

  /* Otimizar este PC (prévia): o plano e a execução usam o motor de verdade (src/optimizer.js) com um PC simulado. */
  const optListeners = new Set();
  const optEmit = (event) => optListeners.forEach((cb) => cb(event));
  const opt = (id, label, current, currentKind, options, extra = {}) => ({ id, label, available: true, values: options.find((o) => o.label === current)?.values || [null], current, currentKind, options, evidence: 'medido', risk: 'baixo', reboot: 'nao', admin: false, ...extra });
  const O = (label, values, kind = 'alternativa') => ({ label, values, kind });
  /*
   * O PC da prévia: a placa ASUS de sempre (pacotes pela consulta da ASUS). Com ?pc=dell vira um Dell XPS 15 (catálogo da
   * Dell e aviso de BIOS) e com ?pc=dell-off a fonte da Dell fora do ar.
   */
  function mockPc() {
    const which = new URLSearchParams(location.search).get('pc') || '';
    const dell = which.startsWith('dell');
    const pkg = (id, title, category, version, driverVersion, date, url, kind, size, hw) => ({ id: `${dell ? 'dell' : 'asus'}-${id}`, source: dell ? 'dell' : 'asus', title, category, version, driverVersion, date, url, fileName: url.split('/').pop(), kind, size, hardwareIds: hw, signers: [] });
    const packages = dell ? [
      pkg('R1VKP', 'Realtek High Definition Audio Driver', 'Audio', '6.0.9700.1, A05', '6.0.9700.1', '2026-10-02', 'https://dl.dell.com/FOLDER11223344M/1/Realtek-High-Definition-Audio-Driver_R1VKP_WIN64_6.0.9700.1_A05.exe', 'exe', 352718840, ['HDAUDIO\\FUNC_01&VEN_10EC&DEV_0897&SUBSYS_10280BEB']),
      pkg('7CHKN', 'Intel Serial IO Driver', 'Chipset', '30.100.2405.44, A02', null, '2026-08-21', 'https://dl.dell.com/FOLDER11223355M/1/Intel-Serial-IO-Driver_7CHKN_WIN64_30.100.2405.44_A02.exe', 'exe', 5242880, ['PCI\\VEN_8086&DEV_7AF8']),
      pkg('W1FI6', 'Intel AX211 Wi-Fi Driver', 'Network', '23.80.0.4, A08', '23.80.0.4', '2026-09-30', 'https://dl.dell.com/FOLDER11223399M/1/Intel-AX211-WiFi-Driver_W1FI6_WIN64_23.80.0.4_A08.exe', 'exe', 41943040, ['PCI\\VEN_8086&DEV_51F1&SUBSYS_00948086'])
    ] : [
      pkg('a1', 'Realtek Audio Driver', 'Audio', 'V6.0.9700.1', '6.0.9700.1', '2026-10-02', 'https://dlcdnets.asus.com/pub/ASUS/mb/03CHIPSET/Realtek_Audio_6.0.9700.1.zip', 'zip', 440401920, ['HDAUDIO\\FUNC_01&VEN_10EC&DEV_0897&SUBSYS_10438882']),
      pkg('c1', 'Intel Serial IO Driver', 'Chipset', 'V30.100.2405.44 (WHQL)', null, '2026-08-21', 'https://dlcdnets.asus.com/pub/ASUS/mb/03CHIPSET/Intel_SerialIO_30.100.2405.44.zip', 'zip', 5242880, ['PCI\\VEN_8086&DEV_7AF8']),
      pkg('w1', 'Intel Wi-Fi Driver', 'WIRELESS', 'V23.80.0.4', '23.80.0.4', '2026-09-30', 'https://dlcdnets.asus.com/pub/ASUS/mb/08WIRELESS/Intel_WiFi_23.80.0.4.zip', 'zip', 41943040, ['PCI\\VEN_8086&DEV_51F1&SUBSYS_00948086'])
    ];
    const oem = dell
      ? { oem: 'dell', label: 'Dell XPS 15 9530', key: '0BEB', at: Date.now() - 4 * 60 * 1000, packages: which === 'dell-off' ? [] : packages, bios: { version: '1.14.0', date: '2026-09-15' }, ...(which === 'dell-off' ? { error: { source: 'dell', stage: 'index', code: 'network' } } : {}) }
      : { oem: 'asus', label: 'ASUS TUF GAMING B760M-PLUS WIFI', key: 'TUF GAMING B760M-PLUS WIFI', at: Date.now() - 4 * 60 * 1000, packages };
    const board = dell
      ? { maker: 'Dell Inc.', product: '0XYZ', systemMaker: 'Dell Inc.', model: 'XPS 15 9530', mobile: true, sku: '0BEB', version: '', bios: '1.10.0' }
      : { maker: 'ASUSTeK COMPUTER INC.', product: 'TUF GAMING B760M-PLUS WIFI', systemMaker: 'System manufacturer', model: 'System Product Name', mobile: false };
    return { oem, board, sub: dell ? '10280BEB' : '10438882' };
  }
  function mockDrivers() {
    const pc = mockPc();
    const d = (name, cls, provider, version, date, ids) => ({ name, cls, provider, maker: provider, version, date, ids: ids || null, signed: true });
    // ?gpu=amd: placa de vídeo AMD (o botão abre a página da AMD escondida e instala sozinho).
    const amdGpu = new URLSearchParams(location.search).get('gpu') === 'amd';
    return {
      platform: 'win32', at: Date.now(),
      devices: [
        amdGpu ? d('AMD Radeon RX 7800 XT', 'DISPLAY', 'Advanced Micro Devices, Inc.', '32.0.21025.1024', '2025-09-01', '1002:747E') : d('NVIDIA GeForce RTX 4070 SUPER', 'DISPLAY', 'NVIDIA', '32.0.15.6614', '2025-10-30', '10DE:2783'),
        d('Intel(R) UHD Graphics 770', 'DISPLAY', 'Intel Corporation', '31.0.101.4502', '2023-06-10', '8086:4680'),
        d('Realtek Gaming 2.5GbE Family Controller', 'NET', 'Realtek', '10.50.511.2021', '2021-05-11', '10EC:8125'),
        { ...d('Intel(R) Wi-Fi 6E AX211 160MHz', 'NET', 'Microsoft', '22.0.0.1', '2022-01-01', '8086:51F1'), hwids: ['PCI\\VEN_8086&DEV_51F1&SUBSYS_00948086&REV_01'] },
        d('WAN Miniport (IP)', 'NET', 'Microsoft', '10.0.22621.1', '2006-06-21'),
        { ...d('Realtek(R) Audio', 'MEDIA', 'Realtek Semiconductor Corp.', '6.0.9235.1', '2021-09-01'), hwids: [`HDAUDIO\\FUNC_01&VEN_10EC&DEV_0897&SUBSYS_${pc.sub}`] },
        d('NVIDIA High Definition Audio', 'MEDIA', 'NVIDIA', '1.4.0.1', '2024-01-01'),
        d('Intel(R) Management Engine Interface #1', 'SYSTEM', 'Intel', '2229.1.4.0', '2022-07-18'),
        d('Intel(R) SMBus - 7AA3', 'SYSTEM', 'INTEL', '10.1.18793.8276', '2018-03-15'),
        { ...d('Intel(R) Serial IO I2C Host Controller - 7AF8', 'SYSTEM', 'Intel Corporation', '30.100.2221.20', '2022-05-30'), hwids: ['PCI\\VEN_8086&DEV_7AF8&REV_11'] },
        d('Standard NVM Express Controller', 'SCSIADAPTER', 'Microsoft', '10.0.22621.3672', '2006-06-21'),
        d('Intel(R) Wireless Bluetooth(R)', 'BLUETOOTH', 'Intel Corporation', '23.60.0.1', '2024-06-20'),
        d('Elgato HD60 X', 'MEDIA', 'Elgato', '1.4.0.0', '2023-11-02', '0FD9:0082'),
        d('Parsec Virtual Display Adapter', 'DISPLAY', 'Parsec Cloud, Inc.', '0.45.0.0', '2023-02-10')
      ],
      others: [
        d('Logitech G502 HERO Gaming Mouse', 'MOUSE', 'Logitech', '1.1.48.0', '2024-03-12', '046D:C08B'),
        d('Razer Huntsman Mini', 'KEYBOARD', 'Razer Inc', '3.5.1.0', '2019-08-20', '1532:0257'),
        d('8BitDo Ultimate Controller', 'HIDCLASS', '8BitDo', '1.0.2.0', '2023-11-02', '2DC8:3106'),
        d('EPSON L3250 Series', 'PRINTER', 'EPSON', '3.1.0.0', '2022-02-15', '04B8:1188'),
        d('Wacom Tablet', 'HIDCLASS', 'Wacom Technology', '6.4.5.4', '2024-09-01', '056A:0374')
      ],
      generic: 94,
      runtimes: {
        os: { build: 22631, name: 'Windows 11 Pro', display: '23H2' },
        board: pc.board,
        vc: { x64: '14.44.35211.00', x86: null, arm64: null },
        uninstall: [{ name: 'Microsoft Visual C++ 2010  x64 Redistributable - 10.0.40219', version: '10.0.40219' }, { name: 'Microsoft Visual C++ 2013 Redistributable (x64) - 12.0.40664', version: '12.0.40664' }, { name: 'NVIDIA PhysX System Software 9.23.1019', version: '9.23.1019' }],
        dx: { d3dx9: false, xinput13: true, x3daudio: true }, netfx: 533320, desktop: ['8.0.11', '9.0.6'], vulkan: '1.4.303.0', amd: null,
        missing: [{ name: 'Dispositivo PCI', code: 28, cls: '', ids: '8086:7AE8' }]
      },
      latest: {
        nvidia: { modern: { version: '621.14', date: '2026-11-04', name: 'GeForce Game Ready Driver', details: 'https://www.nvidia.com/en-us/drivers/details/283968/', download: 'https://us.download.nvidia.com/Windows/621.14/621.14-desktop-win10-win11-64bit-international-dch-whql.exe', size: '1.04 GB', gameReady: ['Neon Tide', 'Warhammer 40,000: Dawn of War IV', 'Aurora Drift'] } },
        dotnetFiles: { '9.0': { version: '9.0.23', url: 'https://builds.dotnet.microsoft.com/dotnet/WindowsDesktop/9.0.23/windowsdesktop-runtime-9.0.23-win-x64.exe', sha512: 'a'.repeat(128) } },
        dotnet: { '9.0': { latest: '9.0.23', phase: 'eol', eol: '2026-11-10' }, '8.0': { latest: '8.0.34', phase: 'eol', eol: '2026-11-10' } },
        oem: pc.oem
      }
    };
  }
  const mockScan = { items: [
    opt('gamedvr', 'Gravação em segundo plano', 'Ligada', 'padrao', [O('Ligada', [1, 1], 'padrao'), O('Desligada', [0, 0], 'recomendado')], { reboot: 'sessao' }),
    opt('gamemode', 'Modo de Jogo', 'Desligado', 'alternativa', [O('Ligado', [1], 'recomendado'), O('Desligado', [0])]),
    opt('deliveryopt', 'Otimização de Entrega', 'Também de outros PCs', 'padrao', [O('Também de outros PCs', [null], 'padrao'), O('Só da Microsoft', [0], 'recomendado')], { admin: true }),
    opt('powerthrottling', 'Limitação de energia em segundo plano', 'Padrão do Windows', 'padrao', [O('Padrão do Windows', [null], 'padrao'), O('Desligada', [1])], { admin: true, reboot: 'reiniciar' }),
    opt('lastaccess', 'Data de último acesso (NTFS)', 'Ligada', 'padrao', [O('Ligada', [2147483650], 'padrao'), O('Desligada', [2147483649], 'recomendado')], { admin: true, reboot: 'reiniciar' }),
    opt('edgebg', 'Edge rodando escondido', 'Roda escondido', 'padrao', [O('Roda escondido', [null], 'padrao'), O('Não roda escondido', [0, 0], 'recomendado')], { admin: true }),
    opt('suggestions', 'Sugestões e dicas do Windows', 'Ligadas', 'padrao', [O('Ligadas', [1, 1], 'padrao'), O('Desligadas', [0, 0], 'recomendado')], { reboot: 'sessao' }),
    opt('sysresp', 'Reserva para tarefas de fundo', '20%', 'padrao', [O('20%', [20], 'padrao'), O('Mínima (10%)', [10])], { evidence: 'controverso', admin: true, reboot: 'reiniciar' }),
    opt('netthrottle', 'Limite de rede para multimídia', '10 pacotes/ms', 'padrao', [O('10 pacotes/ms', [10], 'padrao'), O('Sem limite', [4294967295])], { evidence: 'controverso', admin: true, reboot: 'reiniciar' })
  ] };
  const mockStartup = [
    { source: 'user-run', name: 'Steam', exe: 'steam.exe', description: 'Steam', enabled: true },
    { source: 'user-run', name: 'EpicGamesLauncher', exe: 'EpicGamesLauncher.exe', description: 'Epic Games Launcher', enabled: true },
    { source: 'user-run', name: 'Discord', exe: 'Update.exe', description: 'Discord', enabled: true },
    { source: 'machine-run', name: 'SecurityHealth', exe: 'SecurityHealthSystray.exe', enabled: true, elevated: true },
    { source: 'user-run', name: 'Spotify', exe: 'Spotify.exe', description: 'Spotify', enabled: true },
    { source: 'machine-run', name: 'RtkAudUService', exe: 'RtkAudUService64.exe', description: 'Realtek HD Audio Universal Service', enabled: true, elevated: true },
    { source: 'user-run', name: 'com.squirrel.Teams.Teams', exe: 'Update.exe', description: 'Microsoft Teams', enabled: true },
    { source: 'user-folder', name: 'iCUE.lnk', exe: 'iCUE.exe', description: 'iCUE', company: 'Corsair', enabled: true }
  ];
  const mockNics = [{ guid: '{11111111-2222-3333-4444-555555555555}', name: 'Realtek RTL8852BE WiFi 6 802.11ax PCIe Adapter', media: 'wifi', props: [{ keyword: 'RoamAggressiveness', value: '2', display: 'Médio', valid: ['0', '1', '2', '3', '4'] }, { keyword: 'RoamingPreferredBandType', value: '0', display: 'Sem preferência', valid: ['0', '1', '2'] }] }];
  const mockNicTweaks = [
    { keyword: 'RoamAggressiveness', media: 'wifi', target: '0', from: ['2', '3', '4'], risk: 'moderado', evidence: 'varia', label: 'Busca por outro roteador (roaming)', why: 'Com o roaming alto, o Wi-Fi para de tempos em tempos para procurar outro ponto de acesso, e o ping dá picos.' },
    { keyword: 'RoamingPreferredBandType', media: 'wifi', target: '2', from: ['0', '1'], risk: 'baixo', evidence: 'varia', label: 'Preferir 5 GHz', why: 'Em 5 GHz há menos interferência de vizinhos e de aparelhos da casa.' }
  ];
  let optPlan = null;
  const publicPlan = (plan) => ({ ...plan, steps: plan.steps.map(({ change, ...step }) => ({ ...step, changes: change?.kind === 'reboot-test' ? change.changes : undefined })) });
  const buildMockPlan = (options = {}) => {
    const game = options.game === 'roblox' ? { name: 'Roblox', exe: 'C:\\Users\\voce\\AppData\\Local\\Roblox\\Versions\\v\\RobloxPlayerBeta.exe', exeName: 'RobloxPlayerBeta.exe' } : null;
    optPlan = NexoOptimizer.buildPlan({ report: { ...saved, plan: NexoDeep.plan(saved.profile, saved.findings) }, scan: mockScan, startup: mockStartup, nics: mockNics, game, power: { active: '381b4222-f694-41f0-9685-ff5bb260df2e' }, nicTweaks: mockNicTweaks, allowRisk: options.allowRisk || 'moderado', sensors: true });
    return optPlan;
  };
  Object.assign(window.nexoDesktop, {
    optimizerGames: async () => [{ key: 'roblox', name: 'Roblox', exeName: 'RobloxPlayerBeta.exe', source: 'roblox' }, { key: 'lib:cs2', name: 'Counter-Strike 2', exeName: 'cs2.exe', source: 'steam' }, { key: 'lib:val', name: 'VALORANT', exeName: 'VALORANT.exe', source: 'riot' }],
    planOptimization: async (options) => { if (!saved) throw new Error('Faça a análise profunda primeiro: o plano sai dela.'); await wait(900); const plan = buildMockPlan(options); return { supported: true, plan: publicPlan(plan), sensors: true, onBattery: false, reportAt: saved.at, startupCount: 8 }; },
    onOptimizerEvent: (cb) => { optListeners.add(cb); return () => optListeners.delete(cb); },
    getOptimizationStatus: async () => ({ running: false }),
    cancelOptimization: async () => { if (window.__optSignal) window.__optSignal.cancelled = true; return { ok: true }; },
    runOptimization: async (options) => {
      const picked = new Set(options.selected || []);
      const plan = { ...optPlan, steps: optPlan.steps.map((step) => ({ ...step, selected: picked.has(step.id) })) };
      const signal = { cancelled: false }; window.__optSignal = signal;
      let phase = 0;
      const system = {
        now: () => Date.now(), preflight: async () => ({ platform: 'win32', onBattery: false, cpuLoad: 8, tempC: 46 }),
        bench: async (name) => { await wait(140); const base = { single: 612, multi: 4120, burst: 900, frames: 1500, latency: 800 }[name] || 1000; return base * (phase ? 1.045 : 1) * (1 + Math.random() * 0.01); },
        ping: async () => { await wait(300); return { gatewayMs: phase ? 2.1 : 3.4 + Math.random() * 0.1, gatewayJitter: phase ? 0.5 : 1.6, internetMs: 18 + Math.random() * 0.3, internetJitter: 1.1 }; },
        apply: async (changes) => { await wait(1500); phase = 1; return { records: changes.map((change, i) => ({ id: 'c' + (i + 1), stepId: change.stepId, ok: true })), restore: { ok: true, created: true, note: '' } }; },
        revert: async (records) => ({ records: records.map((record) => ({ id: record.id, ok: true })) }),
        lab: async () => { for (let i = 1; i <= 6; i += 1) { await wait(700); optEmit({ type: 'lab', event: { type: 'trial', pair: i, pairs: 6 } }); } return { status: 'completed', adopted: { name: 'Nexo — Ajustado', guid: 'x', before: {} }, combination: { compositeDelta: 4.2 }, evidence: {}, tabu: [] }; },
        waitNetwork: async () => { await wait(800); return true; }
      };
      const result = await NexoOptimizer.run(system, plan, { consent: options.consent, allowRisk: options.allowRisk, signal, rounds: 2, emit: optEmit });
      return { ...result, id: 'opt-mock', summary: NexoOptimizer.summarize(result, plan) };
    },
    fixFinding: async ({ ids }) => { await wait(900); const steps = (optPlan || buildMockPlan()).steps.filter((step) => ids.includes(step.id)); return { id: 'fix-mock', status: 'completed', steps: Object.fromEntries(steps.map((step) => [step.id, { status: 'feito', note: '' }])), records: steps.map((step, i) => ({ id: 'c' + i, stepId: step.id, kind: step.kind, title: step.title, risk: step.risk, reboot: step.reboot || 'nao' })) }; },
    revertOptimization: async () => ({ reverted: 1, failed: 0, declined: false, remaining: 0 }),
    restartComputer: async () => ({ ok: true, seconds: 15 }), abortRestart: async () => ({ ok: true }),
    openVendorPage: async () => ({ ok: true }), openMemoryTest: async () => ({ ok: true }),
    // Página de Drivers: um desktop com NVIDIA + vídeo Intel, rede Realtek, Wi-Fi Intel genérico e componentes de jogo.
    scanDrivers: async () => { await wait(1200); return mockDrivers(); },
    // Na prévia não há internet: os ícones oficiais (que o app busca no site de cada fabricante) não aparecem.
    vendorIcons: async () => ({}),
    // Drivers com um clique: download simulado (6 s, no máximo 4 juntos), conferência e instalação.
    ...(() => {
      const listeners = new Set();
      const autoListeners = new Set();
      const items = new Map();
      const queue = [];
      let active = 0;
      const send = (item) => { const out = { ...item }; if (item.phase === 'queued') out.position = queue.indexOf(item.id) + 1; listeners.forEach((cb) => cb(out)); };
      const SIZES = { 'video-': 1.04e9, 'vc-': 25e6, directx9: 3e5, 'dotnet-': 58e6 };
      const sizeOf = (id) => Object.entries(SIZES).find(([k]) => id.startsWith(k))?.[1] || 5e7;
      const pump = () => { while (active < 4 && queue.length) { const item = items.get(queue.shift()); run(item); } queue.forEach((id) => send(items.get(id))); };
      const run = (item) => {
        active += 1;
        const started = Date.now();
        const duration = 6000;
        Object.assign(item, { phase: 'downloading', total: sizeOf(item.id), received: 0 });
        item.timer = setInterval(() => {
          const p = Math.min(1, (Date.now() - started) / duration);
          Object.assign(item, { received: Math.round(item.total * p), speed: Math.round(item.total / (duration / 1000)), eta: Math.ceil((1 - p) * duration / 1000) });
          send(item);
          if (p >= 1) {
            clearInterval(item.timer);
            Object.assign(item, { phase: 'verifying', speed: null, eta: null });
            send(item);
            setTimeout(() => {
              Object.assign(item, { phase: 'ready', signer: /amd/.test(item.id) ? 'Advanced Micro Devices, Inc.' : item.id.startsWith('video-') ? 'NVIDIA Corporation' : 'Microsoft Corporation' });
              send(item); active -= 1; pump();
              if (item.auto) { const opts = item.auto; item.auto = null; api.installDriver(item.id, opts).then((result) => autoListeners.forEach((cb) => cb({ id: item.id, result }))); }
            }, 1200);
          }
        }, 100);
      };
      let chain = Promise.resolve();
      const mockBackups = [{ name: '2026-11-02 21h40', at: Date.now() - 16 * 86400000, count: 298 }];
      const api = {
        onDriverAutoInstalled: (cb) => { autoListeners.add(cb); return () => autoListeners.delete(cb); },
        onDriverDownload: (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
        driverBackups: async () => mockBackups.slice(),
        backupDrivers: async () => { await new Promise((r) => setTimeout(r, 1200)); const d = new Date(); const name = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}h${String(d.getMinutes()).padStart(2, '0')}`; mockBackups.unshift({ name, at: Date.now(), count: 312 }); return { ok: true, name, count: 312, note: '' }; },
        openDriverBackup: async () => ({ ok: true }),
        restoreDriverBackup: async () => { await new Promise((r) => setTimeout(r, 1500)); return { ok: true, restart: true, note: '' }; },
        driverDownloads: async () => [...items.values()].map((item) => ({ ...item, timer: undefined })),
        downloadDriver: async (id, options = {}) => {
          const item = { id, phase: 'queued', received: 0, total: null, speed: null, eta: null, auto: options.install ? { restorePoint: options.restorePoint, window: options.window } : null };
          items.set(id, item);
          // AMD: primeiro a página da AMD (escondida) acha o botão oficial; depois o download de verdade.
          if (/amd/.test(id)) { item.phase = 'site'; send(item); setTimeout(() => { if (item.phase !== 'site') return; item.phase = 'queued'; queue.push(id); pump(); }, 2500); return { ...item }; }
          queue.push(id); send(item); pump(); return { ...item };
        },
        cancelDriverDownload: async (id) => { const item = items.get(id); if (!item) return null; clearInterval(item.timer); if (item.phase === 'site') { item.phase = 'canceled'; send(item); return item; } const at = queue.indexOf(id); if (at >= 0) queue.splice(at, 1); else if (item.phase === 'downloading') { active -= 1; pump(); } item.phase = 'canceled'; send(item); return item; },
        installDriver: async (id, { restorePoint, window } = {}) => {
          const item = items.get(id);
          item.phase = 'install-queued'; send(item);
          const job = chain.then(async () => { item.phase = 'installing'; item.quiet = !window; send(item); await wait(2500); item.phase = 'installed'; send(item); return { ok: true, restart: id.startsWith('video-'), declined: false, restore: restorePoint ? { ok: true, created: true, at: new Date().toISOString() } : null, note: '' }; });
          chain = job.catch(() => {});
          return job;
        },
        showDriverFile: async () => ({ ok: true })
      };
      return api;
    })(),
    afterBootStatus: async () => null,
    runAfterBoot: async () => ({ status: 'completed', comparison: {}, undone: [], rebootAgain: false, log: [] })
  });
})();
