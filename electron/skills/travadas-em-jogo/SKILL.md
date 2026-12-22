---
name: travadas-em-jogo
description: Use quando a pessoa reclama de travada, engasgo, queda de FPS ou jogo que não roda liso.
---
# Travadas em jogo

1. Separe os dois casos. FPS médio baixo o tempo todo é falta de força de alguma peça. FPS bom com engasgos curtos é algo que atrapalha por um instante. Se a pessoa não disse qual é, comece pelos números, não pergunte antes.
2. `memory.query`, fazer `exame`, nome `audit_session_bottleneck`: mostra o que ficou no limite na última sessão e compara com as anteriores do mesmo jogo.
3. `memory.query`, fazer `exame`, nome `diagnose_stutter_chain`: mostra o que saiu do normal nos segundos antes da última travada, em ordem.
4. Se o exame aponta calor, abra a habilidade `calor-e-freio`.
5. Se as travadas começaram num dia certo, procure o que mudou: `tools.discover`, fazer `ler`, documento `nexo://diario`.

## Como ler
- Placa de vídeo em 95% ou mais quase o tempo todo é normal num jogo pesado: o jogo está usando a placa inteira. Não é defeito.
- Processador cheio com placa folgada: o jogo espera o processador.
- Memória em 90% ou mais: o sistema passa a usar o disco, e isso aparece como engasgo.
- Um programa que sobe junto com cada travada é uma pista, não uma prova.

## O que não fazer
- Não recomende limpar o cache de shader de um jogo que está bem: ele é o que evita a travada, e refazer o cache trava o jogo de novo.
- Não prometa ganho de FPS. O Cortex só chama algo de causa depois de testar neste PC: para testar, `cortex.investigate`, fazer `testar_agora`.
