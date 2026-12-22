---
name: queda-ou-tela-azul
description: Use quando o PC desligou sozinho, reiniciou do nada, congelou de vez ou mostrou tela azul.
---
# Queda ou tela azul

1. As telas azuis guardadas: `tools.discover`, fazer `ler`, documento `nexo://telas-azuis`. Traz o código e os drivers suspeitos.
2. O que mudou nos dias antes: documento `nexo://diario`.
3. Avisos de hardware: `tools.discover`, fazer `chamar`, ferramenta `telemetria.eventos`, argumentos `{"tipo": "whea", "horas": 720}`.
4. O significado do código: abra esta habilidade com o anexo `codigos.md`.
5. Queda depois de instalar um driver: `arquivos.procurar`, raiz `drivers`, arquivo `setupapi.dev.log`, com o nome do driver suspeito.

## Como ler
- O driver suspeito é o que estava na pilha na hora da queda. Ele pode ser a vítima. Duas quedas com o mesmo driver valem mais do que uma.
- O PC apagar na hora, sem tela azul e sem despejo, combina com energia ou proteção de temperatura. Nesse caso o Windows não teve tempo de anotar nada, e a falta de registro também é uma informação.
- Um único aviso WHEA corrigido não condena uma peça. Vários por dia, sim, pedem atenção.

## O que dizer
- Se a pessoa usa overclock ou perfil de memória (XMP ou EXPO), voltar ao padrão da BIOS é o primeiro teste, porque é de graça e tem volta. Quem mexe na BIOS é a pessoa.
- Diga o quanto você tem certeza e o que falta para saber.
