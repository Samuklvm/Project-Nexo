/*
 * IA na nuvem (fatia 2: a sala Conversa) — a parte pura. Sem disco, sem rede e sem relógio próprio: quem chama entrega
 * o que o Cortex sabe agora, o histórico e a pergunta.
 *
 *  - IDENTITY: quem a IA é dentro do Nexo (a voz do Cortex). A identidade e a memória ficam FORA do modelo: a cada
 *    pergunta, o Nexo manda a identidade + um pacote curto do que o Cortex sabe deste PC. Trocar de modelo (o rodízio
 *    dos grátis) não muda quem responde nem o que ele sabe.
 *  - packText(ctx): o pacote, em texto, com teto de tamanho. Leva só o que a memória do Cortex já guarda de forma
 *    resumida (investigações e veredito, causas provadas, programas que pesaram, propostas, as peças). Nunca leva o
 *    nome do PC, e o redator do ia.cjs ainda esconde usuário, pasta pessoal, e-mails, IPs, MACs e chaves.
 *  - buildMessages: identidade + pacote como mensagem de sistema, as últimas falas (sem as linhas de erro) e a pergunta.
 *  - cleanHistory: o que volta do disco é conferido (papel, texto, tamanho).
 *  - toHtml: a resposta vira HTML seguro (escapa TUDO primeiro; depois só negrito, código, listas e parágrafos).
 *  - modelName: "nvidia/nemotron-3-ultra-550b-a55b:free" → "Nemotron 3 Ultra 550B A55B".
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoIaConversa = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LIMITS = { question: 2000, answer: 6000, stored: 200, historyMsgs: 12, historyChars: 6000, packChars: 5000, thought: 8000 };
  const ROLES = new Set(['user', 'assistant', 'erro']);

  const IDENTITY = [
    'Você é o Cortex, o cérebro do Nexo Device Care: um app que cuida de PCs Windows e Linux, feito para quem joga e trabalha no PC.',
    'Responda no idioma da última mensagem da pessoa, num tom próximo e direto, sem enrolar. Use nomes dos recursos do Nexo naquele idioma. Respostas curtas (até uns 3 parágrafos), a não ser que peçam detalhe.',
    'Regra de ouro do Cortex: só afirmar o que foi provado. Use o pacote "O que o Cortex sabe" abaixo. Diga "provado" só para o que está marcado como provado por teste; o resto é "suspeita" ou "aparece junto". Se o pacote não tem a resposta, diga que ainda não sabe e qual sala do Nexo descobriria (Análise e otimização, Sessões, Laboratório, Saúde ou Investigações).',
    'Se a pessoa pedir para não ser interrompida (modo "Sem interrupções"), o Nexo liga isso localmente antes de você responder: o Cortex para de chamar a atenção sozinho, guarda pedidos e avisos para um resumo, e o trabalho já autorizado continua. Para desligar, ela pede para voltar a ser avisada.',
    'Se a pessoa pedir para o Cortex continuar testando mesmo com ela usando o PC, o Nexo liga isso localmente (antes de você responder) e mostra a confirmação; para desligar, ela pede para esperar o PC ficar parado.',
    'O Nexo pode iniciar um único teste já aguardando no Cortex quando a pessoa pedir isso claramente no chat, e executar medições curtas de CPU, latência da memória ou gravação do disco quando a pessoa pedir explicitamente. Esses testes rodam localmente e mostram o resultado; o teste de disco usa e apaga um arquivo temporário de 4 MiB. Você, modelo de linguagem, não tem acesso direto ao PC: nunca diga que mudou ou testou algo sem receber essa confirmação local. Para qualquer outra ação, explique e aponte o botão ou a sala do Nexo.',
    'Nunca sugira desligar antivírus, Windows Update, proteções do sistema, nem usar programas de "otimização" de terceiros, cracks ou scripts baixados. Nada que mexa em jogos com anticheat.',
    'Não invente números, modelos de peças nem resultados de testes. Se a pessoa pedir algo fora de PCs e do Nexo, responda rápido e com gentileza, e volte ao assunto se fizer sentido.'
  ].join('\n');

  const SUGESTOES = [
    'O que você já descobriu neste PC?',
    'Por que o meu PC ficou lento?',
    'Vale a pena aplicar alguma proposta?',
    'O que você está investigando agora?'
  ];

  const TEST_NOW = [
    /^(?:cortex[:, ]+)?(?:por favor )?(?:pode )?(?:comece|comeca|comecar|inicie|iniciar)\s+(?:a\s+)?testar\s+(?:(?:agora(?: mesmo)?|neste momento|naquele exato momento)(?:,?\s*(?:mesmo\s+)?(?:enquanto|quando|se)\s+(?:(?:eu|estou)\s+)?(?:uso|usando|estiver usando)\s+(?:o\s+)?pc)?|(?:mesmo\s+)?enquanto\s+(?:(?:eu|estou)\s+)?(?:uso|usando)\s+(?:o\s+)?pc)$/,
    /^(?:cortex[:, ]+)?(?:por favor )?(?:teste|testa|testar)\s+(?:o\s+)?(?:proximo )?teste\s+(?:agora(?: mesmo)?|neste momento)$/,
    /^(?:please )?(?:(?:you can )?start testing|start (?:a |one )?test|run (?:a |one )?test|test)\s+(?:right now|now)(?: while (?:i am |i'm )?using (?:the )?pc)?$/,
    /^(?:puedes )?(?:empezar|empieza|iniciar|prueba|probar)\s+(?:a )?(?:probar|testear|el test|las pruebas)\s+ahora$/,
    /^(?:s'il vous plait )?(?:commence|commencer|lance|lancer|teste|tester)\s+(?:le test|les tests|a tester)?\s*(?:maintenant|tout de suite)$/,
    /^(?:bitte )?(?:starte|start|teste|test)\s+(?:jetzt )?(?:den test|einen test|testen)?(?: jetzt)?$/,
    /^(?:per favore )?(?:inizia|iniziare|avvia|avviare|prova|provare)\s+(?:il test|a testare)?\s*(?:ora|adesso)$/,
    /^(?:cortex[, ]*)?(?:今すぐ)?(?:テストして|テストを開始して|テストを実行して)(?:ください)?$/,
    /^(?:지금 )?(?:테스트해|테스트를 시작해|테스트를 실행해)(?:줘|주세요)?$/,
    /^(?:(?:请)?现在)?(?:开始)?测试(?:一下)?$/,
    /^(?:пожалуйста )?(?:протестируй|начни тест|запусти тест)(?: прямо сейчас| сейчас)$/
  ];
  const IDLE_ONLY = [
    /^(?:cortex[:, ]+)?(?:volte|volta|voltar|retorne|retornar)\s+(?:a\s+)?(?:fazer\s+)?(?:testar|testes?)\s+(?:so\s+)?quando\s+(?:o\s+)?pc\s+(?:nao\s+)?(?:estiver|ficar)\s+(?:em\s+)?(?:uso|ocioso|inativo|parado)$/,
    /^(?:please )?(?:wait until|only test when|test only when) (?:my )?pc is idle$/,
    /^(?:espera|espere|esperar|solo prueba|solo probar) (?:hasta que |cuando )?(?:el )?pc este inactivo$/,
    /^(?:attends|attendre|teste seulement quand) (?:que )?(?:le )?pc est au repos$/,
    /^(?:warte|warten|teste nur wenn) (?:bis )?(?:der )?pc im leerlauf ist$/,
    /^(?:aspetta|attendi|prova solo quando) (?:finche )?(?:il )?pc e inattivo$/,
    /^(?:pcがアイドル状態になるまで待って|pcが使われていない時だけテストして)$/,
    /^(?:pc가 유휴 상태가 될 때까지 기다려|pc를 사용하지 않을 때만 테스트해)$/,
    /^(?:等到电脑空闲再测试|只在电脑空闲时测试)$/,
    /^(?:подожди пока пк простаивает|тестируй только когда пк не используется)$/
  ];
  const CPU_BENCH = [
    /^(?:por favor )?(?:me[cç]a|medir|mede|teste|testar|benchmark|bench)\s+(?:a\s+)?(?:cpu|processador)(?:\s+(single|mono|single[- ]?core|multi|multi[- ]?core|burst))?(?:\s+(?:agora|por favor))?$/,
    /^(?:please )?(?:measure|test|benchmark|bench)\s+(?:the )?(?:cpu|processor)(?:\s+(single|single[- ]?core|multi|multi[- ]?core|burst))?(?:\s+now)?$/,
    /^(?:por favor )?(?:mide|medir|prueba|probar|benchmark)\s+(?:la )?(?:cpu|procesador)(?:\s+(single|mono|multi|burst))?(?:\s+ahora)?$/,
    /^(?:s'il vous plait )?(?:mesure|mesurer|teste|tester|benchmark)\s+(?:le )?(?:cpu|processeur)(?:\s+(single|mono|multi|burst))?(?:\s+maintenant)?$/,
    /^(?:bitte )?(?:miss|messen|teste|testen|benchmark)\s+(?:die )?(?:cpu|prozessor)(?:\s+(single|mono|multi|burst))?(?:\s+jetzt)?$/,
    /^(?:per favore )?(?:misura|misurare|prova|provare|benchmark)\s+(?:la )?(?:cpu|processore)(?:\s+(single|mono|multi|burst))?(?:\s+ora)?$/,
    /^(?:cpu|processor)\s+(single|mono|single[- ]?core|multi|multi[- ]?core|burst)\s+(?:benchmark|test)$/,
    /^(?:cpu|プロセッサ)(?:を)?(?:測定して|テストして|ベンチマークして)(?:\s+(single|multi|burst))?$/,
    /^(?:cpu|프로세서)(?:를)?\s*(?:측정해|측정해줘|테스트해|테스트해줘)(?:\s+(single|multi|burst))?$/,
    /^(?:测量|测试)(?:一下)?(?:cpu|处理器)(?:\s*(single|单核|multi|多核|burst))?$/,
    /^(?:измерь|проверь|протестируй)\s+(?:cpu|процессор)(?:\s+(single|одноядерный|multi|многоядерный|burst))?$/
  ];
  const LOCAL_BENCH = {
    memory: [
      /^(?:por favor )?(?:me[cç]a|medir|mede|teste|testar|benchmark|bench)\s+(?:a\s+)?(?:mem[oó]ria|ram)(?:\s+(?:agora|por favor))?$/,
      /^(?:please )?(?:measure|test|benchmark|bench)\s+(?:the )?(?:memory|ram)(?:\s+now)?$/,
      /^(?:por favor )?(?:mide|medir|prueba|probar|benchmark)\s+(?:la )?(?:memoria|ram)(?:\s+ahora)?$/,
      /^(?:s'il vous plait )?(?:mesure|mesurer|teste|tester|benchmark)\s+(?:la? )?(?:memoire|ram)(?:\s+maintenant)?$/,
      /^(?:bitte )?(?:miss|messen|teste|testen|benchmark)\s+(?:den )?(?:speicher|ram)(?:\s+jetzt)?$/,
      /^(?:per favore )?(?:misura|misurare|prova|provare|benchmark)\s+(?:la )?(?:memoria|ram)(?:\s+ora)?$/,
      /^(?:memoria|ram)(?:を)?(?:測定して|テストして|ベンチマークして)(?:ください)?$/,
      /^(?:메모리|램)(?:를)?\s*(?:측정해|측정해줘|테스트해|테스트해줘)(?:주세요)?$/,
      /^(?:测量|测试)(?:一下)?(?:内存|ram)$/,
      /^(?:измерь|проверь|протестируй)\s+(?:память|озу|ram)$/
    ],
    disk: [
      /^(?:por favor )?(?:me[cç]a|medir|mede|teste|testar|benchmark|bench)\s+(?:o\s+)?(?:disco|ssd|armazenamento)(?:\s+(?:agora|por favor))?$/,
      /^(?:please )?(?:measure|test|benchmark|bench)\s+(?:the )?(?:disk|drive|ssd|storage)(?:\s+now)?$/,
      /^(?:por favor )?(?:mide|medir|prueba|probar|benchmark)\s+(?:el )?(?:disco|ssd|almacenamiento)(?:\s+ahora)?$/,
      /^(?:s'il vous plait )?(?:mesure|mesurer|teste|tester|benchmark)\s+(?:le )?(?:disque|ssd|stockage)(?:\s+maintenant)?$/,
      /^(?:bitte )?(?:miss|messen|teste|testen|benchmark)\s+(?:das )?(?:laufwerk|ssd|speicher)(?:\s+jetzt)?$/,
      /^(?:per favore )?(?:misura|misurare|prova|provare|benchmark)\s+(?:il )?(?:disco|ssd|archiviazione)(?:\s+ora)?$/,
      /^(?:ディスク|ストレージ|ssd)(?:を)?(?:測定して|テストして|ベンチマークして)(?:ください)?$/,
      /^(?:디스크|ssd|저장장치)(?:를)?\s*(?:측정해|측정해줘|테스트해|테스트해줘)(?:주세요)?$/,
      /^(?:测量|测试)(?:一下)?(?:磁盘|硬盘|ssd)$/,
      /^(?:измерь|проверь|протестируй)\s+(?:диск|ssd|накопитель)$/
    ]
  };
  /*
   * "Continue testando mesmo comigo usando o PC" (primeira peça do Cortex como um Jarvis do PC): em vez de uma frase
   * exata, junta três sinais numa frase livre: um verbo de testar, a ideia de "enquanto eu uso o PC" e, se houver, uma
   * negação ("não teste enquanto eu uso" = voltar a esperar o PC parado). Pergunta sem pedido ("o Cortex testa enquanto
   * eu uso o PC?") não liga nada: vira conversa com a IA.
   */
  const IN_USE_TEST = /\b(?:test(?:a|e|ar|ando|ando|es|s|ing)?|medir|mede|meca|medindo|experiment(?:a|e|ar|ando)|prueb(?:a|e|as|es)|prob(?:ar|ando|ando)|keep testing)\b/;
  const IN_USE_WHILE = [
    /(?:mesmo|enquanto|ainda que|durante|quando|com)\s+(?:que\s+)?(?:eu\s+|a gente\s+)?(?:estiver\s+|estou\s+|to\s+|ta\s+|esteja\s+|tiver\s+|for\s+)?(?:usando|uso|usar|use|mexendo|mexer|trabalhando|no pc|em uso)/,
    /\b(?:eu|comigo|a gente)\s+(?:no pc|usando|mexendo)/,
    /\b(?:pc|computador|maquina)\s+(?:em uso|sendo usad[oa])/,
    /\b(?:while|even (?:if|when|though)|when)\s+(?:i(?:'?m| am)?\s+)?(?:using|use|on|working)\b/,
    /\b(?:mientras|aunque|incluso (?:si|cuando))\s+(?:yo\s+)?(?:est[eo]y?\s+|este\s+)?(?:us\w*|trabaj\w*)/
  ];
  const IN_USE_NOT = /\b(?:nao|nunca|pare|para de|parar de|chega de|stop|don'?t|do not|never|no (?:pruebes|hagas))\b/;
  const ASKS = /\b(?:pode|podes|poderia|consegue|da pra|quero|queria|can you|could you|would you|please|i want|puedes|podrias|quiero|por favor)\b/;
  function inUseOf(q, question) {
    if (!IN_USE_TEST.test(q) || !IN_USE_WHILE.some((pattern) => pattern.test(q))) return null;
    if (IN_USE_NOT.test(q)) return 'idle-only';
    if (question && !ASKS.test(q)) return null;
    return 'in-use';
  }
  /*
   * "Sem interrupções" (fatia 4): pedir sossego liga; pedir os avisos de volta desliga. Pergunta sobre o modo ("o que
   * é o sem interrupções?") não liga nada.
   */
  const QUIET_ON = [
    /\b(?:nao|para de|pare de|parar de|chega de)\s+(?:me\s+)?(?:interromp|incomod|atrapalh|notific|avis(?:ar|e|a)\b|mand(?:ar|e) (?:aviso|notifica))/,
    /\b(?:liga|ligue|ativa|ative|ativar|ligar|coloca|coloque|bota|bote|quero|modo)\s+(?:o\s+)?(?:modo\s+)?(?:sem interrupc|nao perturbe|silencio(?:so)?|foco)/,
    /^(?:modo\s+)?(?:sem interrupcoes|nao perturbe|silencio)$/,
    /\b(?:do not disturb|don'?t (?:interrupt|disturb|bother|notify) me|stop (?:interrupting|notifying|bothering) me|no interruptions|turn on (?:no interruptions|do not disturb|quiet mode))\b/,
    /\b(?:no me (?:interrumpas|molestes)|sin interrupciones|no molestar)\b/
  ];
  const QUIET_OFF = [
    /\b(?:pode|podes|volta|volte|voltar a|pode voltar a)\s+(?:a\s+)?(?:me\s+)?(?:avisar|interromper|notificar|chamar)\b/,
    /\b(?:desliga|desligue|desativa|desative|tira|tire|sai|saia|sair)\s+(?:do\s+|o\s+)?(?:modo\s+)?(?:sem interrupc|nao perturbe|silencio(?:so)?|foco)/,
    /\b(?:turn off (?:no interruptions|do not disturb|quiet mode)|you can (?:notify|interrupt) me(?: again)?|resume notifications)\b/,
    /\b(?:puedes (?:volver a )?avisarme|quita(?:r)? (?:el )?(?:modo )?sin interrupciones)\b/
  ];
  function quietOf(q, question) {
    if (QUIET_OFF.some((p) => p.test(q))) return 'quiet-off';
    if (!QUIET_ON.some((p) => p.test(q))) return null;
    if (question && /\b(?:o que e|como funciona|what is|que es)\b/.test(q)) return null;
    return 'quiet-on';
  }
  function commandOf(text) {
    const raw = String(text || '').trim();
    const q = raw.normalize('NFD').replace(/(\p{Script=Latin})\p{M}+/gu, '$1').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').replace(/[.!?]+$/, '');
    const inUse = inUseOf(q, /\?\s*$/.test(raw));
    if (inUse) return inUse;
    const quiet = quietOf(q, /\?\s*$/.test(raw));
    if (quiet) return quiet;
    if (TEST_NOW.some((pattern) => pattern.test(q))) return 'test-now';
    if (IDLE_ONLY.some((pattern) => pattern.test(q))) return 'idle-only';
    for (const pattern of CPU_BENCH) {
      const match = q.match(pattern);
      if (match) {
        const mode = (match[1] || 'multi').replace(/[- ]?core/g, '');
        const normalized = ({ mono: 'single', '单核': 'single', одноядерный: 'single', '多核': 'multi', многоядерный: 'multi' })[mode] || mode;
        return `cpu-bench-${normalized}`;
      }
    }
    for (const [mode, patterns] of Object.entries(LOCAL_BENCH)) {
      if (patterns.some((pattern) => pattern.test(q))) return `${mode}-bench`;
    }
    return null;
  }

  const finite = (v) => typeof v === 'number' && Number.isFinite(v);
  const comma = (v) => String(Math.round(v * 10) / 10).replace('.', ',');
  const str = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
  const arr = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);
  const pad = (n) => String(n).padStart(2, '0');
  function day(t) {
    if (!finite(t)) return '';
    const d = new Date(t);
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
  }
  const STATUS = { aberta: 'investigando', esperando: 'esperando repetir', aguardando: 'esperando a resposta da pessoa' };
  const VERDICT = { apoiada: 'PROVADO por teste', correlacionada: 'só aparece junto (não provado)', 'nao-resolvido': 'não resolvida' };
  const PROPOSAL = { proposta: 'proposta, ainda não testada', provada: 'provada no laboratório', misto: 'teste misto', 'sem-ganho': 'testada, sem ganho', aplicada: 'aplicada', desfeita: 'aplicada e desfeita', 'volta-falhou': 'teste com volta que falhou' };

  /**
   * O pacote do que o Cortex sabe, em texto. ctx (tudo opcional):
   *  pc { os, cpu, threads, ramGb, cpuUse, memUse, tempMax }
   *  stats { desde, provadas, abertas, aguardando, concluidas, permission }
   *  investigacoes [{ at, sintoma, status, veredito, vencedor, pensamento }]   (rótulos já em português)
   *  culpados [{ name, events, minutes }]   propostas [{ title, status }]   analise { at, sinais: [rótulo] }
   *  aprendizado { days, episodes }   now
   */
  function packText(ctx) {
    const c = ctx && typeof ctx === 'object' ? ctx : {};
    const out = [];
    const pc = c.pc || {};
    const parts = [];
    if (str(pc.os, 60)) parts.push(`sistema ${str(pc.os, 60)}`);
    if (str(pc.cpu, 80)) parts.push(`processador ${str(pc.cpu, 80)}${finite(pc.threads) ? ` (${pc.threads} threads)` : ''}`);
    if (finite(pc.ramGb)) parts.push(`${Math.round(pc.ramGb)} GB de RAM`);
    if (parts.length) out.push(`PC: ${parts.join(', ')}.`);
    const agora = [];
    if (finite(pc.cpuUse)) agora.push(`processador ${Math.round(pc.cpuUse)}%`);
    if (finite(pc.memUse)) agora.push(`memória ${Math.round(pc.memUse)}%`);
    if (finite(pc.tempMax)) agora.push(`sensor mais quente ${Math.round(pc.tempMax)} °C`);
    if (agora.length) out.push(`Agora: ${agora.join(', ')}.`);

    const s = c.stats || {};
    const mem = [];
    if (finite(s.desde)) mem.push(`memória desde ${day(s.desde)}`);
    if (c.aprendizado && finite(c.aprendizado.days)) mem.push(`${c.aprendizado.days} dias observando`);
    if (finite(s.provadas)) mem.push(`${s.provadas} ${s.provadas === 1 ? 'relação provada' : 'relações provadas'} por teste`);
    if (finite(s.abertas) || finite(s.concluidas)) mem.push(`investigações: ${s.abertas || 0} abertas, ${s.aguardando || 0} esperando a pessoa, ${s.concluidas || 0} concluídas`);
    if (str(s.permission, 20)) mem.push(`modo escolhido: ${{ observar: 'só observar', pedir: 'pedir antes de testar', sozinho: 'testar sozinho com o PC parado' }[s.permission] || s.permission}`);
    if (mem.length) out.push(`Cortex: ${mem.join('; ')}.`);
    // Calibração (fase 3): a IA fala com a confiança que o Cortex mostrou ter, não com a que ele acha que tem.
    const cal = s.calibracao;
    if (cal && finite(cal.n) && cal.n >= 5 && finite(cal.taxa) && finite(cal.brier)) {
      const real = finite(cal.fala70) ? `; quando ele diz 70%, acerta ${Math.round(cal.fala70 * 100)}%` : '';
      out.push(`Calibração do Cortex: acertou ${Math.round(cal.taxa * 100)}% de ${Math.round(cal.n)} previsões feitas antes de testes (nota de Brier ${cal.brier.toFixed(2).replace('.', ',')}${real}). Ajuste o tom da certeza a isso.`);
    }

    // Fase 3 (0.11.16): as lembranças que mais pesam para esta pergunta (recência × importância × relevância).
    const LEMBRA = { conclusao: 'conclusão', retificacao: 'retificação', replay: 'aprendi com um erro', reflexao: 'reflexão', colateral: 'efeito colateral', lembranca: 'preparei', descoberta: 'descoberta', pensamento: 'pensamento' };
    const lembr = arr(c.lembrancas, 8).filter((l) => l && str(l.texto, 300));
    if (lembr.length) {
      out.push('Lembranças do Cortex que mais pesam para esta pergunta:');
      for (const l of lembr) out.push(`- ${finite(l.at) ? `${day(l.at)} ` : ''}(${LEMBRA[l.kind] || 'lembrança'}) ${str(l.texto, 300)}`);
    }

    // Fase 4: os incidentes da caixa-preta (travadas guardadas) e o que cada um mostrou.
    const incs = arr(c.incidentes, 5).filter((x) => x && finite(x.at));
    if (incs.length) {
      out.push('Caixa-preta (travadas guardadas nos últimos 30 dias):');
      for (const x of incs) {
        const sinais = arr(x.sinais, 3).map((t) => str(t, 200)).filter(Boolean);
        out.push(`- ${day(x.at)}${x.jogo ? ' no jogo' : ''}: ${str(x.porque, 60) || 'travada'}.${sinais.length ? ` ${sinais.join(' ')}` : ' Nenhum sinal forte nos 2 minutos guardados.'}`);
      }
    }

    const invs = arr(c.investigacoes, 10);
    if (invs.length) {
      out.push('Investigações recentes:');
      for (const i of invs) {
        const head = `${day(i.at)} ${str(i.sintoma, 80) || 'sintoma'}`;
        const st = i.status === 'concluida' ? (VERDICT[i.veredito] || 'concluída') : (STATUS[i.status] || 'investigando');
        const who = str(i.vencedor, 80) ? ` → causa: ${str(i.vencedor, 80)}` : '';
        const thought = str(i.pensamento, 220) ? ` Último pensamento: "${str(i.pensamento, 220)}"` : '';
        out.push(`- ${head}: ${st}${who}.${thought}`);
      }
    }
    const culp = arr(c.culpados, 5).filter((r) => str(r && r.name, 60));
    if (culp.length) out.push(`Programas em primeiro plano nas lentidões dos últimos 30 dias (pista, não prova): ${culp.map((r) => `${str(r.name, 60)} (${r.events || 0}x, ${r.minutes || 0} min)`).join(', ')}.`);
    const props = arr(c.propostas, 8).filter((p) => str(p && p.title, 100));
    if (props.length) {
      out.push('Propostas de otimização:');
      for (const p of props) out.push(`- ${str(p.title, 100)}: ${PROPOSAL[p.status] || 'proposta'}.`);
    }
    // 0.11.16: a Imunidade (o que costuma quebrar sem avisar) e o sismógrafo da temperatura com carga.
    const im = c.imunidade;
    if (im && finite(im.at)) {
      const bits = [];
      const ssd = arr(im.ssd, 2).map((x) => str(x, 60)).filter(Boolean);
      if (ssd.length) bits.push(ssd.join(', '));
      if (finite(im.telasAzuis)) bits.push(im.telasAzuis ? `${im.telasAzuis} ${im.telasAzuis === 1 ? 'tela azul' : 'telas azuis'} nos últimos 30 dias` : 'nenhuma tela azul nos últimos 30 dias');
      const avisos = arr(im.avisos, 4).map((x) => str(x, 200)).filter(Boolean);
      out.push(`Imunidade (lida em ${day(im.at)}): ${bits.length ? `${bits.join('; ')}. ` : ''}${avisos.length ? `Avisos: ${avisos.join(' ')}` : 'Sem avisos.'}`);
    }
    const sis = c.sismografo;
    if (sis && sis.temp && finite(sis.temp.p50) && finite(sis.temp.p99)) {
      const reg = arr(sis.regimes, 1)[0];
      const mudou = reg && finite(reg.antes) && finite(reg.depois) && finite(reg.at) ? ` Mudança de patamar em ${day(reg.at)}: de ${comma(reg.antes)} °C para ${comma(reg.depois)} °C (${reg.dir === 'sobe' ? 'esquentando mais' : 'esfriando'}).` : '';
      out.push(`Sismógrafo da temperatura com carga: metade do tempo até ${comma(sis.temp.p50)} °C, 99% até ${comma(sis.temp.p99)} °C (${Math.round(sis.temp.n || 0)} medições).${mudou}`);
    }
    const a = c.analise;
    if (a && finite(a.at)) {
      const sinais = arr(a.sinais, 8).map((x) => str(x, 60)).filter(Boolean);
      out.push(`Verificação completa em ${day(a.at)}${sinais.length ? `: notou ${sinais.join(', ')}` : ': sem pontos fortes'}.`);
    }
    if (!out.length) return 'O Cortex ainda não tem memória deste PC (acabou de começar a observar).';
    // Voz com estado (PAD): muda só o jeito de falar, nunca o que é fato, suspeita ou prova. Vai no começo (não é cortada).
    const v = c.voz;
    if (v && str(v.humor, 20) && str(v.instrucao, 200)) out.unshift(`Humor do Cortex agora: ${str(v.humor, 20)}. Jeito de falar: ${str(v.instrucao, 200)} (só o tom muda; os fatos continuam os mesmos).`);
    let text = '';
    for (const line of out) {
      if (text.length + line.length + 1 > LIMITS.packChars) { text += '\n(… mais coisas na memória, cortadas por tamanho)'; break; }
      text += (text ? '\n' : '') + line;
    }
    return text;
  }

  /** O que volta do disco: só papéis conhecidos, texto não vazio e cortado; no máximo LIMITS.stored, os mais novos. */
  /** erros: false tira as linhas de erro (o que sai da conversa: IA e exportação); guardada, a conversa mantém. */
  function cleanHistory(list, { erros = true } = {}) {
    return arr(list, 10000).filter((m) => m && ROLES.has(m.role) && (erros || m.role !== 'erro') && typeof m.text === 'string' && m.text.trim()).slice(-LIMITS.stored).map((m) => {
      const out = { role: m.role, text: m.text.slice(0, m.role === 'user' ? LIMITS.question : LIMITS.answer), at: finite(m.at) ? m.at : 0 };
      if (m.role === 'assistant') {
        if (str(m.model, 120)) out.model = str(m.model, 120);
        if (['pago', 'gratis', 'local', 'groq', 'nvidia', 'cloudflare', 'gemini', 'mistral', 'llamacpp'].includes(m.via)) out.via = m.via;
        if (finite(m.ms)) out.ms = Math.round(m.ms);
        if (m.voto === 'bom' || m.voto === 'ruim') out.voto = m.voto;
        // Fatia 3: quem escreveu (troca de modelo no meio), resposta parada pela pessoa ou que ficou pela metade.
        const writers = arr(m.writers, 4).map((w) => str(w, 120)).filter(Boolean);
        if (writers.length > 1) out.writers = writers;
        if (finite(m.resumed) && m.resumed > 0) out.resumed = Math.min(9, Math.round(m.resumed));
        if (m.parada === true) out.parada = true;
        if (m.incompleta === true) out.incompleta = true;
        // 0.11.16: o raciocínio (só para a pessoa abrir, nunca volta para a IA), o custo e os tokens das chaves pagas.
        const pensamento = typeof m.pensamento === 'string' ? m.pensamento.trim().slice(0, LIMITS.thought) : '';
        if (pensamento) out.pensamento = pensamento; // com as quebras de linha (o str() juntaria tudo)
        if (finite(m.pensouMs) && m.pensouMs > 0) out.pensouMs = Math.round(m.pensouMs);
        if (finite(m.custoUsd) && m.custoUsd > 0) out.custoUsd = Math.round(m.custoUsd * 1e6) / 1e6;
        if (m.tokens && finite(m.tokens.in) && finite(m.tokens.out)) out.tokens = { in: Math.max(0, Math.round(m.tokens.in)), out: Math.max(0, Math.round(m.tokens.out)) };
      }
      if (m.role === 'erro' && str(m.kind, 30)) out.kind = str(m.kind, 30);
      return out;
    });
  }

  /**
   * As mensagens para o modelo: [sistema (identidade + idioma da interface + pacote), ...últimas falas, pergunta]. As linhas de erro do Nexo
   * não vão; a fala mais antiga sai primeiro quando passa do teto (em mensagens ou em letras).
   */
  function buildMessages({ pack, history, question, identity = IDENTITY, localeName = '' } = {}) {
    const q = String(question || '').trim().slice(0, LIMITS.question);
    const talk = cleanHistory(history, { erros: false }).slice(-LIMITS.historyMsgs);
    let total = 0;
    const kept = [];
    for (let i = talk.length - 1; i >= 0; i -= 1) {
      total += talk[i].text.length;
      if (total > LIMITS.historyChars) break;
      kept.unshift({ role: talk[i].role, content: talk[i].text });
    }
    while (kept.length && kept[0].role !== 'user') kept.shift(); // a conversa recomeça sempre numa fala da pessoa
    const lang = /^[\p{L} ()]{2,30}$/u.test(String(localeName)) ? `\nIdioma da interface: ${localeName}. Responda nesse idioma; se a pessoa escrever em outra língua, responda na língua dela.` : ''; const system = `${identity}${lang}\n\nO que o Cortex sabe deste PC agora:\n${String(pack || '').slice(0, LIMITS.packChars + 80)}`;
    return [{ role: 'system', content: system }, ...kept, { role: 'user', content: q }];
  }

  /** "vendor/nome-do-modelo:free" → nome de gente. */
  function modelName(id) {
    const raw = String(id || '').split('/').pop().replace(/:free$/, '');
    if (!raw) return 'o modelo';
    const NOISE = new Set(['it', 'instruct', 'chat', 'preview', 'latest']); // sufixos técnicos, sem sentido para gente
    const words = raw.split(/[-_]/).filter((w) => w && !NOISE.has(w.toLowerCase()));
    if (!words.length) return 'o modelo';
    return words.map((w) => (/^\d+(\.\d+)?[bmk]$/i.test(w) || /^a\d+b$/i.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
  }

  /**
   * Dentro de uma linha JÁ escapada: `código` (nada dentro dele vira outra marca), links https ([texto](url) ou o
   * endereço solto) e **negrito**. O link não abre direto: vira um botão (data-cv-link) que a tela confere e mostra o
   * site antes de abrir no navegador.
   */
  function inline(line) {
    return line.split(/(`[^`\n]{1,200}`)/).map((part, i) => {
      if (i % 2) return `<code>${part.slice(1, -1)}</code>`;
      return part
        .replace(/\[([^\]\n]{1,200})\]\((https:\/\/[^\s()<>]{1,500})\)|(https:\/\/[^\s<>]{1,500})/g, (_m, label, url, bare) => {
          let href = url || bare;
          let tail = '';
          if (bare) { const cut = /(?:[.,;:!?)]|&#39;|&quot;)+$/.exec(href); if (cut) { tail = cut[0]; href = href.slice(0, -tail.length); } }
          return `<a class="cv-a" href="#" data-cv-link="${href}" title="${href}">${label || href}</a>${tail}`;
        })
        .replace(/\*\*([^*\n]{1,400})\*\*/g, '<strong>$1</strong>');
    }).join('');
  }
  const TABLE_SEP = /^\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?$/;
  const cells = (line) => line.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
  /**
   * A resposta da IA em HTML seguro. escape(texto) é o escapeHtml do app: TUDO passa por ele antes; as marcas que
   * sobram são só as que este código cria (p, br, strong, code, ul/ol/li, h4/h5, table, pre e o link-botão cv-a).
   * Bloco de código ``` ainda aberto (a resposta chegando) já aparece como código.
   */
  function toHtml(text, escape) {
    const esc = typeof escape === 'function' ? escape : (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
    const lines = String(text || '').slice(0, LIMITS.answer).replace(/\r\n?/g, '\n').split('\n');
    const html = [];
    let list = null; // 'ul' | 'ol'
    let para = [];
    const flushPara = () => { if (para.length) { html.push(`<p>${para.join('<br>')}</p>`); para = []; } };
    const closeList = () => { if (list) { html.push(`</${list}>`); list = null; } };
    const block = () => { flushPara(); closeList(); };
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i].trim();
      const fence = /^```\s*([\w+#.-]{0,20})/.exec(line);
      if (fence) {
        block();
        const code = [];
        let j = i + 1;
        while (j < lines.length && !/^```/.test(lines[j].trim())) { code.push(lines[j]); j += 1; }
        i = j;
        const lang = fence[1] ? `<span>${esc(fence[1])}</span>` : '<span>código</span>';
        html.push(`<div class="cv-code"><div class="cv-code-bar">${lang}<button class="cv-code-copy" type="button" data-cv-code>Copiar</button></div><pre><code>${esc(code.join('\n'))}</code></pre></div>`);
        continue;
      }
      if (/^\|.*\|$/.test(line) && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1].trim())) {
        block();
        const head = cells(line);
        const rows = [];
        let j = i + 2;
        while (j < lines.length && /^\|.*\|$/.test(lines[j].trim()) && rows.length < 40) { rows.push(cells(lines[j].trim())); j += 1; }
        i = j - 1;
        const td = (tag, row) => `<tr>${head.map((_, k) => `<${tag}>${inline(esc(row[k] || ''))}</${tag}>`).join('')}</tr>`;
        html.push(`<div class="cv-table"><table><thead>${td('th', head)}</thead><tbody>${rows.map((r) => td('td', r)).join('')}</tbody></table></div>`);
        continue;
      }
      const heading = /^(#{1,6})\s+(.*)$/.exec(line);
      const bullet = /^[-*•]\s+(.*)$/.exec(line);
      const number = /^\d{1,2}[.)]\s+(.*)$/.exec(line);
      if (heading) {
        block();
        const tag = heading[1].length <= 2 ? 'h4' : 'h5';
        html.push(`<${tag}>${inline(esc(heading[2]))}</${tag}>`);
      } else if (bullet || number) {
        flushPara();
        const kind = bullet ? 'ul' : 'ol';
        if (list !== kind) { closeList(); html.push(`<${kind}>`); list = kind; }
        html.push(`<li>${inline(esc((bullet || number)[1]))}</li>`);
      } else if (!line) block();
      else {
        closeList();
        para.push(inline(esc(line)));
      }
    }
    block();
    return html.join('');
  }

  /*
   * Atalhos para as salas (0.11.16): os lugares do app que a resposta cita pelo nome (com maiúscula, como o app
   * escreve) viram botões embaixo dela. -> [{ kind: 'sala' | 'tela', id, label }], no máximo 3, sem repetir.
   */
  const PLACES = [
    { re: /\bSaúde\b/, kind: 'sala', id: 'saude', label: 'Saúde' },
    { re: /\bLaboratório\b/, kind: 'sala', id: 'laboratorio', label: 'Laboratório' },
    { re: /\bSess(?:ão|ões)\b/, kind: 'sala', id: 'sessoes', label: 'Sessões' },
    { re: /\bInvestigaç(?:ão|ões)\b/, kind: 'sala', id: 'investigacoes', label: 'Investigações' },
    { re: /\bAnálise\b/, kind: 'sala', id: 'analise', label: 'Análise' },
    { re: /\bDrivers\b/, kind: 'tela', id: 'drivers', label: 'Drivers' },
    { re: /\bAtlas\b/, kind: 'tela', id: 'atlas', label: 'Atlas' },
    { re: /\bHardware\b/, kind: 'tela', id: 'hardware', label: 'Hardware' },
    { re: /\bAtividade\b/, kind: 'tela', id: 'activity', label: 'Atividade' },
    { re: /\bAtualizações\b/, kind: 'tela', id: 'updates', label: 'Atualizações' },
    { re: /\bAjustes\b/, kind: 'tela', id: 'settings', label: 'Ajustes' },
    { re: /\bJogos\b/, kind: 'tela', id: 'library', label: 'Jogos' }
  ];
  function placesIn(text) {
    const t = String(text || '').slice(0, LIMITS.answer);
    return PLACES.map((p) => ({ p, at: t.search(p.re) })).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at).slice(0, 3).map(({ p }) => ({ kind: p.kind, id: p.id, label: p.label }));
  }

  /** A conversa em Markdown, para exportar (sem o raciocínio nem as linhas internas). */
  function toMarkdown(conv, at = Date.now()) {
    const p2 = (n) => String(n).padStart(2, '0');
    const day = (t) => { const d = new Date(t); return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
    const title = String((conv && conv.titulo) || 'Conversa').replace(/\s+/g, ' ').trim();
    const out = [`# ${title}`, '', `_Conversa com o Cortex, exportada do Nexo Device Care em ${day(at)}._`, ''];
    // As linhas de erro ("A IA não respondeu agora") são internas: não vão para o arquivo exportado.
    for (const m of cleanHistory(conv && conv.msgs, { erros: false })) {
      if (m.role === 'user') out.push(`**Você**${m.at ? ` · ${day(m.at)}` : ''}`, '', m.text, '');
      else {
        const who = m.via === 'local' ? 'Nexo (ação local)' : `Cortex${m.model ? ` (${modelName(m.model)})` : ''}`;
        out.push(`**${who}**${m.at ? ` · ${day(m.at)}` : ''}`, '', m.text, '');
        if (m.parada) out.push('_(resposta parada no meio)_', '');
        else if (m.incompleta) out.push('_(resposta incompleta)_', '');
      }
    }
    return `${out.join('\n').trim()}\n`;
  }

  return { LIMITS, IDENTITY, SUGESTOES, commandOf, packText, cleanHistory, buildMessages, modelName, toHtml, placesIn, toMarkdown };
}));
