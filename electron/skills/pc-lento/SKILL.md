---
name: pc-lento
description: Use quando o PC está lento no dia a dia, demora para ligar ou engasga fora dos jogos.
---
# PC lento no dia a dia

1. Quem está pesando agora: `jarvis.pc`, fazer `processos`.
2. O que fica no limite: `memory.query`, fazer `conta`, para `mem`, `disk` e `cpu`, com 7 dias.
3. Espaço livre: `health.maintain`, fazer `unidades`. Um SSD quase cheio fica lento.
4. Demora para ligar: `health.maintain`, fazer `inicializacao`.
5. Saúde do disco e do sistema: `health.maintain`, fazer `imunidade`.
6. O dia em que começou: `tools.discover`, fazer `ler`, documento `nexo://diario`.

## Como ler
- Memória alta sozinha não é problema: o Windows usa memória livre como cache. Problema é memória alta junto com disco trabalhando sem parar.
- Logo depois de ligar ou de uma atualização, o Windows trabalha por alguns minutos. Meça depois disso.
- Um HD comum como disco do sistema explica lentidão geral. Trocar por SSD é a maior melhora possível nesse caso.

## O que não fazer
- Não sugira desligar antivírus, Windows Update nem proteções do sistema.
- Não sugira limpadores de registro.
- Fechar um programa é com a pessoa: ofereça, com o motivo.
