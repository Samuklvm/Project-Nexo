---
name: internet-ruim
description: Use quando o assunto é ping alto, internet caindo, download lento ou lag em jogo online.
---
# Internet ruim

1. `health.maintain`, fazer `rede`: mede o caminho em partes, do PC ao roteador e do roteador para fora.
2. Lag só em jogo, com o resto normal: veja se o jogo também trava sem internet. Se trava, o caso é da habilidade `travadas-em-jogo`.
3. Começou num dia certo? `tools.discover`, fazer `ler`, documento `nexo://diario`.

## Como ler
- Atraso alto já até o roteador: o problema está dentro de casa. No Wi-Fi, distância, parede e a faixa de 2,4 GHz são os motivos mais comuns. Testar com cabo separa isso na hora.
- Bom até o roteador e ruim depois: o problema está no provedor ou no servidor do jogo.
- Atraso que só sobe quando alguém baixa ou envia algo: a fila do roteador enche. Limitar um pouco a velocidade no roteador (QoS ou SQM) costuma resolver.
- Perda de pacote atrapalha mais um jogo do que ping alto e constante.

## O que não fazer
- Não mande trocar DNS para baixar o ping: ele só acelera achar o endereço de um site, não muda o caminho do jogo.
- Não mexa na rede de um PC de empresa.
