# Fase 1.5 — o organismo: modo extremo dentro do Cortex e as salas redesenhadas como partes dele

Refeito em 03/12/2026 a partir do chat anterior. O trabalho de 02/12 nesta fase ficou só no ambiente antigo e se
perdeu; daqui para a frente, cada pedaço pronto vai para o ramo `cerebro/organismo` no GitHub na hora.

## Pedido do Samuel (02/12/2026)
- "Implementar o modo extremo como uma parte do Cortex: com essa opção ativa, o Cortex pode fazer otimizações mais
  profundas e arriscadas." Escolheu **os dois jeitos**: uma chave "Modo extremo" no Cortex; ligada, a pessoa escolhe se
  ele testa o arriscado **sozinho com o PC parado** (com volta automática se algo der errado) ou **só quando ela
  apertar "Testar agora"**.
- "Tirar o design, layout etc. das outras sessões e integrar elas no Cortex como parte dele mesmo. Uma parte do
  organismo dele. Tudo fundido dentro de um só organismo, com as UIs das novas partes do Cortex também com os elementos
  do jogo."
- "Refine mais a UI do Cortex, porque ela está meio bugada e feia."
- Os cenários estão "lavados, sem alma": quer cenários mais vivos, bonitos e refinados. **Cada parte do Cortex**
  (inclusive a Forja e as futuras) tem um cenário próprio, fortemente inspirado numa área do jogo, podendo ser
  praticamente idêntico, com animações no jeito do jogo (partículas que flutuam, coisas penduradas que balançam, luz
  que tremula, névoa que anda, paralaxe dando profundidade). Pesquisar referências (cenários, trailers, gameplay):
  só referência, a arte vem do acervo dele.
- Regra "vivo, não pré-programado" (plano-mestre, seção 2b): nas salas, o Cortex mostra o que está fazendo agora, o
  que está vigiando, o que mudou desde a última visita e o que planeja, em vez de blocos de texto parados. O modo
  extremo é o Cortex propondo e explicando ("vi X, quero testar Y por causa de Z, volto ao original se W"), não um
  formulário.

## O que foi visto no app real do Samuel (0.11.8, 1920 px, maximizado) — corrigir tudo
1. **Capitulares quebradas:** a primeira letra dos títulos some ou fica vermelha e desalinhada; no texto da investigação
   um "N" vermelho enorme fica sozinho e o resto da palavra ao lado ("N | otei…").
2. **Ícones que viraram letras:** "L", "M", "E" soltos na lista "Testes feitos"; medalhões ilegíveis.
3. **Espaço desperdiçado:** coluna estreita no meio da janela larga; lista de investigações espremida.
4. **Texto difícil de ler:** muito itálico pequeno e de baixo contraste no corpo do texto.
5. **"Recomendado" confuso:** o selo está em "Só observar" com "Testar sozinho" escolhido. Regra: com a IA integrada o
   recomendado é testar sozinho; sem ela o padrão é desligado, podendo ligar. Selo coerente e escolha evidente.
6. Conferir o resto da página com o mesmo olho e listar o que mais estiver quebrado ou feio.

## Decisões
1. **Um organismo, não páginas coladas.** As salas (Investigações · Análise e otimização · Sessões · Laboratório ·
   Saúde) são redesenhadas como câmaras do Cortex, com a mesma linguagem visual (moldura, Cinzel, ouro sobre tinta,
   ornamentos) e identidade própria: Investigações = biblioteca/arquivo; Análise = observatório; Sessões = câmara de
   registros; Laboratório = câmara de alquimia de risco (seda vermelha); Saúde = santuário de cura. Cada sala com o
   seu fundo em camadas com paralaxe (esquema `scripts/cenario-cortex.cjs` + `assets/arte/cortex/cenario/`), montado
   com peças de `assets/artes/`. Transição suave entre salas; efeitos de vez em quando; sempre pelo relógio único,
   respeitando Leve, reduzir animações e janela escondida.
2. **Funções preservadas.** Todo caminho antigo (`go('analysis'|'sessions'|'lab'|'maintenance')`, atalhos, busca,
   Atlas, Início, telemetria) chega à sala certa. Testes de rota/ids atualizados, não apagados.
3. **Modo extremo dentro do Cortex.**
   - Chave **Modo extremo** (desligada por padrão), marcada como risco, com texto claro. Ligada, a pessoa escolhe
     **"Testar sozinho com o PC parado"** ou **"Só quando eu apertar"** (botão **"Testar agora"** no Laboratório).
   - Ligado, o Cortex pode usar os ajustes de risco **moderado e alto** do laboratório (hoje só 'baixo'), com as
     travas de sempre (PC parado há 20 min para o arriscado sozinho, sem jogo, na tomada, não quente, orçamento diário,
     corte na hora, volta ao original, Diário de alterações). Risco alto que precisa de reinício só com confirmação.
   - Ajuste sem volta garantida não roda sozinho nem no modo extremo.
   - A antiga página Extremo deixa de existir como coisa separada.
   - Testes: chave desligada = nada moderado/alto roda; "sozinho" = só com as travas; "só quando eu apertar" = nunca
     sem o botão; trocar a chave no meio corta o teste arriscado em andamento.
4. **Laboratório como órgão experimental da IA** (plano 9.14): mostra o ciclo de cada experimento (formular, desenhar,
   executar, interpretar, aprender), sempre com "por que quero testar isto", ligado à investigação/sessão de origem.
   Deixa lugar para os convites de teste da ideia 7 (Nexo-ideias), que chegam com a IA.
5. **Situação real em cada sala:** o que está sendo medido, qual hipótese está em análise, por que um teste foi adiado
   ("aguardando PC livre", "aguardando a tomada"…), com a causa real.
6. **Salas futuras** (Visão geral, Conversa, Oficina, Memória) entram sem refazer nada: registro de salas com cenário,
   cor e conteúdo por sala.
7. **Textos** num lugar central, prontos para a sessão de idiomas; listar os novos no relatório.
8. **Privacidade** PT/EN: o modo extremo (o que muda, o que roda sozinho, as travas).

## Restrições globais
- Memória eterna só de acréscimo; sem botão de apagar.
- Nunca pesar com a pessoa usando ou jogando.
- Nada sai do PC sem consentimento.
- Tudo que muda algo tem volta e vai para o Diário de alterações; nunca abrir o UAC sozinho.
- Sem nomes do jogo na interface; arte só do acervo (`assets/artes/` fica fora do instalador; peças usadas são
  otimizadas para `assets/arte/cortex/...`).
- O build da release roda `npm test` num Windows de verdade: testes fecham o que abrem e esperam por condição.
