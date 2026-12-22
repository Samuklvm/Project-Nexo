---
name: calor-e-freio
description: Use quando o assunto é temperatura alta, ventoinha barulhenta ou PC que perde velocidade depois de um tempo.
---
# Calor e perda de velocidade

1. O agora: `tools.discover`, fazer `chamar`, ferramenta `telemetria.agora`.
2. O costume deste PC: `memory.query`, fazer `conta`, campo `cpuTemp` (e depois `temp`), com 14 dias. Compare o agora com o p95: acima dele é fora do costume deste PC.
3. O freio de verdade: `memory.query`, fazer `conta`, campo `clockRatio`, com `cpuTemp`. Correlação bem negativa quer dizer que a velocidade cai quando a temperatura sobe.
4. Os erros de hardware acontecem no calor? `memory.query`, fazer `exame`, nome `correlate_thermal_and_whea`.

## Como ler
- O limite de temperatura muda de modelo para modelo. Muitos processadores de notebook trabalham perto de 90 °C em jogo e foram feitos para isso. O sinal de problema é a velocidade cair, não o número sozinho.
- Temperatura subindo aos poucos ao longo de semanas, com o mesmo uso, combina com poeira ou pasta térmica velha.
- Temperatura que pula muitos graus em poucos segundos combina com dissipador mal encaixado.

## O que dizer
- Comece pelo que não custa nada: entradas de ar livres, notebook fora da cama, poeira.
- Pasta térmica e desmontar o PC são serviço para quem já fez isso ou para uma assistência.
- Nunca sugira desligar a proteção de temperatura.
