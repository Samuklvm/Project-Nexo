# Avisos de componentes de terceiros

## LibreHardwareMonitorLib 0.9.6

O Nexo inclui `LibreHardwareMonitorLib` para ler sensores locais de hardware. A biblioteca é distribuída sob a Mozilla Public License 2.0 (MPL-2.0). O código-fonte e os avisos de licença estão disponíveis em <https://github.com/LibreHardwareMonitor/LibreHardwareMonitor>; o texto da licença está em <https://www.mozilla.org/MPL/2.0/>.

O coletor do Nexo está em `sensor-host/` e o projeto não altera nem substitui a licença da biblioteca. Os demais arquivos do Nexo permanecem sujeitos à licença indicada pelo próprio projeto.

### Bibliotecas que vêm junto com o LibreHardwareMonitorLib

O pacote do LibreHardwareMonitorLib traz estas dependências, que vão dentro do executável do coletor (`Nexo.SensorHost.exe`) exatamente como publicadas no NuGet. O Nexo não altera nenhuma delas.

| Pacote | Versão | Licença | Código-fonte |
| --- | --- | --- | --- |
| BlackSharp.Core | 1.0.7 | MPL-2.0 | <https://github.com/Blacktempel/BlackSharp> |
| DiskInfoToolkit | 1.1.2 | MPL-2.0 (partes baseadas no CrystalDiskInfo, licença MIT) | <https://github.com/Blacktempel/DiskInfoToolkit> |
| RAMSPDToolkit-NDD | 1.4.2 | MPL-2.0 | <https://github.com/Blacktempel/RAMSPDToolkit> |
| HidSharp | 2.6.4 | Apache License 2.0, Copyright 2010-2025 James F. Bellinger | <https://software.seekye.com/hidsharp> |
| Mono.Posix.NETStandard | 1.0.0 | MIT (bibliotecas de classe do Mono, Microsoft/Xamarin) | <https://github.com/mono/mono.posix> |

A MPL-2.0 é uma licença copyleft por arquivo: quem distribui uma versão modificada de um arquivo coberto por ela precisa publicar essa modificação. O Nexo distribui esses arquivos sem modificação; o código-fonte de cada um está nos endereços acima e o texto da licença em <https://www.mozilla.org/MPL/2.0/>. O texto da Apache License 2.0 está em <https://www.apache.org/licenses/LICENSE-2.0>. Os demais pacotes do .NET usados pelo coletor (System.\* e Microsoft.\*) são da Microsoft e da .NET Foundation, sob a licença MIT.

## PresentMon (componente opcional)

Para medir FPS e tempo de quadro, o Nexo pode executar o **PresentMon**, ferramenta de captura de desempenho gráfico da Intel (<https://github.com/GameTechDev/PresentMon>), distribuída sob a licença MIT. O Nexo não altera o PresentMon: ele é executado como um programa separado, somente quando você ativa a medição de FPS, e os dados lidos (eventos de apresentação do Windows do programa escolhido) ficam neste computador. A versão e o hash embutidos são fixados em `third-party/presentmon.lock.json`; sem hash fixado, nada é embutido e você pode apontar um `PresentMon.exe` baixado por conta própria.

```
MIT License

Copyright (C) 2017-2024 Intel Corporation

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## Fontes da interface

Todas sob a SIL Open Font License 1.1, como distribuídas pelo projeto Fontsource, sem modificação:

- **IBM Plex Sans** (<https://github.com/IBM/plex>), da IBM Corp.: todo o texto da interface (`IBMPlexSans-latin-Variable.woff2`, `-latin-ext-` e `-cyrillic-`; licença em `assets/fonts/IBMPlexSans-LICENSE.txt`).
- **JetBrains Mono** (<https://github.com/JetBrains/JetBrainsMono>), da JetBrains s.r.o.: leituras, versões de driver e identificadores (`JetBrainsMono-latin-Variable.woff2`; licença em `assets/fonts/JetBrainsMono-LICENSE.txt`).
- **Cinzel** (<https://github.com/NDISCOVER/Cinzel>): só os títulos das telas (`Cinzel-Variable.woff2`; licença em `assets/fonts/Cinzel-LICENSE.txt`).

## Logos do Google, da Steam, do Discord e do Patreon

O "G" do Google, a logo da Steam e a logo do Discord aparecem só nos botões e cartões de entrar ou conectar a essas contas, como as próprias marcas orientam. São marcas registradas da Google LLC, da Valve Corporation e da Discord Inc., respectivamente; o Nexo não é afiliado a nenhuma delas. A logo do Patreon aparece só nos botões de apoio ao projeto, que abrem a página do criador, e é marca registrada da Patreon, Inc., com quem o Nexo também não é afiliado. Os desenhos das logos da Steam, do Discord e do Patreon vêm do projeto Simple Icons (<https://simpleicons.org>, CC0 1.0).

## Artes de terceiros (`assets/arte/`)

As imagens de `assets/arte/` (cenários e criaturas da página do Cortex) não fazem parte do código do Nexo Device Care e **não** são distribuídas sob a licença GPL-3.0 do projeto. Os direitos pertencem aos seus respectivos donos. Elas servem só de decoração do app; não as reutilize fora do Nexo sem a permissão de quem detém os direitos. Detalhes em `assets/arte/LEIA-ME.md`.

## Arte do Santuário

O papel de parede "Santuário" (`assets/wallpaper-santuario.webp`), que pode ser escolhido em Ajustes, foi desenhado para o Nexo, num clima de fantasia sombria. Esta seção vale só para essas peças do Santuário; as imagens de `assets/arte/` (página do Cortex) são de terceiros e seguem a seção **Artes de terceiros** acima.

## PawnIO (driver de sensores, Windows)

Para ler a temperatura do processador e da placa-mãe no Windows, o Nexo instala o **PawnIO** 2.2.0 (<https://pawnio.eu>, código-fonte em <https://github.com/namazso/PawnIO> e <https://github.com/namazso/PawnIO.Setup>), driver assinado usado também pelo LibreHardwareMonitor. O Nexo não inclui nem modifica o PawnIO: o instalador oficial é baixado da página de releases do projeto no GitHub, conferido pelo SHA-256 `1f519a22e47187f70a1379a48ca604981c4fcf694f4e65b734aaa74a9fba3032` e executado com a permissão da pessoa (UAC). O PawnIO segue sob as licenças do próprio projeto.

## Busca por sentido

- **ONNX Runtime Web** 1.31.1 (<https://github.com/microsoft/onnxruntime>), Copyright (c) Microsoft Corporation, licença MIT: roda o modelo em WebAssembly.
- **@huggingface/tokenizers** 0.3.0 (<https://github.com/huggingface/tokenizers.js>), da Hugging Face, Apache License 2.0 (<https://www.apache.org/licenses/LICENSE-2.0>): separa o texto em pedaços.
- **bekko-embedding-v1-a8m** (<https://huggingface.co/hotchpotch/bekko-embedding-v1-a8m>), de hotchpotch, licença MIT. O modelo não vem no Nexo: ele é baixado da página do autor quando a pessoa pede, e conferido por SHA-256.

## Microsoft.Extensions.Hosting.WindowsServices

O serviço de sensores usa o pacote **Microsoft.Extensions.Hosting.WindowsServices** 10.0.14 (<https://github.com/dotnet/runtime>), da .NET Foundation, distribuído sob a licença MIT.
