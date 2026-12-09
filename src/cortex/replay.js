/*
 * Cortex aprendendo com o próprio erro (fase 3, 0.11.16). Puro: quem chama lê e grava a memória eterna.
 *
 * Ideia 2, reinvestigar o próprio erro por replay:
 *  - errosParaReplay(previsoes, jaFeitos): previsões confiantes (p >= 0,6) que saíram erradas (y = 0) e ainda não
 *    foram reinvestigadas, a mais antiga primeiro.
 *  - montarCaso(previsao, registros): duas perspectivas. "Da época" só tem o que o Cortex sabia antes do teste (as
 *    hipóteses, a última crença e os experimentos anteriores); nada que veio depois (prova, conclusão, pensamentos
 *    seguintes) entra nela. "Desfecho" tem o resultado e a conclusão.
 *  - reavaliar(caso, { calibrar }): primeiro, só com a perspectiva da época, escolhe a próxima pergunta (o teste que
 *    separa a líder da segunda colocada) e registra a previsão de agora (calibrada pelo placar). Só então compara com o
 *    desfecho. Crenças quase empatadas na época = caso ambíguo: a conclusão pode ser "inconclusiva". Quando a previsão
 *    errada sustentou a conclusão, pede para medir de novo (remedir).
 *
 * Ideia 4, retificar o que dependia de uma conclusão errada:
 *  - retificar(original, nova, dependentes): a conclusão original fica como estava (memória eterna); a retificação
 *    diz o que mudou e por quê, e lista o que dependia dela (ajustes mantidos, propostas, relações) para retestar ou
 *    voltar. O que não dependia dela (outra causa, descoberta independente) não entra.
 *
 * Ideia 6, o que um ajuste pode prejudicar sem perguntar toda hora:
 *  - contextosDaPessoa(uso): o que a pessoa mostrou valorizar (jogos, navegador, edição, chamadas…), pelos programas
 *    que ela usa.
 *  - colateral({ knob, benches, contextos, respostas }): os testes do ajuste que pioraram viram contextos afetados.
 *    Contexto que a pessoa não usa só é informado. Com resposta anterior para o mesmo ajuste e contexto (e a perda não
 *    cresceu mais que o dobro), usa a resposta e diz a evidência. Só o que sobra vira UMA pergunta (as dúvidas do
 *    mesmo ajuste juntas).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoReplay = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  const CONFIANTE = 0.6;
  const EMPATE = 0.15; // diferença entre a líder e a segunda abaixo disso = a época era ambígua
  const finite = (v) => typeof v === 'number' && Number.isFinite(v);
  const pct = (p) => `${Math.round(p * 100)}%`;

  /* ---------------- Ideia 2 ---------------- */

  function errosParaReplay(previsoes, jaFeitos = new Set()) {
    const feitos = jaFeitos instanceof Set ? jaFeitos : new Set(jaFeitos);
    return (Array.isArray(previsoes) ? previsoes : [])
      .filter((r) => r && r.data && r.data.y === 0 && finite(r.data.p) && r.data.p >= CONFIANTE && r.inv != null && !feitos.has(r.id))
      .sort((a, b) => a.id - b.id);
  }

  /** registros: todos os registros da investigação (qualquer tipo), com id e kind. */
  function montarCaso(previsao, registros) {
    const corte = previsao.ref != null ? previsao.ref : previsao.id; // o experimento que a previsão apostou
    const todos = (Array.isArray(registros) ? registros : []).filter((r) => r && r.inv === previsao.inv).sort((a, b) => a.id - b.id);
    const antes = todos.filter((r) => r.id < corte);
    const hipoteses = antes.filter((r) => r.kind === 'hipotese').map((r) => r.data);
    const crenca = antes.filter((r) => r.kind === 'crenca').pop();
    const experimentos = antes.filter((r) => r.kind === 'experimento').map((r) => r.data);
    const depois = todos.filter((r) => r.id >= corte);
    const resultado = depois.find((r) => r.kind === 'experimento' && r.id === corte) || depois.find((r) => r.kind === 'experimento');
    const conclusao = depois.filter((r) => r.kind === 'conclusao').pop() || null;
    return {
      previsao: { id: previsao.id, p: previsao.data.p, expect: previsao.data.expect, lider: previsao.data.lider, action: previsao.data.action, target: previsao.data.target },
      epoca: { hipoteses, crencas: crenca ? crenca.data.beliefs || {} : {}, experimentos },
      desfecho: { resultado: resultado ? resultado.data : null, conclusao: conclusao ? { id: conclusao.id, verdict: conclusao.data.verdict || null } : null }
    };
  }

  function reavaliar(caso, { calibrar = (p) => p } = {}) {
    const ep = caso.epoca;
    const ranking = Object.entries(ep.crencas || {}).filter(([, v]) => finite(v)).sort((a, b) => b[1] - a[1]);
    const [lider, segunda] = ranking;
    const ambigua = !lider || !segunda || lider[1] - segunda[1] < EMPATE;
    // A próxima pergunta (só com o que sabia na época): o teste da segunda colocada que ainda não tinha sido feito.
    const feitos = new Set(ep.experimentos.map((e) => e && e.action && `${e.action.type}:${e.action.target}`));
    const h2 = segunda ? ep.hipoteses.find((h) => h && h.key === segunda[0]) : null;
    const testes = h2 && Array.isArray(h2.tests) ? h2.tests : [];
    const proxima = testes.find((t) => t && !feitos.has(`${t.type}:${t.target}`)) || null;
    const pAntes = caso.previsao.p;
    const pAgora = calibrar(pAntes);
    // Depois de registrar a decisão, o desfecho.
    const verdict = caso.desfecho.conclusao && caso.desfecho.conclusao.verdict;
    const sustentou = Boolean(verdict && verdict.winner && caso.previsao.lider && verdict.winner === caso.previsao.lider);
    let conclusao;
    if (ambigua) conclusao = 'inconclusiva';
    else if (sustentou) conclusao = 'conclusao-em-duvida';
    else conclusao = 'previsao-errada';
    const remedir = sustentou && !ambigua;
    const alvo = caso.previsao.target ? String(caso.previsao.target) : 'o teste';
    const partes = [`Eu dava ${pct(pAntes)} de chance de "${alvo}" dar ${caso.previsao.expect || 'o que eu esperava'}, e errei.`];
    if (finite(pAgora) && Math.abs(pAgora - pAntes) >= 0.05) partes.push(`Com o placar de acerto de hoje eu diria ${pct(pAgora)}.`);
    if (proxima) partes.push(`Com o que eu sabia na época, a pergunta que faltava era testar "${proxima.target}".`);
    if (conclusao === 'inconclusiva') partes.push('Na época as explicações estavam quase empatadas: o caso é ambíguo, não dá para culpar uma só.');
    else if (remedir) partes.push('A conclusão daquela investigação se apoiou nessa aposta: vou medir de novo antes de continuar confiando nela.');
    else partes.push('A conclusão não dependia dessa aposta, então ela continua de pé.');
    return { conclusao, remedir, proxima, pAntes, pAgora, lider: caso.previsao.lider || null, texto: partes.join(' ') };
  }

  /* ---------------- Ideia 4 ---------------- */

  /**
   * original/nova: { id, inv, verdict: { status, winner } }. dependentes: [{ id, kind, knob?, winner?, inv? }] (o que
   * apontava para a conclusão original). -> null quando a nova confirma a original; senão a retificação.
   */
  function retificar(original, nova, dependentes = [], nomeDe = (x) => x) {
    if (!original || !nova || !original.verdict || !nova.verdict) return null;
    const a = original.verdict.winner || null;
    const b = nova.verdict.winner || null;
    if (a === b && original.verdict.status === nova.verdict.status) return null;
    const ligados = (Array.isArray(dependentes) ? dependentes : []).filter((d) => d && (d.inv === original.inv || (a && d.winner === a) || (a && d.knob && `ajuste:${d.knob}` === a)));
    const acoes = ligados.map((d) => ({ id: d.id, kind: d.kind, knob: d.knob || null, acao: d.kind === 'ajuste' || d.kind === 'proposta' || d.kind === 'laboratorio' ? 'retestar' : 'reavaliar' }));
    const de = a ? nomeDe(a) : 'nenhuma causa';
    const para = b ? nomeDe(b) : 'nenhuma causa confirmada';
    const texto = `Retifiquei uma conclusão: eu tinha concluído "${de}", mas medindo de novo deu "${para}". A conclusão antiga continua guardada como era, com esta correção ao lado.${acoes.length ? ` ${acoes.length} ${acoes.length === 1 ? 'coisa dependia' : 'coisas dependiam'} dela e ${acoes.length === 1 ? 'vai ser retestada' : 'vão ser retestadas'}.` : ' Nada dependia dela.'}`;
    return { de: original.id, para: nova.id, inv: original.inv, texto, acoes };
  }

  /* ---------------- Ideia 6 ---------------- */

  // O que cada teste do laboratório representa no uso da pessoa.
  const CONTEXTO_DO_TESTE = {
    frames: 'jogos', latency: 'jogos', timer: 'jogos e áudio', network: 'jogos online e chamadas',
    single: 'navegador e programas do dia a dia', burst: 'navegador e programas do dia a dia', multi: 'edição de vídeo e compilação',
    memory: 'edição de vídeo e compilação', disk: 'abrir programas e copiar arquivos'
  };
  const USO = [
    { re: /chrome|msedge|firefox|opera|brave|vivaldi/i, contexto: 'navegador e programas do dia a dia' },
    { re: /capcut|premiere|resolve|vegas|afterfx|blender|obs64|obs32|handbrake|kdenlive|shotcut/i, contexto: 'edição de vídeo e compilação' },
    { re: /discord|teams|zoom|skype/i, contexto: 'jogos online e chamadas' },
    { re: /code|devenv|idea64|msbuild|cargo|node/i, contexto: 'edição de vídeo e compilação' },
    { re: /explorer|winrar|7z/i, contexto: 'abrir programas e copiar arquivos' }
  ];
  /** uso: { programas: [nome.exe…], jogos: número de sessões de jogo } -> Set de contextos que a pessoa usa. */
  function contextosDaPessoa(uso = {}) {
    const out = new Set();
    if (finite(uso.jogos) && uso.jogos > 0) { out.add('jogos'); out.add('jogos e áudio'); }
    for (const p of Array.isArray(uso.programas) ? uso.programas : []) for (const u of USO) if (u.re.test(String(p))) out.add(u.contexto);
    return out;
  }

  /**
   * benches: { teste: { verdict, deltaPct } } do último teste do ajuste. respostas: [{ knob, contexto, resposta:
   * 'tudo-bem' | 'importa', perdaPct }]. -> { informar: [...], usar: [...], pergunta: { texto, contextos } | null,
   * evitar: bool }
   */
  function colateral({ knob, label = knob, benches = {}, contextos = new Set(), respostas = [] } = {}) {
    const afetados = new Map(); // contexto -> maior perda em %
    for (const [teste, r] of Object.entries(benches || {})) {
      if (!r || r.verdict !== 'piorou') continue;
      const ctx = CONTEXTO_DO_TESTE[teste];
      if (!ctx) continue;
      const perda = finite(r.deltaPct) ? Math.abs(r.deltaPct) : 0;
      afetados.set(ctx, Math.max(afetados.get(ctx) || 0, perda));
    }
    const informar = []; const usar = []; const falta = [];
    let evitar = false;
    for (const [ctx, perda] of afetados) {
      if (!contextos.has(ctx)) { informar.push({ contexto: ctx, perdaPct: perda, texto: `Piora um pouco em ${ctx} (${perda.toFixed(1).replace('.', ',')}%), que você quase não usa neste PC.` }); continue; }
      const antes = (Array.isArray(respostas) ? respostas : []).filter((x) => x && x.knob === knob && x.contexto === ctx).pop();
      // A resposta antiga vale enquanto a perda não passar do dobro da que a pessoa aceitou (algo relevante mudou).
      if (antes && (!finite(antes.perdaPct) || perda <= Math.max(1, antes.perdaPct * 2))) {
        usar.push({ contexto: ctx, perdaPct: perda, resposta: antes.resposta, texto: antes.resposta === 'importa' ? `Você disse que ${ctx} importa: não recomendo manter este ajuste.` : `Você já disse que tudo bem perder um pouco em ${ctx} por este ajuste (perda medida: ${perda.toFixed(1).replace('.', ',')}%).` });
        if (antes.resposta === 'importa') evitar = true;
      } else falta.push({ contexto: ctx, perdaPct: perda });
    }
    const pergunta = falta.length ? {
      knob,
      contextos: falta,
      texto: `“${label}” deixou o PC mais rápido no geral, mas piorou ${falta.map((f) => `${f.contexto} (${f.perdaPct.toFixed(1).replace('.', ',')}%)`).join(' e ')}, que você usa. Tudo bem manter assim?`
    } : null;
    return { informar, usar, pergunta, evitar };
  }

  return { CONFIANTE, EMPATE, CONTEXTO_DO_TESTE, errosParaReplay, montarCaso, reavaliar, retificar, contextosDaPessoa, colateral };
});
