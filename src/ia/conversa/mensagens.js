/*
 * Mensagens da conversa: parte de src/ia/conversa.js (dividido pela guarda de tamanho, 0.11.17).
 * Instalada por ele, na ordem do código original; os nomes das outras partes chegam por ctx.
 */
(function (root, parte) {
  if (typeof module === 'object' && module.exports) module.exports = parte;
  else (root.NexoPartes = root.NexoPartes || {})['conversa/mensagens'] = parte;
})(typeof self !== 'undefined' ? self : this, function instalar(comum) {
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
  Object.assign(comum, {
    IDENTITY, LIMITS, PROPOSAL, ROLES, STATUS, SUGESTOES, VERDICT, arr, comma, commandOf, day, finite, str
  });
});
