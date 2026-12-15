/*
 * Cortex — o ciclo no processo principal. Recebe o que a tela observa (minutos, lentidões, sessões, resultados do lab),
 * grava tudo na memória eterna, abre investigações e dá um passo de cada uma por tique; executa as ações que o motor
 * pede (lembrar, esperar, medir, intervir) com o laboratório como braço; muda de ritmo (leve/profundo) e corta o que
 * estiver rodando quando a pessoa volta.
 *
 * Sem Electron aqui: tudo o que é do sistema vem injetado (createCortex deps). O main.cjs só monta as dependências.
 *
 *   createCortex({ memory, labRun, labCancel, bench, quiet?, sample?, restorePoint?, platform?, isGame?, rhythm, idleSec, gameInForeground, onBattery, busy, now, emit, log })
 *     memory     resultado de createMemory ({ ok, memory } | { ok: false, error }) ou a própria memória
 *     labRun     (opts) => Promise<resultado do NexoLab.run>   (o main já põe o signal de cancelamento)
 *     labCancel  () => void                                     (marca o signal da execução do Cortex)
 *     bench      (modo) => Promise<number>  (pontuação: maior = melhor);  quiet () => Promise<{ ok }> (opcional)
 *     sample     () => Promise<{ tempC, onBattery }> (opcional): medir e referência esperam na bateria ou acima de 80 °C
 *     restorePoint () => Promise<{ ok, note }> (opcional): só no "Pode testar" de ajuste acima do risco baixo
 *     platform   'win32' | 'linux' (padrão: process.platform): só ajustes de Lab.spaceFor e testes que existem aqui
 *     isGame     (nome do processo) => boolean (opcional): o culprit é um jogo? (biblioteca de jogos + session.js). Lentidão
 *                de processador/memória cujo culprit é o jogo fica na memória, mas não abre investigação (a carga do
 *                jogo é esperada); e os minutos de jogo não contam na pergunta "essa correlação tem explicação?".
 *     busy       () => boolean | Promise<boolean>  (lab da pessoa, análise profunda, teste com reinício, benchmark)
 *     emit       (canal, dados) => void   ('cortex:update' quando uma investigação ou o ritmo muda)
 *     log        ({ source: 'cortex', level, message, context: { etapa } }) => void
 *
 * Ritmo: no leve checa a cada 60 s e só consulta o primeiro plano com o PC parado há 10 min (depois de "tem jogo" ou
 * "não sei", espera 10 min para perguntar de novo, até a pessoa mexer); no profundo checa a
 * ociosidade a cada 5 s e o primeiro plano a cada 30 s. Leve: grava, abre/anexa, forja, lembra (consultas com limite) e
 * pensa, 1 passo por investigação. Profundo: também mede e intervém, minera correlações 1x/dia, faz a cópia de
 * segurança e a limpeza da câmera (o dia é marcado antes: o que falhar só tenta de novo amanhã; ~2 min depois de abrir
 * o app a cópia também é feita se a última tiver mais de 24 h, mesmo sem profundo, mas só com o PC livre: nada ocupado
 * e sem jogo em primeiro plano — jogo, ou consulta que falha, tenta de novo a cada 10 min; "não sei" (Wayland) deixa), e guarda referências dos testes (meta 'cortex.ref.<teste>', no máximo uma por tique
 * e só num tique sem outro passo andando, de todo teste do mapa que existe neste sistema, menos o ritmo de quadros, que
 * só vale na abertura, e a rede, que depende do roteador e não do PC parado). Referência recusada (bateria, processador
 * quente, outro programa usando o processador, teste que falhou) vai para o registro, no máximo 1 vez por dia por motivo
 * (meta 'cortex.ref-recusa.<motivo>'). Medir = 5 rodadas contra a referência; sem referência (ou com mais
 * de 30 dias) as rodadas viram a referência e o resultado é 'sem-referencia' (o motor grava 'invalido', sem prova, e
 * não conta como feito: o mesmo teste é refeito depois, já com a referência; referências não contam como teste concluído).
 * cancelActive(): o lab/benchmark/análise da pessoa corta o teste do Cortex. A fila de anomalias de eventos gravados
 * sobrevive a reiniciar (meta 'cortex.ultima-anomalia').
 * Configuração { permission, maxRisk, chosen } em memory.setMeta('cortex.config') e num registro 'ajuste' a cada escolha
 * da pessoa (setSettings vem da tela ou de um pedido claro na Conversa: chosen = true). Antes da primeira escolha, o
 * padrão segue o recomendado: IA na nuvem conectada (deps.iaConnected) → 'sozinho' (teto baixo, já testando, decisão
 * do Samuel em 08/12/2026); senão → 'observar'. A flag legada 'ia-local.aceita' não muda nada.
 * Sem interrupções (fatia 4, ideia 1): chave da pessoa, separada da permissão ('cortex.silencio' na memória). Ligada, o
 * Cortex não chama a atenção sozinho (a tela passa os avisos por src/cortex/portao.js e guarda tudo para um resumo);
 * o trabalho já autorizado continua, e um pedido guardado nunca vale como "sim". settings().semInterrupcoes =
 * { on, desde, ultimo: { desde, ate } | null } (o último período, para o resumo de quando ela volta).
 * emUso (só fora do "Só observar"): a pessoa pediu na Conversa para o Cortex continuar testando mesmo com ela usando o
 * PC. O ritmo deixa de exigir o PC parado (a ociosidade conta como suficiente), mas jogo em primeiro plano, bateria,
 * calor, outro programa pesado e o lab/benchmark/análise da pessoa continuam bloqueando e cortando. A verificação
 * completa (~10 min de carga) e as manutenções seguem exigindo o PC parado de verdade. 'sozinho' é sempre teto baixo
 * e não pede a frase; a frase (NexoLab.CONSENT_PHRASE) só é exigida para 'pedir' com teto acima de baixo.
 * Contagem: medições e experimentos de ajuste executados no dia (hora local) em memory meta 'cortex.testes', para exibição;
 * análises e manutenções não contam como testes, e a contagem não limita quantos podem ser feitos. Falha antes de medir ou de mexer (bateria, processador quente,
 * ajuste/teste que não existe neste sistema, sem ponto de restauração, guarda da pré-checagem do lab) não conta.
 * Bloqueio passageiro (bateria, processador quente, outro programa usando o processador, guarda do lab antes de medir por
 * bateria/calor/carga, ponto de restauração vencido) não é falha: a ação volta ao motor como 'interrompido' com o motivo
 * (não conta como feita) e, menos o do ponto (que pede a autorização de novo), segura testes e referências por
 * HOLD_MS (ctx.hold → pausa 'espera'). O "Pode testar" renova o ponto se faltar menos de 2 h para ele vencer.
 * Ajuste acima do risco baixo: só com o ponto de restauração criado no "Pode testar" (approve; meta 'cortex.ponto',
 * vale 24 h). O Cortex nunca cria ponto (nem abre o UAC) sozinho.
 * Curiosidade (correlação nova sem investigação do sintoma): só para sintoma que é problema — queda de clock, ou
 * temperatura acima do normal da máquina (pelo menos 5 min a HOT_C ou mais fora de jogo) — e só se a correlação continua
 * de pé sem os minutos de jogo (culprit = jogo, com 15 min de folga em volta). Carga alta (processador, memória, placa
 * de vídeo, disco) não é problema em si e nunca abre curiosidade. A relação nova fica no mapa de todo jeito.
 * Toda exceção vai para log com source 'cortex' e o Cortex segue; memória que não abre → Cortex desligado (no-op).
 *
 * Pedidos de instrumento (fora das investigações): no máximo um aberto por tipo ('analise', 'proposta'); pedido sem
 * resposta vence em TOOL_ASK_TTL (3 dias) e pode ser feito de novo. A autorização só é gasta por um teste que terminou.
 *
 * Habilidades da Análise e otimização (regras puras em skills.cjs):
 *   deepRun  () => Promise<relatório> (opcional): a análise profunda como instrumento. No profundo, num tique sem outro
 *            passo nem referência a fazer, sem análise nas últimas 24 h, no máximo 1 por dia sozinho (meta
 *            'cortex.analise.dia', marcado antes de rodar), na tomada e
 *            com o processador abaixo de HOT_C. 'observar' não roda (são ~10 min de carga, não uma medição curta);
 *            'pedir' pede antes (pedido sem investigação, origem 'instrumento'); 'sozinho' roda. A pessoa voltar (ritmo
 *            leve), ou o lab/benchmark/análise dela, corta pelo deepCancel.
 *            Enquanto roda (cerca de 10 min), a cada WATCH_MS (5 s, deps.watchMs nos testes) olha bateria, calor fora do
 *            normal por 15 s (Skills.heatCut: núcleo da placa de vídeo a 95 °C, ponto quente/junção da memória a 110 °C,
 *            processador acima do Tj máx. do modelo ou no Tj máx. com o clock desabando; HOT_C = 80 °C é só a trava de
 *            começar) pelos sensores (deps.deepHeat, sem o sample() a cada volta) e
 *            outro programa ocupando o PC (busy({ ignoreDeep: true }): a análise e os testes dela não contam); o
 *            primeiro que aparecer corta pelo deepCancel e segura testes por HOLD_MS. Todo corte (inclusive a pessoa
 *            voltando) vira uma pausa narrada: pensamento { step: { type: 'pausa', instrumento: 'analise', motivo } },
 *            registro com source 'cortex' e aviso para a tela; a verificação fica para amanhã (o dia já foi marcado).
 *            As travas são olhadas de novo logo antes de marcar o dia; se a análise da pessoa começou nesse meio tempo
 *            ("já está rodando"), o dia volta a ficar livre. Sem a janela do app (deepReady() falso: a carga da placa de
 *            vídeo é desenhada nela), não roda.
 *   deepCancel () => void (opcional).   deepReady () => boolean (opcional, padrão: pode).
 *   observeDeep(relatório, origem): os achados (da pessoa ou do Cortex) viram o evento 'analise-profunda' e relações
 *            do mapa (aresta nova do achado + 'visto'); lembrar 'driver_antigo'/'inicio_pesado' consulta essas análises.
 *   observeQuick(dados, retrato?): cada análise rápida vira o evento 'analise-rapida' (observações e programas mais
 *            pesados, só nomes e números) e um retrato 'maquina' (só se mudou). Abre curiosidade só com problema real
 *            visto nos minutos guardados dos últimos 30 min fora de jogo: processador a HOT_C ou mais por HOT_MINUTES, ou
 *            clock caindo (razão <= 0,75 com o processador acima de 50%) por HOT_MINUTES; nunca por carga alta.
 *   views(): as vistas da parte de análise a partir da memória eterna (lentidões recentes, quem mais atrapalha, a
 *            rotina na semana, o que aprendeu e observações); cache de 60 s.
 *   observePlan(plano): o plano do otimizador vira o evento 'plano-otimizador' (passos, sem os dados internos);
 *   observeOptimization(resultado, escopo): o que a pessoa aplicou (opt:run/opt:fix) e o "depois do reinício"
 *            (opt:after-boot-run) viram eventos 'otimizacao' / 'otimizacao-reinicio', que o Cortex lê.
 *   proposals(): os itens do plano como propostas do Cortex, com a evidência dele (achados da análise, lentidões,
 *            testes que ele fez, o que foi aplicado e conferido depois do reinício). Os ajustes de risco baixo do lab
 *            (energia, que valem na hora e voltam ao original) ele testa no profundo para PROVAR antes de recomendar:
 *            'sozinho' testa, 'pedir' pede antes, 'observar' não; um por tique, cada ajuste no máximo 1 vez em 30 dias,
 *            dentro do orçamento (conta 1). O resultado é o registro 'proposta' (e o evento 'lab', que a tela põe no
 *            Diário de alterações), com restoreFailed quando a volta ao original falhou (o cartão avisa e nunca
 *            recomenda aplicar). Teste cortado (a pessoa voltou) não conta como concluído nem gasta a autorização,
 *            como nas investigações. "Provada" só quando algum ajuste ganhou e nenhum testado piorou.
 *            Aplicar de vez continua sendo da pessoa (botão do plano, com Diário e volta).
 *   Lentidão de processador com culprit que não é jogo vira 'visto' em programa_pesado>cpu (com o nome); lembrar
 *   programa_pesado devolve o culpado mais frequente; a rotina, com pouco histórico de lentidões, olha a grade da
 *   semana (Skills.routineFromHabit).
 *
 * Salas da fase 1 (regras puras em salas.cjs):
 *   Sessões: observeSession guarda o resumo eterno de cada sessão (as séries vão para a câmera); sessionsPage pagina
 *            todas; sessionGet junta resumo e câmera; migrateSessions traz as do armazenamento local uma vez.
 *   Laboratório: labMemory/labRemember/labRestart/migrateLab (registros 'laboratorio' e 'rodada').
 *   Saúde: otimizar unidade e o SFC como habilidades. health = { platform, drives(), windowsLast(),
 *            canElevateSilently(), run(skill, alvo), cancel() } (opcional). No profundo, num tique sem outro passo,
 *            com a cadência de Salas.healthDue, um por tique, na tomada, abaixo de HOT_C,
 *            sem jogo e com o PC livre. 'observar' não roda nem pede; 'pedir' pede num cartão; 'sozinho' roda. Se a
 *            operação pede elevação e o app não consegue elevar sem perguntar (canElevateSilently falso), o Cortex
 *            nunca roda sozinho: vira um cartão (needsAdmin) mesmo em 'sozinho', e o "Pode fazer" devolve runNow para a
 *            tela rodar na hora, com a pessoa na frente (o UAC aparece para ela). O dia de cada habilidade é marcado
 *            antes de rodar (meta 'cortex.saude.dia.<skill>'); a pessoa voltando, a bateria ou o PC ocupado (vigia a
 *            cada WATCH_MS) cortam na hora (health.cancel): o corte não conta como teste concluído e vira uma pausa narrada.
 *            Cada resultado (do Cortex ou da pessoa, observeHealth) vira o evento kind: 'manutencao'.
 */
'use strict';

// O código mora em src/cortex/index.cjs (orquestrador) e src/cortex/ciclos/*.cjs (um ciclo por arquivo).
module.exports = require('./index.cjs');
