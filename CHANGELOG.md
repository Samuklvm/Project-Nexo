# Histórico de versões · Version history

[Português](#português) · [English](#english)

Notas completas de cada versão / Full release notes: [`docs/releases/`](docs/releases/).

## Português

### 0.11.21: o mecânico de plantão (décima primeira parte)
- Aviso: décima primeira parte da atualização grande do Cortex, lançada em partes menores.
- Aviso: a tradução segue incompleta (sete idiomas entre 94% e 98%, chinês perto de 60% e russo um pouco abaixo da metade); o que falta aparece em inglês ou português.
- Aviso: esta versão ainda não tem assinatura digital; o aviso e o que fazer continuam nas notas e no README.
- Novo: tela de Drivers refeita, com uma resposta por peça, detalhe ao lado, barra de andamento em qualquer tela e um aviso só de reinício.
- Novo: listas oficiais da NVIDIA, AMD, Intel, ASUS, HP, Dell e Lenovo, drivers do Windows Update dentro do Nexo, Catálogo da Microsoft pelo código completo da peça e driver Studio opcional.
- Novo: voltar ao driver anterior, vigia de tela preta, lista de drivers perigosos (LOLDrivers), pergunta da chave do BitLocker, nada instala com jogo aberto e lista anônima de versões que deram problema.
- Novo: consertos com um clique para o Windows Update, o som, o monitor preso em 60 Hz, o aparelho USB com código 43 e o microfone do fone Bluetooth.
- Novo: aviso de disco perdendo dados, bateria, SSD, memória ECC, tela azul com contexto, calor ao longo dos meses, Windows Update em círculo, limites da placa de vídeo e troca do PawnIO.
- Novo: DNS criptografado, reserva quando o DNS da rede para (desligada), pacotes que somem no caminho (MTU) e download grande que espera internet medida ou jogo.
- Novo: Atlas com selo de certeza e 12 opções, guia de taxa variável, disputa na placa de vídeo, interrupções por MSI, relógio preciso do Windows 11 e horas de silêncio.
- Novo: caches de quem cria e programa, Dev Drive e o mesmo cuidado do jogo para edição, 3D e som.
- Novo (Linux): página de Drivers com LVFS, "Arrumar o PC quando um jogo abre", Laboratório com processador, disco, zram, MGLRU e GameMode, fila de envio organizada, BBR e início do PC pelo systemd.
- Melhoria: mais de 15 mil traduções novas, sobretudo em alemão, italiano, japonês e coreano.
- Melhoria: navegador escondido leve no jogo, compressão de memória e SysMain religados, placar no Diário, comparação do início do Windows e leitura dos drivers sem PowerShell.
- Correção: plano de energia por jogo, "Arrumar o PC quando um jogo abre" e "Placa de vídeo mais fria no jogo" nunca ligavam.
- Correção: listas da HP e da Lenovo; data dos drivers um dia antes; o Nexo sugeria tirar a si mesmo do início; SysMain em "Manual"; reservas de 0 e 14% no Raio-X.
- Correção: conferir um download grande tirava o jogo da memória; cache de shader em uso; lista única do que a limpeza nunca apaga.
- Bastidores: pacote da Microsoft Store, assinatura GPG e assinatura pela SignPath prontos e desligados até as chaves existirem; oito correções de segurança nas ferramentas de montagem.
- Testes: suíte completa — 2.710 aprovados, zero falhas (4 pulados no Linux).

### 0.11.20: o detetive das travadas (décima parte)
- Aviso: décima parte da atualização grande do Cortex, lançada em partes menores.
- Aviso: a tradução segue incompleta (inglês, espanhol e francês quase prontos, alemão perto de 80%, quatro idiomas em dois terços e russo na metade); o que falta aparece em inglês ou português.
- Aviso: esta versão ainda não tem assinatura digital; o aviso e o que fazer continuam nas notas e no README.
- Novo: Caixa-Preta com o nome de quem segurou o PC (eventos do Windows ao vivo pelo serviço de ajustes; PSI, PipeWire e sysfs no Linux), pausa do PC ou só do jogo (pulso de 100 Hz) e quem trava quem (WCT), que não roda com anti-cheat aberto.
- Novo: linha do tempo de cada travada, arquivo `.nexotrace` sem dados pessoais, "Travou agora!" que acha o quadro ruim, busca de travadas na Conversa e investigação aberta na hora.
- Novo: nota de fluidez no relatório, com o momento da piora e a comparação com sessões e ajustes anteriores; ligações de causa aprendidas à noite (PCMCI+).
- Novo: o PC arrumado quando um jogo abre (energia, programas de fundo e núcleos), ventoinhas NVIDIA adiantadas (desligado), teste da internet cheia (RPM), vazamento de memória e memória de espera (desligado).
- Novo: escudo contra resposta inventada, com procedência de cada lembrança, confiança calibrada, âncoras em medidas do PC, conferência das falas e IAs que tentam derrubar a resposta.
- Novo: conexão da placa de vídeo, mapa das portas USB, SSD lido com fila e estado do BypassIO, blocos do Ryzen, engasgo do fTPM e selo "Forja fria".
- Novo (Linux): jogo em primeiro plano no Sway, no Hyprland e parecidos, Olhar profundo (bpftrace), Agendador de jogo (sched_ext), uso da placa AMD e aviso do cache de shader da NVIDIA.
- Melhoria: memória devolvida na bandeja, minimizado, coberto ou sem foco (de 187 para 21 MB só do Nexo, minimizado, num Windows de teste sem placa de vídeo), sem mudar o visual.
- Melhoria: memória de vídeo contada só para o jogo, volta do Alt+Tab, caminho dos quadros até a tela, programas por cima do jogo e engasgo conforme o monitor.
- Melhoria: Ollama dentro da memória de vídeo livre, plano de energia da pessoa nunca editado, PresentMon conferido antes de abrir e canal binário dos sensores.
- Correção: app escondido gastava a mesma memória de aberto; fundo animado rodava com o jogo na frente; "Diagnosticar a rede" não fazia nada; mensagens de erro com um pedaço técnico em inglês.
- Correção: teste da placa de vídeo parava ao esconder a janela; resumo da sessão com maiúscula no meio; textos do Linux sobre o Wayland.
- Testes: suíte completa — 2.341 aprovados, zero falhas (4 pulados no Linux).

### 0.11.19: o Cortex que pensa o dia inteiro (nona parte)
- Aviso: nona parte da atualização grande do Cortex, lançada em partes menores.
- Aviso: a tradução segue incompleta (cerca de dois terços dos textos em 8 idiomas e metade em russo); o que falta aparece em inglês ou português.
- Aviso: esta versão ainda não tem assinatura digital; o aviso e o que fazer continuam nas notas e no README.
- Novo: pensamento contínuo com IA grátis (a cada 10 min parado, 20 em uso, nunca em jogo), pulso local de 28 medidas por segundo com surpresas por contexto, cientista noturno, contas da noite (t-digest e CUSUM) e ideias em três níveis.
- Novo: "Enquanto você esteve fora" no Início, etiqueta do que o Cortex faz na Conversa e busca por sentido opcional (FTS5 e vetores, modelo local de 157 MB).
- Novo: Conversa que troca de IA grátis no meio da resposta, funciona sem IA, lê imagens, volta atrás (/voltar), resume (/resumir), consulta a memória por partes e lê registros do Windows por servidores MCP internos só de leitura, com cinco roteiros de investigação.
- Novo: enxame de até 5 IAs grátis com quatro verificadores e peso por acerto, desempate opcional com IA paga (desligado), hipóteses da IA como suspeita fraca e quadro de raciocínio que sobrevive à troca de IA.
- Novo: Z.ai, Jan, KoboldCpp e GPT4All; governador que põe a pessoa na frente; "Acerto de primeira" no Raio-X das IAs; catálogo de IAs pela CDN.
- Novo: guardião contra o Windows Update, reinício com motivos e portões, volta do ajuste adiado depois de uma queda e horas ativas pelo uso real.
- Novo: início mais rápido (programas parados há 14 dias, atraso de cada um e teste do `WaitForIdleState`) e plano de energia por jogo.
- Melhoria: teste A/B que continua por até 30 dias no mesmo ambiente, conferência de 10 s antes de medir, receitas provadas pelo Laboratório e exame de cada travada com erros WHEA.
- Melhoria: descobertas com Microsoft Learn, notas da NVIDIA, kernel e ArchWiki; lista fechada de pastas e tipos de arquivo para a IA.
- Melhoria: janela de Novidades com emoji por item, cor por versão e meses; barra lateral mais transparente.
- Correção: o reinício pelo Nexo não usa mais o fechamento forçado do Windows, e o teste com reinício espera chamada ou arquivo sem salvar.
- Correção: relação descartada que voltava a pesar; Conversa que quebrava sem a memória do Cortex; buscas sem a versão do Windows; conserto ou limpeza cortado pelo desligamento no Linux.
- Bastidores: limite de pedidos no servidor, com Upstash e QStash opcionais e desligados; lente de voz nos 10 idiomas; o instalador de teste abre o app e confere as leituras.
- Testes: suíte completa — 2.086 aprovados, zero falhas (3 só rodam no Windows).

### 0.11.18: o Nexo de cara nova e o Cortex à vista (oitava parte)
- Aviso: oitava parte da atualização grande do Cortex, lançada em partes menores.
- Aviso: a tradução sai incompleta nesta versão; o que falta aparece em inglês ou português, e o app avisa quem usa um idioma incompleto (porcentagem em Ajustes, Geral). O resto chega nas próximas atualizações.
- Aviso: esta versão ainda não tem assinatura digital; a assinatura chega numa atualização futura. O aviso e o que fazer continuam nas notas e no README.
- Aviso: cada atualização do app passa a mostrar uma janela de permissão do Windows, depois do clique em instalar.
- Novo: interface reorganizada com o estilo de sempre (um botão principal por bloco, menu com nomes, Início com uma leitura por componente, Ajustes em seis abas com busca, Cortex com abas no topo) e janela de Novidades repaginada.
- Novo: Biome Flowers, o fundo padrão animado em WebGL, com resolução que se adapta ao PC; o vídeo de 16,6 MB saiu do instalador.
- Novo: Caixa de Vidro do Cortex — "Mente ao vivo" em 8 estados, últimas 24 horas só na memória, pausar, "Questionar no Chat" e "Enquanto você estava fora".
- Novo: serviço de ajustes `NexoBroker` (.NET 10) com lista fechada de ações; a tela abre sem administrador, "Otimizar este PC" quase sem UAC e "Testar sozinho" com uma permissão só. Sem o serviço, o Nexo abre como antes. No Linux (.deb), `nexo-helper` com polkit para o TRIM.
- Novo: cópia de segurança antes de cada mudança no Windows (pasta `copias`, restaurável sem o app) e memória do Cortex que se recupera sozinha, com cópias conferidas.
- Novo: guia "Qual IA usar: grátis ou chave própria?", teto das chaves pagas conferido antes de cada pergunta, limite de tokens por dia, estimativa do mês e aviso de mudança de preço; Gemini 3.8 Flash como padrão das chaves do Google; IA local encontrada sozinha (Ollama, LM Studio, llama.cpp).
- Novo: botão "Apoie o criador" (Patreon) na barra do topo.
- Melhoria: Raio-X, análise profunda, otimizador, Laboratório, Cortex, drivers, sessões, Diário, Novidades, avisos e erros nos arquivos de idioma, com números, datas e plurais de cada língua.
- Melhoria: a Conversa lê mais partes do app por MCP em memória, corrige o próprio pedido uma vez e pede confirmação para mudar algo depois de ler texto de fora.
- Melhoria: jogo percebido por evento de janela, medição por PDH num processo só, anel de sensores em memória compartilhada e temperatura da placa-mãe sem PowerShell.
- Melhoria: histórico longo resumido por hora (3 anos de ~530 ms para ~12 ms), busca CJK na memória e SQLite afinado; Diário v2 com o valor anterior byte a byte.
- Melhoria: escudo de energia (o PC não dorme no meio de uma tarefa pedida), recuperação da tela e do processo auxiliar, Modo Leve de 56% para 5% de um núcleo (medido sem placa de vídeo).
- Melhoria: cofre do sistema assíncrono, filtro único de dados pessoais, links externos com lista fechada, chaves locais para desligar recursos e listas públicas pela CDN.
- Melhoria: fila de envio para erros e telemetria, nunca com um jogo na frente; com a telemetria ligada, resumo do dia das medidas do PC.
- Melhoria: base para o Cortex rodar em processo separado (`app.utilityWorker`, desligada por padrão) e motor de teste A/B sequencial (ainda sem efeito para quem usa).
- Melhoria: tela Hardware do Linux com kernel, sessão gráfica, driver de vídeo e perfil de energia.
- Correção: Conversa — comando de ferramenta cru no chat, abrir/focar/volume que não recebiam o nome do app no Windows, apps da Microsoft Store e rolagem do raciocínio ao vivo.
- Correção: janela de Novidades que sumia; palpites da IA com texto técnico na linha do tempo; frase de confirmação que só valia em português.
- Correção: IA — respostas cortadas fora do teto, duas perguntas na mesma folga, limite de gasto do OpenRouter lido como chave recusada e pausa de um dia por excesso de perguntas num minuto.
- Correção: tela em branco depois de um erro; recusar o UAC no meio do otimizador escondia o que deu certo; "Atualizar tudo" dos drivers contava errado os que esperam reinício.
- Correção: REG_QWORD na cópia de segurança; remover os sensores apagava outras configurações; plano de economia, histórico e "última limpeza" em Windows de outros idiomas; pastas com aspas curvas no nome.
- Correção: página do fim do login não aceita código vindo no endereço; pedaço de e-mail no registro de erros; uso de processador do próprio Nexo.
- Correção: Linux — clock do processador ausente em várias telas e scripts do Windows dentro do pacote.
- Bastidores: envio único `/v1/ingest` no servidor, publicação do servidor corrigida, testes longos e visuais, fluxo "Montar um instalador de teste" e `plist` atualizado (falha alta só na ferramenta de montagem).
- Testes: suíte completa — 1.748 aprovados, zero falhas (3 só rodam no Windows).

### 0.11.17: o Cortex que põe a mão na massa, 10 idiomas e Sync 2.0 (sétima parte)
- Aviso: sétima parte da atualização grande do Cortex, lançada em partes menores.
- Aviso: esta versão ainda não tem assinatura digital; a assinatura chega numa atualização futura. O aviso e o que fazer continuam nas notas e no README. Nova política em `.github/CODE_SIGNING.md`, e cada release traz o `SHA256SUMS.txt`.
- Novo: a Conversa controla o app e o PC por ferramentas (testar disco, Imunidade, rede, modos do Cortex; abrir site/pasta/programa, janela, volume, brilho, plano de energia, fechar programa), com cartões de resultado, confirmação para o que mexe e Desfazer; tudo no Diário.
- Novo: a Conversa é a primeira sala do Cortex, com barra de status ao vivo, e o onboarding guiado das IAs grátis (Groq e NVIDIA de reserva).
- Novo: coordenador científico com o PC parado, métodos de teste projetados pela IA (só medição, conferidos antes de rodar) e Biblioteca Global de Métodos anônima (BLAKE3, ranking bayesiano por hardware, revogação; publicar e votar só com telemetria ligada).
- Novo: roteador de IA (intenção local, perfil por modelo, bandit determinístico), guarda de cota Zero-429, failover, privacidade em anéis, Raio-X do Leque de IAs e OpenRouter em 1 clique com PKCE.
- Novo: Sync 2.0 E2EE (AES-256-GCM, 24 palavras, aprovação por outro PC, delta com cursor, fila offline, relógio híbrido, Merkle), pelo servidor, Google Drive, OneDrive ou rede local (mDNS + TLS-PSK), sync seletivo, cofre de contas opcional e backup `.nexoseed` (Argon2id).
- Novo: o Nexo em 10 idiomas (pt-BR, en, es, fr, de, it, ja, ko, zh-CN, ru) ou Automático, com bandeja, notificações, IA e formatos de número e data.
- Novo: Detecção 2.0 — Riot, Battle.net e Lutris na Biblioteca, guarda do Vanguard (DevOverrideEnable), anti-cheat passivo, GPU híbrida, VRR, árvore de processos, PCI IDs e contexto (reunião, gravação, compilação).
- Melhoria: caixa-preta com anel compartilhado de 16.384 amostras (mais de 4 h) gravado em disco aos poucos, e o motor do Cortex recebe pistas das travadas recentes, do driver de vídeo trocado e da temperatura (fatia 18.1a). Também da 18.1b: governador de quadros (tira desfoque e baixa o céu quando o PC aperta, para com jogo ou janela escondida), congelamento fora da tela, LTTB nos gráficos e medidor de custo mais completo.
- Melhoria: os modos do Cortex sobrevivem ao reinício (`state.db`); peso contínuo das provas; espaço para modelos que pensam; app dividido em partes de até 450 linhas; seis funções a menos na ponte.
- Correção: sensores de GPU sem dado aparecem como "sem dado"; UAC no máximo uma vez e verificação de admin em 3 s; reparo do serviço de sensores religa o serviço; contagem de instalações reconferida.
- Correção: Cortex — trocar a permissão corta o teste, fim do "testar em uso" só quando deu certo, risco ativo com ajuste que falhou ao voltar, menos de 3 rodadas não conta como "igual", testes sem relação com o sintoma não rodam.
- Correção: Conversa — resposta truncada marcada como incompleta, pergunta não vira comando, estado real do sync; IA — pagos só se listados, 402/403 sem nova tentativa, jitter quando vários limites voltam juntos.
- Correção: a 0.11.17 publicada primeiro não abria (o idioma era ligado antes do registro de canais); relançada com a correção e um teste da ordem de abertura.
- Correção: na 0.11.17 relançada, o painel não mostrava nenhuma leitura ("Abra o app desktop para monitorar"): a leitura do sistema tinha saído da ponte da tela. Voltou, com um teste que confere cada função que a tela usa.
- Correção: a janela de novidades piscava e sumia no Windows (a primeira janela fecha ao virar administrador e já marcava como vista). Agora só conta como vista quando você fecha.
- Correção: freio de GPU por hardware em "o que limitou"; sessão automática não abre o relatório; jogos fantasmas da Riot somem.
- Bastidores: Painel Admin 2.0 (frota, triagem por versão, flags/kill switch, canário, exportar para o Claude, auditoria, webhooks), job `announce` na release (SHA256SUMS, aviso ao site, winget) e preparo do MSIX.
- Testes: suíte completa — 1.380 aprovados, zero falhas.

### 0.11.16: o Cortex que pensa sem parar e a caixa-preta (sexta parte)
- Aviso: sexta parte da atualização grande do Cortex, lançada em partes menores.
- Aviso: esta versão ainda não tem assinatura digital; a assinatura chega numa atualização futura. O aviso e os passos para abrir o Nexo continuam nas notas e no README.
- Novo: a Conversa mostra "Pensando… N s" e depois "Pensou por N s", com o resumo do raciocínio (fica só com a pessoa; nunca volta para a IA). Vale para o raciocínio do OpenRouter, do Groq/DeepSeek e para as tags <think>.
- Novo: pensamento contínuo — com o PC parado há 10 min, sem jogo, na tomada e sem teste, o Cortex reflete e prepara a próxima resposta com a IA grátis (nunca chave paga; no máximo 6 por dia), em "Enquanto o PC estava parado, pensei…" com "Perguntar isso".
- Novo: Markdown nas respostas (títulos, tabelas, código com Copiar, links com confirmação), editar a última pergunta (lápis ou ↑), Esc para parar, provedor escolhido por conversa, exportar em Markdown, fixar conversas, "ir para o fim", custo e tokens das chaves pagas, Imunidade e sismógrafo no resumo do PC e atalhos para as salas citadas.
- Novo: chave paga da Anthropic (Claude Haiku 5.5, Sonnet 5.5 e Opus 5.5) pelo SDK oficial, depois das grátis e até o teto do mês; cifrada no PC.
- Novo: memória v2 com busca de texto completo (SQLite FTS5, sem acento e por prefixo), memória ponderada (recência × importância × relevância), reflexões quando a importância acumulada passa do limiar e voz com humor (estado afetivo PAD, meia-vida de 6 h; muda o tom, nunca os fatos).
- Novo: o Cortex reinvestiga a própria previsão errada (replay), retifica a conclusão que dependia dela (os ajustes voltam para a fila) e pesa efeitos colaterais pelo que a pessoa usa, perguntando uma vez só na Conversa.
- Novo: convites de teste pela Conversa (objetivo, duração, o que muda e como volta; "Testar agora", "Depois", "Não" e "Parar o teste").
- Novo: caixa-preta — anel pré-alocado com os últimos minutos da sessão; FPS à metade, quadro acima de 250 ms ou PC sem responder viram incidente de 2 min; "Travou agora!" (botão, bandeja e Ctrl+Alt+F11); reconhece VRAM estourando, DWM, DPC/interrupções (áudio estalando), mouse 8 kHz e cache de shader após driver novo; incidentes no Cortex, em Sessões e na Conversa.
- Melhoria: o forjador pesa os ajustes pelo Diário de alterações (mexidos nos últimos 30 dias, mais recentes pesam mais; nenhum é podado); o caso "ajuste de latência" chega a "apoiada" nos PCs simulados.
- Melhoria: a referência de "PC parado" olha o disco além do processador (Windows e Linux); correlações usam diferenças de um minuto para o outro e atraso em minutos de relógio.
- Melhoria: com "reduzir movimento", as transições curtas do Cortex param; setas, Home e End no pacto e nos modos do extremo (roving tabindex).
- Correção: o chat passava por baixo dos botões da vigília e cortava o nome do modelo; topo fixo com a conversa vazia e barra de rolagem fina.
- Correção: "Rotina" deixava de ganhar crédito a cada causa ausente (liderava em PC sem causa).
- Correção: "Quem está usando mais agora" travava o processo principal por ~2 s (PowerShell em prioridade baixa, conta feita no Nexo, leitura compartilhada).
- Correção: o Nexo redesenha (ou recarrega) a janela quando o processo de vídeo cai, e a carga da placa da análise profunda vem em lotes curtos.
- Correção: o teste do laboratório do Cortex não começa junto com benchmark, análise profunda, teste com reinício ou otimização.
- Correção: catálogo de ajustes que falhava uma vez deixava tudo "risco alto" até reiniciar; janelas de Novidades e Nuvem desistiam após 40 tentativas; texto do Santuário em itálico (Cormorant regular embutida) e nome de jogo nas novidades; testes do Cortex contados como ajuste de risco ativo; erro do ambiente do Cortex sumia sem registro.
- Testes: suíte completa — 1.256 aprovados, zero falhas e um ignorado.

### 0.11.15: laboratório profundo, mais IAs, raciocínio sem chute e Imunidade (quinta parte)
- Aviso: quinta parte da atualização grande do Cortex, lançada em partes menores.
- Aviso: esta versão ainda não tem assinatura digital; a assinatura chega numa atualização futura. O aviso e os passos para abrir o Nexo continuam nas notas e no README.
- Novo: laboratório profundo — ajustes do registro que valem na hora (jogos e sistema) viram testes do Laboratório, com valor de antes guardado, volta automática se o app fechar no meio (recuperação na abertura) e o vencedor mantido no Diário de alterações com volta em um clique.
- Novo: testes de serviços, rede e placa de vídeo que pedem reinício são preparados pelo Cortex com guarda pré-voo (BitLocker e Secure Boot lidos; o Nexo nunca mexe no BCD); só a pessoa, presente, manda reiniciar.
- Novo: o Nexo abre como administrador em contas administradoras (UAC uma vez ao abrir; recusando, o app abre normal).
- Novo: Laboratório mais justo — ordem A/B/B/A, espera a temperatura voltar à base, veredito por bootstrap circular por blocos (ganho só com o intervalo de 95 % todo acima de zero) e busca TPE com eliminação sucessiva, pesando mais as medições com o mesmo driver de vídeo e o mesmo Windows.
- Novo: NVIDIA NIM, Cloudflare Workers AI, Google AI Studio e Mistral na fila da Conversa depois do OpenRouter e do Groq (chaves cifradas; os que podem treinar com os dados ficam por último e são avisados); llama.cpp local no fim da fila (só endereço do próprio PC); chaves pagas da OpenAI e do Google só depois dos grátis e até um teto mensal.
- Novo: raciocínio sem chute — sismógrafo da temperatura (t-digest + CUSUM, avisa mudança de patamar), surpresa bayesiana para ordenar observações e placar de acerto das previsões (Brier) que ajusta o tom da Conversa.
- Novo: Imunidade na sala Saúde — saúde do SSD NVMe com estimativa de fim de vida, telas azuis (driver culpado, WHEA, repetição), drivers vulneráveis/sem assinatura e estado do HVCI (módulos que mancham o kernel no Linux), limpeza do cache de shader após troca de driver (5 aberturas de carência), causa da queda de clock da CPU e da GPU, calor subindo ao longo das semanas (+4 °C) e Windows Update marcado para a hora de jogo ("Concluir antes de jogar", "Adiar 2 horas"; nunca desliga o Windows Update).
- Melhoria: a Conversa mostra o provedor de cada resposta; os avisos da Imunidade entram nos balões do Cortex com "Ver na sala Saúde"; o Laboratório anota o Windows e o driver de vídeo de cada medição.
- Correção: o instalador visual (Nexo-Instalador) não para mais em 0% com o código -1; ele pede a permissão de administrador (UAC) que a instalação em Arquivos de Programas precisa.
- Correção: o Nexo voltou a abrir depois de atualizar. Na primeira publicação da 0.11.15, o "abrir como administrador" fechava o app antes da janela e pedia a permissão por trás de tudo; agora a janela abre primeiro e o Windows pede a permissão na frente. Quem instalou a 0.11.15 antes deve instalar de novo por cima.
- Melhoria: o Nexo fica em Arquivos de Programas e abre como administrador sem o UAC (tarefas no Agendador do Windows, pelo atalho ou com o Windows); a troca de pasta pede o UAC uma vez e leva dados, ajustes e o início com o Windows; desinstalar tira as tarefas; fusíveis do Electron (`runAsNode`, `NODE_OPTIONS`, `--inspect`) desligados.
- Melhoria: rodar o instalador de novo por cima repara o Nexo (arquivos do app, tarefas de administrador e serviço de sensores conferido arquivo por arquivo; dados e ajustes ficam).
- Correção: o instalador fecha um Nexo preso da instalação antiga, e um desinstalador estragado não para mais a instalação com "Falha ao desinstalar".
- Correção: desinstalar remove o PawnIO quando foi o Nexo que o instalou (a marca `PawnIOByNexo` era apagada logo depois de gravada).
- Correção: com o Nexo aberto como administrador na bandeja, clicar no atalho volta a mostrar a janela.
- Correção: a janela abre na hora, sem esperar a conferência de administrador, e o Nexo não pede mais a permissão toda vez quando o serviço Servidor do Windows está parado.
- Segurança: alerta do CodeQL no fetch falso de um teste dos provedores (host conferido com `URL`) e 6 avisos do SonarCloud no código novo (promessa sem tratamento, caminho fixo do `nvme`, regex com retrocesso, comparação exata de número e parâmetro padrão); `npm audit` do app e do launcher e Dependabot sem alertas.
- Testes: suíte completa — 1.200 aprovados, zero falhas e um ignorado.

### 0.11.14: o Cortex ao vivo e sem interrupções (quarta parte)
- Aviso: quarta parte da atualização grande do Cortex, lançada em partes menores.
- Aviso: esta versão ainda não tem assinatura digital; a assinatura chega numa atualização futura. O aviso e os passos para abrir o Nexo continuam nas notas e no README.
- Novo: a Conversa responde ao vivo, palavra por palavra (sem meia palavra), com o selo "Escrevendo…"; se o modelo grátis cai no meio (erro, conexão cortada ou 30 s sem dados), outro modelo continua da mesma frase, sem repetir, com "Continuada por outro modelo" e os dois modelos ao passar o mouse.
- Novo: Groq como segundo provedor de IA grátis (Ajustes → Conexões), usado quando o OpenRouter está ocupado ou sem cota, inclusive no meio de uma resposta, ou sozinho; chave cifrada no PC e mesmo filtro de privacidade; cada modelo do Groq com o próprio limite, passando ao próximo quando um esgota.
- Novo: modo "Sem interrupções" (chave no topo do Cortex ou pedido na Conversa): sem bolinha no menu, cartão "O Cortex pede" e notificações de gravação/relatório do jogo; pedidos guardados nunca valem como "sim"; ao desligar, um resumo só do período.
- Novo: o Cortex escolhe a hora de falar, pesando a importância do aviso contra o quanto atrapalha (espera com jogo aberto e 3 min depois de fechar; com o PC em uso, só o importante).
- Novo: com a IA conectada, o modo extremo já vem ligado e testa os ajustes arriscados sozinho com o PC parado, mantendo as travas (volta ao original, ponto de restauração de 24 h criado com a pessoa presente, reinício sempre espera a pessoa).
- Novo: o modo extremo testa em rodadas com vários ajustes e combinações; a combinação que vence de novo na confirmação fica ativa como o plano "Nexo — Ajustado", registrada no Diário de alterações com volta em um clique.
- Novo: a IA descobre ajustes na internet (Super User, uma vez por dia com o PC parado; só o nome do sistema e do processador saem do PC); o que o Laboratório sabe testar é medido antes de recomendar, o resto vira ideia guardada; nada achado roda direto. Seção "Descobertas da IA na internet" na Análise do Cortex.
- Melhoria: modelos que raciocinam mostram "raciocinando antes de responder", com o raciocínio escondido (inclusive `<think>` no meio do texto) e fora do histórico.
- Melhoria: parar no meio guarda a parte já escrita ("Você parou a resposta aqui."); se todos os modelos caem, a parte escrita fica com "A resposta parou no meio" e Gerar de novo.
- Melhoria: pedidos do Cortex que esperam há muito tempo ganham peso até aparecer.
- Correção: o ícone e o nome do Nexo voltam a aparecer certos na barra de tarefas do Windows (antes podia ficar sem ícone ou como "Electron", mesmo reinstalando); a janela usa o ícone `.ico` nítido de 16 a 256 px e o instalador renova o cache de ícones do Windows.
- Segurança: alerta do CodeQL no fetch falso do Groq dos testes (host conferido com `URL`); `npm audit` do app e do launcher sem vulnerabilidades.
- Bastidores: rodar pelo código (`npm start`) usa o ID `com.samuklvm.nexo.dev`, para não misturar o cache de ícones com o app instalado.
- Testes: suíte completa — 1.140 aprovados, zero falhas e um ignorado.

### 0.11.13: o Cortex mais autônomo (terceira parte)
- Aviso: terceira parte da atualização grande do Cortex, lançada em partes menores.
- Aviso: esta versão ainda não tem assinatura digital; a assinatura chega numa atualização futura. O aviso e os passos para abrir o Nexo continuam nas notas e no README.
- Novo: com a IA na nuvem conectada, o modo recomendado do Cortex vira "Testar sozinho com o PC parado" e já vale antes da pessoa escolher; sem IA, continua "Só observar".
- Novo: pedido em frase livre na Conversa para o Cortex continuar testando com a pessoa usando o PC (e para voltar a esperar o PC parado), com o modo e um botão de voltar na página do Cortex. Jogo, bateria, calor e programas pesados continuam parando; verificação completa e manutenções seguem exigindo o PC parado.
- Visual: Campo do Sonho com flores que acendem e apagam e poeira de luz em três profundidades (respeita "reduzir movimento"); texto corrido do Cortex na Alegreya Sans (o chat da Conversa segue na fonte do app).
- Notas: aviso completo da assinatura nas notas da 0.11.12 e crédito "Inspirado em Hollow Knight: Silksong" nas notas da 0.11.9 e da 0.11.11.
- Novo: o Cortex pode executar quantos testes forem necessários; o contador mostra quantos testes de fato rodaram hoje. A análise profunda automática continua com a própria cadência e as travas de segurança permanecem.
- Novo: no chat, a pessoa pode pedir para começar um teste permitido naquele momento ou voltar a esperar o PC ficar ocioso. O pedido vale para a ação indicada; jogos em primeiro plano, bateria, calor excessivo e outros trabalhos pesados continuam bloqueando ou interrompendo medições quando necessário.
- Novo: mais instrumentos locais para o Cortex, incluindo medições de latência da memória e gravação no disco; no Linux, ficam disponíveis também testes de quadros, latência, timer, memória e disco.
- Melhoria: as medições locais podem ser canceladas sem serem apresentadas como falha; o teste de disco cria um arquivo exclusivo e confirma a limpeza mesmo após cancelamento, sem sobrescrever uma sonda anterior.
- Melhoria: a janela principal abre maximizada e respeita a área de trabalho disponível; janelas auxiliares e pop-ups limitam o tamanho à tela, com rolagem no conteúdo em vez de barras cortadas.
- Melhoria: o instalador visual permite escolher o idioma inicial entre os dez idiomas do app. Algumas áreas já têm tradução; a localização integral de todas as telas e textos dinâmicos foi adiada para uma atualização futura e não está incluída nesta versão.
- Melhoria: as atualizações são verificadas após a abertura e novamente a cada cinco minutos; se a sincronização da conta já estiver ativada, conectar a conta atualiza os dados sem exigir um segundo clique.
- Correção: o comando de desinstalação agora abre o desinstalador do Windows, aguarda o resultado e preserva a instalação caso a pessoa cancele.
- Segurança: dependências de build e do instalador atualizadas e fixadas com lockfile; `npm audit` do app e do launcher não reporta vulnerabilidades. A sonda de disco usa criação exclusiva para não tocar em arquivos existentes.
- Segurança: 3 alertas do CodeQL fechados (dupla desescapagem nas páginas de drivers, regex com retrocesso exponencial no nome da GPU e checagem de URL por trecho num teste) e os 5 avisos abertos do SonarCloud zerados.
- Bastidores: o build da release cria a release antes de enviar os arquivos em paralelo e retoma a publicação quando a tag já existe.
- Testes: suíte completa — 1.101 aprovados, zero falhas e um ignorado.

### 0.11.12: login Steam mais confiável
- Correção: quando o navegador não podia abrir no início do login Steam, a falha síncrona escapava do tratamento e deixava a tentativa pendente até cinco minutos; agora o erro é tratado imediatamente e o servidor local é fechado.
- Testes: cobertura de login Steam no cliente para retorno válido, estado antigo, passe inválido, timeout, falha ao abrir o navegador e respostas da API.

### 0.11.11: a sala Conversa (fim da segunda parte)
- Aviso: esta versão ainda não tem assinatura digital; a assinatura chega numa atualização futura. O aviso e os passos para abrir o Nexo continuam nas notas e no README.
- Aviso: a sala Conversa completa a segunda parte da atualização do Cortex (era para ter vindo na 0.11.10).
- Novo: sala Conversa ("A Câmara dos Ecos") para conversar com o Cortex pela IA na nuvem, com várias conversas (nova, busca, renomear, apagar), copiar, 👍/👎, gerar de novo, parar no meio, sugestões de pergunta e o passo a passo do que ele está fazendo; a memória fica fora do modelo.
- Novo: cenário "O Campo do Sonho" com animação (respeita "reduzir movimento"), paleta de luar na Conversa e chão em todas as câmaras.
- Mudança: a letra de livro de histórias fica só no diário, nos títulos e nos pensamentos do Cortex; o resto usa a fonte normal do app.
- Privacidade: resumo do PC sem o nome do PC e sem dados pessoais, botão "O que vai junto com a pergunta", conversas só no PC; política de privacidade atualizada.

### 0.11.10: a ponte para a IA (segunda parte)
- Aviso: esta versão ainda não tem assinatura digital; a assinatura chega numa atualização futura. O aviso e os passos para abrir o Nexo continuam nas notas e no README.
- Aviso: segunda parte da atualização grande do Cortex, lançada em partes menores.
- Novo: IA na nuvem (opcional) em Ajustes → Conexões, com a sua própria conta do OpenRouter (pelo navegador ou colando uma chave; chave cifrada no PC), sempre o melhor modelo grátis com os motivos, cota grátis à vista, rodízio quando um modelo está lotado, botão "Testar a IA" e modelos pagos opcionais (desligados, com teto por mês).
- Melhoria: "Testar agora" corta ao abrir um jogo ou tirar da tomada (e não corta mais ao mexer no mouse); trocar para "Pedir antes de testar" no meio de um teste arriscado também corta; cancelar a análise profunda para a rede na hora.
- Correção: o Cortex não fica mais preso no modo de trabalho pesado quando o sistema não informa a ociosidade; no Linux, o disco do sistema aparece com NVMe sem partição, LVM e disco criptografado.
- Acessibilidade: efeitos decorativos do Cortex e do Santuário escondidos dos leitores de tela; a vigília respeita "reduzir movimento".
- Privacidade: dados pessoais somem antes de qualquer texto sair para a IA; mapa de dados e política de privacidade com o OpenRouter.
- Segurança: ferramentas de build atualizadas (cross-spawn 7.1.2, tar 8.1.2, minimatch 11.0.10), zerando os alertas do Dependabot e do npm audit; avisos do SonarCloud corrigidos (função de pausa do Cortex, promessa solta em Ajustes → Conexões, canvases decorativos fora do foco do teclado).

### 0.11.9: as salas do Cortex (primeira parte)
- Aviso: esta versão ainda não tem assinatura digital; a assinatura chega numa atualização futura. O aviso e os passos para abrir o Nexo continuam nas notas e no README.
- Aviso: primeira parte de uma atualização grande do Cortex, lançada em partes menores; as próximas vêm em seguida.
- Novo: o Cortex ganha salas (Investigações, Análise e otimização, Sessões, Laboratório, Saúde); as páginas Análise e otimização, Sessões, Otimização extrema e Manutenção saem da barra lateral, e os caminhos antigos levam à sala certa.
- Novo: cada sala é uma câmara com cenário próprio em camadas com paralaxe (Biblioteca, Observatório, Câmara dos Registros, Câmara de Alquimia, Santuário), linha "agora" escrita pelo Cortex, a vigília (lanternas na lateral) e as "Habilidades desta câmara" no lugar das grades "Recursos".
- Novo: o Cortex faz a análise profunda sozinho (no máximo 1 vez por dia, PC livre, na tomada, frio e sem jogo; pergunta no modo Pedir; não roda no Só observar), respeita o calor normal de cada peça (para só com calor de verdade por 15 s), transforma os achados em pistas e mostra painéis e propostas a partir da memória; ajustes de energia de risco baixo são provados no laboratório antes de recomendar.
- Novo: sessões para sempre na memória do Cortex (sem o limite de 10, migração única; problema real pode abrir investigação), laboratório que passa o aprendizado para a memória, e Saúde com otimizar unidade e SFC como habilidades do Cortex (sozinho só com o PC parado há 20 min; administrador só com o seu "Fazer agora").
- Novo: modo extremo dentro do Cortex, na sala Laboratório (desligado por padrão; ENTENDO O RISCO; sozinho com ponto de restauração de 24 h ou só no "Testar agora"; mesmas travas).
- Mudança: saem os botões de apagar sessões; "Esquecer o aprendizado" vira "Recomeçar do zero" (o histórico fica); o teto de risco sai do "Pedir antes de testar" (quem tinha teto moderado ou alto passa ao modo extremo "só quando eu apertar").
- Correção: teste de desempenho travado não fica mais "em andamento" para sempre; ajustes visuais do Cortex (letras soltas, ícones, letra do texto corrido, largura e o selo "Recomendado").
- Melhoria: política de privacidade com o que as salas e a memória guardam, o que o Cortex faz sozinho em cada modo e o modo extremo; revisão do SonarCloud em src/cortex/skills.cjs.

### 0.11.8: o Cortex depois do primeiro teste de campo
- Aviso: esta versão ainda não tem assinatura digital; a assinatura chega numa atualização futura. O aviso e os passos para abrir o Nexo continuam nas notas e no README.
- Melhoria: o Cortex não investiga mais a carga do próprio jogo (processador ou memória cheios jogando) nem curiosidades como "a placa de vídeo sobe quando o processador sobe"; só pergunta quando o sintoma é problema. As investigações já abertas por isso são arquivadas como "não é problema", sem apagar nada.
- Melhoria: com o PC parado, o Cortex roda os testes que ajudam enquanto espera um problema repetir e faz todas as medidas de referência que faltavam (antes parava em duas).
- Melhoria: teste adiado em vez de descartado quando o PC está quente, na bateria ou com outro programa pesando (espera crescente, no máximo 3 vezes por dia), sem encher o diário de "Adiado".
- Correção: nomes certos dos sinais ("Temperatura mais alta do PC", antes como placa de vídeo, e "Espaço usado no disco"); o Cortex lembra dos jogos depois de fechar o app; o aviso de que um ajuste não foi desfeito aparece sempre; a cópia de segurança ao abrir espera o PC ficar livre; as pausas dizem "Pausei: …".
- Melhoria: revisão do SonarCloud (ordem fixa e explícita na chave dos pares de sinais do Cortex).

### 0.11.7: Cortex, o cérebro novo do Nexo
- Aviso: esta versão ainda não tem assinatura digital; a assinatura chega numa atualização futura. O aviso e os passos para abrir o Nexo continuam nas notas e no README.
- Novo: Cortex, o cérebro novo do Nexo, com página própria no menu lateral: memória eterna só neste PC (minutos medidos, eventos, retratos da máquina, hipóteses, testes e conclusões), investigação por hipóteses concorrentes (sempre com "uma causa que ainda não sei medir"), teste escolhido pelo que mais separa as hipóteses e conclusões honestas (suspeita, correlacionada, apoiada ou "não achei", com o que faltou medir).
- Novo: diário de investigações, com hipóteses, testes, provas e a linha do tempo do que o Cortex pensou.
- Novo: ritmo leve e profundo (leve enquanto a pessoa usa o PC ou joga; a fundo só com o PC parado há ~10 min e sem jogo; nunca junto do Laboratório, benchmark, análise profunda, otimização, gravação de sessão ou teste de FPS).
- Novo: três modos escolhidos na primeira abertura, inclusive para quem atualizou (Só observar, padrão; Pedir antes de testar; Testar sozinho com o PC parado, só risco baixo, no máximo 3 por dia e com volta ao original); "ENTENDO O RISCO" para liberar risco moderado ou alto; testes no Diário de alterações; exportação da memória do Cortex (a memória não tem botão de apagar).
- Novo: a Biblioteca da Memória, visual da página do Cortex inspirado em Hollow Knight: Silksong (cenário em camadas com paralaxe, globo que pulsa, efeitos de ambiente e criaturas que ganham cor quando a causa é provada), parado no modo Leve, com reduzir animações e com a janela escondida.
- Melhoria: barra lateral no tom de cada página (Cortex, Ajustes e Otimização extrema), com transição suave.
- Melhoria: seção nova "O Cortex (memória eterna)" na política de privacidade.
- Melhoria: revisão do SonarCloud no código do Cortex (ordem fixa e explícita das chaves da memória, Number.NaN, pontuação sem regex com retrocesso, canvas decorativos sem papel de acessibilidade e scripts de arte marcados como de desenvolvimento).

### 0.11.6: drivers sem janelas e o Santuário
- Aviso: esta versão ainda não tem assinatura digital; a assinatura chega numa atualização futura. O aviso e os passos para abrir o Nexo continuam nas notas e no README.
- Novo: "Baixar e instalar" na página de Drivers: baixa do site oficial, confere a assinatura e instala sem janela; avisa na primeira vez que aceita a licença do fabricante; recusa a telemetria onde dá (NVIDIA só com o driver, sem o NVIDIA App); instalador sem modo silencioso conhecido abre a janela, e um que trava é encerrado no tempo-limite com "Instalar com janela"; chave "Instalar sem janelas" para desligar.
- Novo: AMD com um clique pelo instalador oficial de detecção da página da AMD (aberta por trás); chipset AMD abre a página para escolher a placa-mãe e instala o que você baixar.
- Novo: placa de vídeo no "Adaptador de Vídeo Básico" reconhecida pelo código da peça ("Vídeo AMD/NVIDIA/Intel sem driver"), mesmo com outro vídeo funcionando.
- Novo: Atualizar tudo (uma por vez, placa primeiro e vídeo por último, ponto de restauração antes, dá para parar, confere no fim o que mudou de verdade) e backup e restauração dos drivers (pasta datada em Documentos ou na pasta do usuário quando Documentos está no OneDrive; restaurar não volta versão e confere a assinatura).
- Novo: mais fontes (assistente da Intel, Logitech G HUB e SteelSeries GG direto, Razer e Corsair pelo site, Visual C++ 2005 a 2013) e o Catálogo da Microsoft como último recurso para peça sem driver e sem fabricante (nunca pelo Windows Update, só assinado).
- Novo: "Bom para os seus jogos" no cartão da NVIDIA, histórico de versões com comemoração, busca, chips por grupo, filtro "só o que precisa de atenção", ordem guiada, bolinha na barra lateral e a constelação dos drivers no topo.
- Novo: Ajustes viraram o Santuário (salão desenhado a pena com lanternas, sinos, runas, ruínas e brasas; arte própria inspirada na ambientação de Hollow Knight: Silksong), com logins repaginados (Google, Steam, Xbox, Discord), barra de seções e busca de ajustes (também pelo Ctrl+K), encantos (Espetáculo, Modo jogo, Vela baixa), desfazer e restaurar o padrão, modo leve automático na bateria e nas sessões de jogo, mapa da privacidade, cópia dos ajustes num arquivo e o papel de parede "Santuário".
- Melhoria: revisão do SonarCloud (regex sem retrocesso nos catálogos da Lenovo, padrão do modo silencioso, canvas decorativo dos Ajustes e o exemplo do Catálogo da Microsoft nos testes).

### 0.11.5: drivers do fabricante do seu PC
- Aviso: esta versão ainda não tem assinatura digital; a assinatura chega numa atualização futura. O aviso e os passos para abrir o Nexo continuam nas notas e no README.
- Novo: drivers oficiais do fabricante do PC na página de Drivers (Windows): o Nexo identifica o modelo exato (Dell pelo código do sistema, HP pelo código da placa, Lenovo pelo tipo de máquina, ASUS pelo modelo) e lê a lista oficial da Dell, HP, Lenovo e ASUS/ROG; cada pacote que serve para uma peça vira um cartão "Pacote oficial" com Baixar, escolhido pelo código de hardware mais específico; peças sem driver ou com o driver básico do Windows viram atualização; vídeo continua sempre com NVIDIA/AMD/Intel; BIOS nova só vira aviso com a página de suporte; MSI, GIGABYTE, ASRock e Acer abrem a página de suporte; a lista é lida em segundo plano e o topo mostra o PC, quando a lista foi conferida e quando a fonte está fora do ar ou o modelo não tem lista.
- Melhoria: sem chute pela idade do driver: sem versão publicada pelo fabricante, o cartão diz "Confira no site"; o título do topo conta só o que o app sabe, cada peça uma vez.
- Melhoria: instalação mais segura: ponto de restauração só depois de conferir o pacote; listas da Dell e da HP só abertas com a assinatura do fabricante; só HTTPS e servidores oficiais exatos (também depois de redirecionar); .zip e .cab abertos numa pasta só de administrador, com o instalador assinado pelo fabricante do PC ou da peça, e sem instalador só com o catálogo (.cat) todo assinado; o arquivo instalado é conferido contra o baixado (SHA-256); quando o Windows já usa um driver igual ou mais novo, o app diz que nada mudou.
- Melhoria: a lista de fontes dos fabricantes fica no GitHub (docs/drivers/fontes.json), com cópia no app, para desligar uma fonte sem lançar versão nova; vigia novo "fonte-de-driver" avisa o criador quando a lista de um fabricante falha (no máximo uma vez por fonte por dia).

### 0.11.4: flores, código aberto e drivers com um clique
- Aviso: esta versão ainda não tem assinatura digital; a assinatura já foi pedida e chega numa atualização futura. O aviso e os passos para abrir o Nexo continuam nas notas e no README.
- Novo: o Nexo é código aberto, sob a GPL-3.0 (LICENSE e NOTICE.md); nome e ícone reservados à versão oficial; pull requests aceitos com os termos de contribuição.
- Novo: fundo animado do app, um campo de flores azuis que brilham sob o céu do Nexo (capim, pétalas no vento e vaga-lumes), tocado pela placa de vídeo; pausa fora de foco e fica parado no Modo Leve, com movimento reduzido ou com papel de parede próprio. Os instaladores ganharam a mesma arte, original do projeto.
- Novo: drivers com um clique na página de Drivers (Windows): o botão Baixar pega o arquivo oficial certo para a peça e o PC (NVIDIA para desktop ou notebook, Visual C++, DirectX 9 e .NET), com barra de progresso, cancelar, fila de até 4 downloads ao mesmo tempo e retomada se a internet cair; confere a assinatura do fabricante (e o código de conferência no .NET) antes de liberar; Instalar abre o instalador oficial, um de cada vez, com ponto de restauração opcional numa chave no topo da página; Reinstalar para placa NVIDIA em dia. Nunca pelo Windows Update.
- Novo: contagem de uso anônima, ligada por padrão (Ajustes > Privacidade e dados e nos dois instaladores): uma vez por dia o app avisa que este PC abriu, com um código do PC embaralhado (o identificador do sistema nunca sai do PC; reinstalar conta como o mesmo PC); desligar manda um único "+1 desligou" sem código; o instalador avisa instalou, atualizou e desinstalou sem travar a instalação; seção nova "Contagem de uso" na política de privacidade.
- Melhoria: relatórios de erro opcionais, ligados por padrão (Ajustes > Privacidade e dados); ao religar, só vai o que acontecer depois.
- Melhoria: a política de privacidade diz que o criador usa um assistente de IA (Claude, da Anthropic) para analisar a telemetria e os relatórios de erro, sem e-mails nem dados de conta.
- Melhoria: vigias de erro: os relatórios de erro (mesmo interruptor, ligado por padrão) passam a levar avisos de coisas funcionando de um jeito estranho (leitura impossível, sensores que somem, fonte de dados falhando, abertura lenta, céu lento, memória alta acima de 1,5 GB e contagem recusada pelo servidor), uma vez por abertura cada, só números e nomes fixos; só os avisos de depois de a 0.11.4 abrir; seção nova "Vigias de erro" na política de privacidade.
- Correção: o mapa do sistema dava erro quando a tela ainda não tinha tamanho; o cartão "Segundo plano durante os jogos" quebrava em sessões com um programa pesando por trás; no Linux, "Ver processos" abre o monitor do sistema da área de trabalho (GNOME, KDE, Xfce, MATE, LXDE ou Qt) e, sem nenhum, avisa em vez de dar erro, também pela paleta de comandos.
- Melhoria: revisão do SonarCloud (expressões regulares sem retrocesso na página de Drivers e na análise, promessas tratadas, sementes dos testes de desempenho em inteiro, script de desenvolvimento que só grava na pasta atual).
- Servidor: conector do Claude para o painel do criador (MCP com login pelo painel), com cartões "Conexões do Claude" e "O que o Claude fez" na aba Equipe e acessos; abas Usuários e Versões no painel, com o funil de downloads e usuários e a saúde por versão; cartão Vigias no painel e nexo_vigias e avisosAbertos no conector; "PCs com erro" conta só erros.

### 0.11.3: análise e otimização
- Novo: Análise e otimização numa tela só. Cada achado que pede ação tem um botão (ajuste automático, BIOS guiada com reinício direto nela, driver oficial, correções de rede, Gerenciador de Tarefas ou passo a passo).
- Novo: verificação completa de no mínimo 10 minutos: teste de estabilidade da memória, placa de vídeo sob carga, gravação real no disco, drivers por função, 30 dias de eventos com o código de cada tela azul e o tipo de cada desligamento, um minuto de rede, observação estendida, carga no processador e os erros registrados durante os próprios testes.
- Novo: causa provável das telas azuis, desligamentos e travadas, cruzando todas as pistas (memória, placa de vídeo, driver, disco, processador, fonte ou calor), com "Por que eu acho isso" e o botão certo.
- Novo: Otimizar este PC. Plano para este PC (jogo escolhido, inclusive Roblox; rede; energia; o que abre com o Windows; ajustes do sistema), uma permissão só do Windows com ponto de restauração, medição antes e depois, desfaz sozinho o que piorar e confere depois do reinício o que só vale depois de reiniciar. Tudo no Diário com "Reverter".
- Novo: página de Drivers no lugar de Otimizar: cada driver com o ícone oficial do fabricante, para que serve, instalado e mais recente (NVIDIA e .NET consultados nas fontes oficiais), estado e botão para o site oficial; também Visual C++, DirectX 9, .NET, Vulkan, PhysX, dispositivos sem driver e todos os outros dispositivos. Nunca pelo Windows Update.
- Novo: a Análise vira o espaço: céu animado (Full HD ou 4K, conforme a tela e a placa de vídeo), nebulosa, aurora, Via Láctea, constelações de verdade e estrelas de quatro pontas; a constelação reage à otimização.
- Melhoria: Limpeza segura, Plano de energia e Início com o sistema foram para a Manutenção.
- Correção: o botão do assistente de drivers da Intel não abria a página.

### 0.11.2: análise profunda
- Novo: análise profunda em Análise (no mínimo 60 s, mais quando precisa): peças entendidas pelo nome (chipset e o que ele permite, geração do processador e caminho de upgrade, velocidade de cada pente pelo código, link PCIe da placa de vídeo e do SSD, porta e taxa do monitor), 30 dias de eventos, o que roda por trás do jogo (jogo, launchers e o próprio Nexo fora da conta), teste de carga com a placa de vídeo acordada, plano para o PC (BIOS, laboratório, acompanhar) e comparação com a análise anterior. Também no Linux.
- Novo: constelação do PC durante a análise (cada peça acende e ganha o nome) e relatório com a carta celeste do PC, nota, placar, termômetros até o limite da peça e as pistas do PCIe.
- Melhoria: reconhecimento de peças do Core 2 ao Core Ultra, Ryzen, Xeon de placas X79/X99, Steam Deck e Snapdragon; placas de vídeo de jogo, de estação de trabalho e integradas; chipsets com prefixo do fabricante; códigos de pente de dezenas de marcas; SSD/HD pelo modelo; placas de rede.
- Melhoria: o botão do painel do criador aparece e some quando a conta entra ou sai da equipe, sem religar a sincronização; as novidades do app ficam só com o que muda para quem usa.
- Correção: o experimento do plano de energia media o plano atual inteiro e só depois o novo (o processador mais quente fazia o novo parecer pior); agora mede em pares intercalados. O laboratório chamava de "piorou" um ajuste com ganho composto positivo quando um teste de peso baixo caía; o veredito agora acompanha o ganho composto e o custo fica anotado.
- Correção: a tabela de resultados do laboratório mostrava "undefined" em quatro colunas.

### 0.11.1: revisão completa
- Novo: relatórios de erro sempre ligados (só os erros de depois da atualização, sem nome de usuário, pastas ou texto digitado); o e-mail da conta Google vai junto e desmarcar em Ajustes tira o e-mail também dos relatórios já enviados. Telemetria e sincronização continuam opcionais.
- Novo: as sessões dizem o que limitou o PC (processador, um núcleo, placa de vídeo por energia, calor, memória de vídeo ou clock baixo, memória, limite de quadros); telemetria com o resumo parcial do dia em curso e o que limitou o PC; registro de erros com ações lentas, travadas, interrupções e a trilha antes de cada erro.
- Novo: painel do criador com usuários novos (sem contar atualizações), o que limita os PCs e visual novo.
- Melhoria: sensores não congelam sem foco; carga da placa pelo núcleo 3D e motivos do clock baixo pelo nvidia-smi; FPS da sessão inteira e "1% baixo" como média do pior 1%; jogos com anticheat reconhecidos; sonda mais leve; régua do clock pelos minutos com carga; aprendizado salvo antes do histórico.
- Melhoria: revisão de segurança e qualidade com SonarCloud, CodeAnt e três auditorias (programas do sistema pelo caminho completo, sem código a partir de texto, política de segurança fechada, login com prazo, regex sem retrocesso, acessibilidade).
- Correção: modo extremo abortava no começo pelo próprio aquecimento; erro antigo do Windows culpava o ajuste seguinte; pico de 1 s de RAM marcava a sessão; registro de erros perdia contagem e podia crescer além do limite; diagnóstico do app não era salvo; servidor aceitava dia futuro e dava erro interno com login malformado; aviso do Linux dizia que o Nexo não envia telemetria.

### 0.11.0: mais espaço e mais leve
- Novo: entrar com a Steam (login oficial; jogos da conta e conquistas pelo servidor, sem chave da pessoa).
- Novo: diagnóstico de rede em Manutenção (DNS, IPv6, proxy, cabo, site de verdade) com correções reversíveis pelo Diário.
- Novo: recursos de cada tela em grupos (Fixados, Leituras, Ferramentas, Ações), cartões maiores e "ver mais".
- Novo: a sincronização leva a cor de destaque e as opções do céu; telemetria com o resumo do dia completo, enviado depois que o dia acaba.
- Melhoria: animações decorativas num relógio único de até 30 quadros e cartões sem desfoque próprio: o modo Completo pesa bem menos na placa de vídeo; o mapa do Início para com o app sem foco.
- Correção: memória do Hardware em "B" e sensores "SmallData"; barra da memória livre invertida; limpezas contando como alteração ativa; programa repetido nos cartões; "-0,0".

### 0.10.0: noite viva
- Novo: céu vivo (estrelas piscando, estrelas cadentes, chuva de meteoros) e vagalumes, com opções em Ajustes > Aparência.
- Novo: sete cores de destaque e tom do céu que acompanha a hora.
- Novo: mais de 30 recursos em cada uma das 12 telas (389 no Windows, 375 no Linux), com busca, filtros e favoritos.
- Novo: janela de novidades depois de cada atualização.
- Melhoria: interface repaginada (vidro, neon, títulos, botões) e um teste que confere os arquivos do instalador.

### 0.9.0: servidor do Nexo (sincronização, erros e telemetria)
- Novo: sincronização entre PCs com o login do Google; cópia criptografada por PC e escolha do que trazer de outro PC.
- Novo: relatórios de erro agrupados (sem nome de usuário nem pastas; e-mail opcional) e telemetria diária anônima, tudo desligado por padrão.
- Novo: registro de erros local em Ajustes e pergunta única na primeira abertura.
- Correção: login com Google nas versões publicadas.

### 0.8.1: correções do teste num PC de verdade
- Correção: limites de aviso e crítico do SSD NVMe apareciam como temperatura; mínimo e máximo "0 °C" viram "—".
- Correção: a conferência do laboratório conta só o que vale neste PC (sem núcleos P/E quando não há) e o espaço de ajustes mostra os números do PC.
- Correção: Atlas com os grupos novos do laboratório, o Raio-X e o teste com reinício.
- Correção: Manutenção mostra a temperatura e o tipo do disco; o Início não usa mais uma temperatura antiga depois de reiniciar o app; notas da atualização sem palavras cortadas.

### 0.8.0: otimização extrema no último nível
- Novo: laboratório com 71 ajustes ocultos e 393 opções (processador, núcleos, estados ociosos, núcleos híbridos, temperatura, SATA, NVMe, PCIe, Wi-Fi), nove testes (inclusive ritmo de quadros, timer, memória e rede), ordem ABBA, objetivo da sessão, triagem em duas etapas, combinações inéditas, exploração radical e risco alto.
- Novo: Raio-X do PC com 109 ajustes e 309 opções (registro, 30 serviços, plano de energia ativo, rede, navegadores), evidência de cada um, aplicar e reverter pelo Diário; o que reduz a segurança fica recusado.
- Novo: teste com reinício: mede o PC reiniciando sem e com os ajustes (A, B, B, A) e só mantém o que ganhou nos dois lados.
- Melhoria: 180 testes automáticos, com testes de força bruta contra as travas de segurança.
- Novo: leituras em tempo real (painel a cada 1 s, sensores a cada 2 s) sem travar, com a opção "Velocidade das leituras".

### 0.7.1: revisão completa
- Correção: notas da atualização em todos os passos (baixando, baixada, erro); botão "Verificar novamente" com o estado certo.
- Correção: temperatura 0 °C ignorada em todas as fontes e no histórico antigo.
- Correção: sessões duplicadas e gravação travada; mensagens claras na manutenção (UAC recusado, SFC com avisos).
- Correção: serviço de sensores espera o processo fechar ao atualizar ou remover; biblioteca com confirmação ao tirar jogo e aviso de capas que não fica para sempre; CSV com vírgula decimal.
- Correção: acentos dos planos de energia, coluna que vazava em Otimizar, janelas sobrepostas, observador de jogos que se recupera sozinho.
- Melhoria: histórico 60% menor, gráficos sem redesenho excessivo, FPS ligado por padrão quando pronto, serviço de sensores no Diário, textos para o público.

### 0.7.0: temperatura do processador, tudo no mais recente
- Novo: serviço de sensores com o driver PawnIO (Windows) para ler a temperatura do processador e da placa-mãe; instalado com permissão (UAC) e removido na desinstalação.
- Novo: fonte Inter embutida.
- Melhoria: animações refinadas (curva única, uma entrada por página, fundo com inércia).
- Melhoria: Electron 45.2.3, electron-updater 6.8.11, .NET 10, Node 24 e ações do GitHub atualizadas.
- Correção: notas da atualização em HTML cru, bandeiras que viravam letras, temperatura falsa de 0 °C e alerta do Dependabot (minimatch 11).

### 0.6.2: sensores e FPS de volta, biblioteca mais certinha
- Correção: o coletor de sensores voltou ao instalador do Windows (estava fora desde a 0.4.0).
- Correção: PresentMon 2.6.0 embutido, com integridade conferida; o FPS funciona sem baixar nada.
- Correção: planos de energia que vinham vazios em alguns PCs; menu lateral que ficava aberto cobrindo o título.
- Correção: conteúdo extra (DLC) fora da biblioteca; programas da Steam no filtro “Apps”.
- Correção: Atlas lê “Gravar o que aconteceu” do lugar certo; unidade sem letra repetida; atividades repetidas agrupadas; total de conquistas sem conta conectada.
- Mudança: software proprietário (todos os direitos reservados), continua gratuito.

### 0.6.1: Discord oficial e login com Google
- Novo: status do Discord com o app oficial “Nexo Device Care” (ícone, tempo de jogo e botão “Conhecer o Nexo”), sem configuração.
- Novo: login com Google ativado.

### 0.6.0: Linux, página completa do jogo e contas conectadas
- Novo: suporte a Linux (AppImage e .deb) com sensores, sessões, FPS pelo MangoHud, biblioteca Steam/Heroic, perfis de energia e laboratório.
- Novo: página de cada jogo com visão geral, conquistas (com raridade global), novidades e atualizações oficiais e desempenho.
- Novo: capas oficiais (Steam e Microsoft Store) e contas conectadas (Steam deste PC, Steam Web API e Discord).
- Melhoria: modo leve automático, animações pausadas sem foco, leituras espaçadas em segundo plano e custo do Nexo em Ajustes.
- Correção: caixa de consentimento do laboratório, workflow de release, gráfico de FPS, datas quebrando linha, caminhos da Steam e limpeza completa de HTML nos textos da Steam.
- Mudança: removido o cartão da Nintendo.

### 0.5.0: Otimização extrema (beta), biblioteca de jogos e Atlas
- Novo: Otimização extrema (beta), um laboratório autônomo com cópia do plano de energia, ponto de restauração, medição A/B contra o ruído, guardas, recuperação automática e modos assistido e autônomo.
- Novo: biblioteca de jogos (Steam, Epic, GOG, Xbox, EA, Ubisoft, Battle.net, Riot, Rockstar e manuais).
- Novo: sessão automática ao abrir um jogo, bandeja e iniciar com o Windows (opcionais).
- Novo: liberação automática do FPS (Performance Log Users) com reversão no Diário.
- Novo: Atlas de opções (41 itens, com mitos e bloqueios) e conta Google opcional.
- Melhoria: sessões medem a 1 Hz com jogo em tela cheia; elevação centralizada; desinstalação mais completa.
- Dependências: Electron 42.11.16 e electron-builder 26.18.0.

### 0.4.0: Sessões de observação
- Sessões com relatório do que limitou o PC (placa de vídeo, núcleo do processador, memória, calor ou programa em segundo plano), sonda de programas e FPS pelo PresentMon.

### 0.3.0: Catálogo, Diário e perfis
- Catálogo de operações com risco e fontes, Diário com reversão, medição A/B do plano de energia e perfis de uso (Jogos, Trabalho, Geral).

### 0.2.0: Nova interface e motor local
- Interface repaginada, papel de parede do instalador, motor local de análise (rotina, lentidões, culpados, previsão de disco), instalador visual e desinstalação completa.

---

## English

### 0.11.21: the mechanic on duty (eleventh part)
- Notice: eleventh part of the big Cortex update, released in smaller pieces.
- Notice: the translation is still incomplete (seven languages between 94% and 98%, Chinese near 60% and Russian a little under half); what is missing shows in English or Portuguese.
- Notice: this version is not digitally signed yet; the notice and what to do remain in the notes and the README.
- New: rebuilt Drivers screen, with one answer per part, details on the side, a progress bar on every screen and a single restart notice.
- New: official NVIDIA, AMD, Intel, ASUS, HP, Dell and Lenovo lists, Windows Update drivers inside Nexo, the Microsoft Catalog by the part's full code and an optional Studio driver.
- New: go back to the previous driver, black screen watch, dangerous driver list (LOLDrivers), BitLocker key question, nothing installs with a game open and an anonymous list of versions that caused trouble.
- New: one-click repairs for Windows Update, sound, a monitor stuck at 60 Hz, a USB device with code 43 and the Bluetooth headset microphone.
- New: warnings for a disk losing data, battery, SSD, ECC memory, blue screens with context, heat over the months, Windows Update going in circles, graphics card limits and a replaced PawnIO.
- New: encrypted DNS, a fallback when the network's DNS stops (off), packets lost on the way (MTU) and large downloads that wait for metered internet or a game.
- New: Atlas with a certainty badge and 12 options, variable refresh guide, competition for the graphics card, MSI interrupts, Windows 11 precise clock and quiet hours.
- New: caches for creators and developers, Dev Drive and the same in-game care for editing, 3D and sound.
- New (Linux): Drivers page with LVFS, "Tidy up the PC when a game opens", Lab with processor, disk, zram, MGLRU and GameMode, organized upload queue, BBR and boot reading through systemd.
- Improvement: over 15 thousand new translations, mostly in German, Italian, Japanese and Korean.
- Improvement: hidden browser light during games, memory compression and SysMain turned back on, Change log scoreboard, Windows startup comparison and driver reading without PowerShell.
- Fix: the power plan per game, "Tidy up the PC when a game opens" and "Cooler graphics card in games" never turned on.
- Fix: HP and Lenovo lists; driver dates one day early; Nexo suggested removing itself from startup; SysMain on "Manual"; 0 and 14% reserves in X-ray.
- Fix: checking a large download pushed the game out of memory; shader cache in use; a single list of what cleanup never deletes.
- Behind the scenes: Microsoft Store package, GPG signature and SignPath signing ready and off until the keys exist; eight security fixes in the build tools.
- Tests: full suite — 2,710 passed, zero failures (4 skipped on Linux).

### 0.11.20: the stutter detective (tenth part)
- Notice: tenth part of the big Cortex update, released in smaller pieces.
- Notice: the translation is still incomplete (English, Spanish and French almost done, German near 80%, four languages at two thirds and Russian at half); what is missing shows in English or Portuguese.
- Notice: this version is not digitally signed yet; the notice and what to do remain in the notes and the README.
- New: a Black box that names what held the PC (live Windows events through the system service; PSI, PipeWire and sysfs on Linux), a pause of the PC or only of the game (100 Hz pulse) and who is blocking whom (WCT), which does not run with an anti-cheat open.
- New: a timeline for every stutter, a `.nexotrace` file without personal data, "Froze just now!" that finds the bad frame, stutter search in Conversation and investigations opened right away.
- New: smoothness score in the report, with the moment it got worse and a comparison with earlier sessions and tweaks; causal links learned at night (PCMCI+).
- New: the PC tidied up when a game opens (power, background programs and cores), earlier NVIDIA fans (off), full internet test (RPM), memory leaks and standby memory (off).
- New: a shield against made-up answers, with the origin of every memory, calibrated confidence, anchors in PC measurements, checked statements and AIs that try to knock the answer down.
- New: graphics card connection, USB port map, SSD read with a queue and BypassIO state, Ryzen blocks, fTPM stutter and the "Cold forge" badge.
- New (Linux): foreground game on Sway, Hyprland and similar, Deep look (bpftrace), Game scheduler (sched_ext), AMD card usage and an NVIDIA shader cache warning.
- Improvement: memory given back in the tray, minimized, covered or unfocused (from 187 to 21 MB of Nexo's own, minimized, on a test Windows with no graphics card), with no change in the visuals.
- Improvement: video memory counted for the game alone, return from Alt+Tab, the frames' path to the screen, programs over the game and hitches according to the monitor.
- Improvement: Ollama within free video memory, the person's power plan is never edited, PresentMon checked before opening and a binary sensor channel.
- Fix: the hidden app used as much memory as when open; the animated background ran with a game in front; "Diagnose the network" did nothing; error messages with a raw technical piece.
- Fix: the graphics card test stopped when the window was hidden; session summary with a capital letter in the middle; Linux texts about Wayland.
- Tests: full suite — 2,341 passed, zero failures (4 skipped on Linux).

### 0.11.19: the Cortex that thinks all day (ninth part)
- Notice: ninth part of the big Cortex update, released in smaller pieces.
- Notice: the translation is still incomplete (about two thirds of the texts in 8 languages and half in Russian); what is missing shows in English or Portuguese.
- Notice: this version is not digitally signed yet; the notice and what to do remain in the notes and the README.
- New: continuous thinking with free AI (every 10 min idle, 20 in use, never in a game), a local pulse of 28 readings per second with surprises by context, a night scientist, nightly math (t-digest and CUSUM) and ideas in three levels.
- New: "While you were away" on Home, a label in Conversation with what Cortex is doing, and optional search by meaning (FTS5 and vectors, 157 MB local model).
- New: Conversation switches free AIs mid-answer, works with no AI, reads images, goes back (/rewind), summarizes (/compact), looks up memory in parts and reads Windows logs through internal read-only MCP servers, with five investigation guides.
- New: a swarm of up to 5 free AIs with four verifiers and weight by accuracy, optional tie-break with a paid AI (off), AI hypotheses as weak suspects and a reasoning board that survives switching AIs.
- New: Z.ai, Jan, KoboldCpp and GPT4All; a governor that puts the person first; "Right the first time" in the AI X-ray; AI catalog through the CDN.
- New: guardian against Windows Update, restarts with reasons and gates, return of a pending tweak after a crash and active hours from real use.
- New: faster startup (programs unused for 14 days, each one's delay and a `WaitForIdleState` test) and a power plan per game.
- Improvement: A/B tests that continue for up to 30 days in the same environment, a 10 s check before measuring, recipes proved by the Lab and an exam of every stutter with WHEA errors.
- Improvement: findings with Microsoft Learn, NVIDIA notes, the kernel and ArchWiki; a closed list of folders and file types for the AI.
- Improvement: What's new window with an emoji per item, a color per version and months; more transparent sidebar.
- Fix: restarting from Nexo no longer uses Windows' forced close, and the restart test waits for a call or an unsaved file.
- Fix: a discarded link that regained weight; Conversation breaking without Cortex's memory; searches without the Windows version; repair or cleanup cut off by a shutdown on Linux.
- Behind the scenes: request limits on the server, with Upstash and QStash optional and off; voice lint in the 10 languages; the test installer opens the app and checks the readings.
- Tests: full suite — 2,086 passed, zero failures (3 only run on Windows).

### 0.11.18: a fresh Nexo and a Cortex you can watch (eighth part)
- Notice: eighth part of the big Cortex update, released in smaller pieces.
- Notice: the translation is incomplete in this version; what is missing shows in English or Portuguese, and the app tells anyone using an incomplete language (percentage in Settings, General). The rest arrives in the next updates.
- Notice: this version is not digitally signed yet; the signature arrives in a future update. The notice and what to do remain in the notes and the README.
- Notice: each app update now shows one Windows permission prompt after you click install.
- New: reorganized interface in the same style (one main button per block, side menu with names, Home with one reading per component, Settings in six tabs with search, Cortex with tabs at the top) and a redesigned What's new window.
- New: Biome Flowers, the animated WebGL default background, with a resolution that adapts to the PC; the 16.6 MB video left the installer.
- New: Cortex Glass Box — "Live Mind" in 8 states, last 24 hours kept only in memory, pause, "Ask in Chat" and "While you were away".
- New: `NexoBroker` system service (.NET 10) with a closed list of actions; the screen opens without administrator, "Optimize this PC" with almost no UAC and "Test alone" with a single permission. Without the service, Nexo opens as before. On Linux (.deb), `nexo-helper` with polkit for TRIM.
- New: backup before every Windows change (`copias` folder, restorable without the app) and self-healing Cortex memory with verified backups.
- New: "Which AI to use: free or your own key?" guide, paid key cap checked before each question, daily token limit, monthly estimate and price change notice; Gemini 3.8 Flash as the default for Google keys; local AI found automatically (Ollama, LM Studio, llama.cpp).
- New: "Support the creator" button (Patreon) in the top bar.
- Improvement: X-ray, deep analysis, optimizer, Lab, Cortex, drivers, sessions, Change log, What's new, notices and errors moved to the language files, with each language's numbers, dates and plurals.
- Improvement: Conversation reads more of the app through in-memory MCP, corrects its own request once and asks for confirmation to change anything after reading outside text.
- Improvement: games noticed by window event, PDH measuring in a single process, shared-memory sensor ring and motherboard temperature without PowerShell.
- Improvement: long history summarized by hour (3 years from ~530 ms to ~12 ms), CJK search in memory and tuned SQLite; Change log v2 with the previous value byte for byte.
- Improvement: power shield (the PC does not sleep in the middle of a requested task), screen and helper process recovery, Light mode from 56% to 5% of one core (measured without a graphics card).
- Improvement: asynchronous system vault, a single personal data filter, external links on a closed list, local switches to turn features off and public lists through the CDN.
- Improvement: send queue for errors and telemetry, never with a game in front; with telemetry on, a daily summary of the PC's measurements.
- Improvement: groundwork for Cortex in a separate process (`app.utilityWorker`, off by default) and a sequential A/B test engine (no effect for users yet).
- Improvement: Linux Hardware screen with kernel, graphics session, video driver and power profile.
- Fix: Conversation — raw tool commands in the chat, open/focus/volume not receiving the app name on Windows, Microsoft Store apps and scrolling the live reasoning.
- Fix: What's new window that vanished; technical text in the AI's timeline guesses; confirmation phrase that only worked in Portuguese.
- Fix: AI — cut-off answers left out of the cap, two questions sharing the same headroom, OpenRouter's spending limit read as a rejected key and a day-long pause after too many questions in a minute.
- Fix: blank screen after an error; declining UAC midway through the optimizer hid what had worked; "Update all" miscounted drivers waiting for a restart.
- Fix: REG_QWORD in the backup; removing the sensors deleted other settings; power saver plan, history and "last cleanup" on Windows in other languages; folders with curly quotes in the name.
- Fix: the end-of-login page does not accept code from the address; a piece of an email in the error log; Nexo's own processor use.
- Fix: Linux — processor clock missing from several screens and Windows scripts inside the package.
- Behind the scenes: single `/v1/ingest` upload on the server, server publishing fixed, long and visual tests, a "build a test installer" workflow and updated `plist` (high severity, build tool only).
- Tests: full suite — 1,748 passed, zero failures (3 only run on Windows).

### 0.11.17: hands-on Cortex, 10 languages and Sync 2.0 (seventh part)
- Notice: seventh part of the big Cortex update, released in smaller pieces.
- Notice: this version is not digitally signed yet; the signature arrives in a future update. The notice and what to do remain in the notes and the README. New policy in `.github/CODE_SIGNING.md`, and every release ships `SHA256SUMS.txt`.
- New: Conversation controls the app and the PC through tools (disk test, Immunity, network, Cortex modes; open site/folder/program, window, volume, brightness, power plan, close a program), with result cards, confirmation for anything that changes something and Undo; everything in the Change log.
- New: Conversation is Cortex's first room, with a live status bar, and guided free AI onboarding (Groq and NVIDIA as backups).
- New: scientific coordinator while the PC is idle, AI-designed test methods (measurement only, checked before running) and an anonymous Global Method Library (BLAKE3, Bayesian ranking per hardware, revocation; publishing and voting only with telemetry on).
- New: AI router (local intent, per-model profile, deterministic bandit), Zero-429 quota guard, failover, privacy rings, AI Fan X-ray and one-click OpenRouter with PKCE.
- New: E2EE Sync 2.0 (AES-256-GCM, 24 words, approval from another PC, cursor-based delta, offline queue, hybrid clock, Merkle), through the server, Google Drive, OneDrive or the local network (mDNS + TLS-PSK), selective sync, optional account vault and `.nexoseed` backup (Argon2id).
- New: Nexo in 10 languages (pt-BR, en, es, fr, de, it, ja, ko, zh-CN, ru) or Automatic, including tray, notifications, AI and number/date formats.
- New: Detection 2.0 — Riot, Battle.net and Lutris in the Library, Vanguard guard (DevOverrideEnable), passive anti-cheat detection, hybrid GPU, VRR, process tree, PCI IDs and context (meetings, recording, builds).
- Improvement: black box with a shared 16,384-sample ring (over 4 h) streamed to disk, and the Cortex engine gets leads from recent stutters, a changed graphics driver and temperature (slice 18.1a). Also from 18.1b: frame governor (drops blur and lowers the sky under load, stops with a game or hidden window), off-screen freezing, LTTB in charts and a fuller cost meter.
- Improvement: Cortex modes survive restarts (`state.db`); continuous evidence weight; room for thinking models; app split into parts of at most 450 lines; six fewer functions on the bridge.
- Fix: GPU sensors with no data show "no data"; UAC at most once and admin check in 3 s; sensor service repair restarts the service; install count re-checked.
- Fix: Cortex — changing the permission stops the test, "test while in use" ends only on success, active risk counts a tweak that failed to roll back, fewer than 3 rounds is not "equal", tests unrelated to the symptom do not run.
- Fix: Conversation — truncated answer marked incomplete, questions are not mistaken for commands, real sync status; AI — paid models only if listed, no retry on 402/403, jitter when several limits reset together.
- Fix: the first published 0.11.17 did not open (language was set up before the channel registry); re-released with the fix and a startup-order test.
- Fix: in the re-released 0.11.17 the dashboard showed no readings ("Open the desktop app to monitor"): the system reading had dropped out of the screen bridge. It is back, with a test that checks every function the screen uses.
- Fix: the What's new window flashed and vanished on Windows (the first window closes to become administrator and had already marked it as seen). It now counts as seen only when you close it.
- Fix: hardware GPU throttling in "what limited it"; automatic sessions do not open the report; ghost Riot games are gone.
- Behind the scenes: Admin Panel 2.0 (fleet, per-version triage, flags/kill switch, canary, export to Claude, audit, webhooks), `announce` job in the release (SHA256SUMS, site notice, winget) and MSIX groundwork.
- Tests: full suite — 1,380 passed, zero failures.

### 0.11.16: Cortex that never stops thinking and the black box (sixth part)
- Notice: sixth part of the big Cortex update, released in smaller pieces.
- Notice: this version is not digitally signed yet; the signature arrives in a future update. The notice and the steps to open Nexo remain in the notes and the README.
- New: Conversation shows "Thinking… N s" and then "Thought for N s", with the reasoning summary (it stays with the person and never goes back to the AI). Works with OpenRouter and Groq/DeepSeek reasoning and with <think> tags.
- New: continuous thinking — with the PC idle for 10 min, no game, plugged in and no test, Cortex reflects and prepares the next answer with the free AI (never a paid key; at most 6 a day), under "While the PC was idle, I thought…" with "Ask this".
- New: Markdown in answers (headings, tables, code with Copy, links with confirmation), edit the last question (pencil or ↑), Esc to stop, provider chosen per conversation, export as Markdown, pinned conversations, "jump to the end", cost and tokens for paid keys, Immunity and the seismograph in the PC summary, and shortcuts to the rooms mentioned.
- New: paid Anthropic key (Claude Haiku 5.5, Sonnet 5.5 and Opus 5.5) through the official SDK, after the free ones and up to the monthly cap; encrypted on the PC.
- New: memory v2 with full-text search (SQLite FTS5, accent-insensitive and by prefix), weighted memory (recency × importance × relevance), reflections when accumulated importance crosses the threshold, and a voice with mood (PAD affective state, 6 h half-life; changes the tone, never the facts).
- New: Cortex re-investigates its own wrong prediction (replay), corrects the conclusion that depended on it (its tweaks go back to the queue) and weighs side effects by what the person uses, asking only once in Conversation.
- New: test invitations in Conversation (goal, duration, what changes and how it rolls back; "Test now", "Later", "No" and "Stop the test").
- New: black box — a preallocated ring with the last minutes of the session; FPS halved, a frame over 250 ms or an unresponsive PC become a 2-min incident; "It froze now!" (button, tray and Ctrl+Alt+F11); recognizes VRAM spilling, DWM, DPC/interrupts (crackling audio), 8 kHz mice and shader cache after a new driver; incidents in Cortex, Sessions and Conversation.
- Improvement: the hypothesis forge weighs tweaks by the Change log (changed in the last 30 days, recent ones weigh more; none is pruned); the "latency tweak" case reaches "supported" on the simulated PCs.
- Improvement: the "idle PC" baseline looks at the disk as well as the processor (Windows and Linux); correlations use minute-to-minute differences and a delay in clock minutes.
- Improvement: with "reduce motion", Cortex's short transitions stop; arrows, Home and End in the pact and extreme-mode options (roving tabindex).
- Fix: the chat went under the vigil buttons and cut off the model name; header stays at the top with an empty conversation and a thin scrollbar.
- Fix: "Routine" no longer gains credit for every absent cause (it led on PCs with no cause).
- Fix: "Who is using the most right now" froze the main process for ~2 s (PowerShell at low priority, the math done in Nexo, shared reading).
- Fix: Nexo repaints (or reloads) the window when the graphics process crashes, and the deep analysis graphics load runs in short batches.
- Fix: the Cortex lab test no longer starts together with a benchmark, the deep analysis, a restart test or the optimization.
- Fix: a tweak catalog that failed once left everything "high risk" until restart; News and Cloud windows gave up after 40 tries; Sanctuary body text in italics (regular Cormorant now bundled) and a game name in the news; Cortex tests counted as active risky tweaks; Cortex ambient errors disappeared without a log entry.
- Tests: full suite — 1,256 passed, zero failures and one skipped.

### 0.11.15: deep lab, more AIs, reasoning without guessing and Immunity (fifth part)
- Notice: fifth part of the big Cortex update, released in smaller pieces.
- Notice: this version is not digitally signed yet; the signature arrives in a future update. The notice and the steps to open Nexo remain in the notes and the README.
- New: deep lab — registry tweaks that apply right away (games and system) become Lab tests, with the previous value saved, automatic rollback if the app closes midway (recovery at startup) and the winner kept in the Change log with a one-click undo.
- New: services, network and graphics card tests that need a restart are prepared by Cortex with a pre-flight guard (BitLocker and Secure Boot read; Nexo never touches the BCD); only the person, present, triggers the restart.
- New: Nexo opens as administrator on administrator accounts (UAC once at startup; if declined, the app opens normally).
- New: fairer Lab — A/B/B/A order, waits for temperature to return to baseline, circular block bootstrap verdict (a win only when the whole 95% interval is above zero) and TPE search with successive halving, weighting measurements with the same graphics driver and Windows more.
- New: NVIDIA NIM, Cloudflare Workers AI, Google AI Studio and Mistral in the Conversation queue after OpenRouter and Groq (encrypted keys; those that may train on the data go last and are flagged); local llama.cpp at the end of the queue (only this PC's address); paid OpenAI and Google keys only after the free ones and up to a monthly cap.
- New: reasoning without guessing — temperature seismograph (t-digest + CUSUM, warns on level shifts), Bayesian surprise to rank observations and a prediction hit-rate score (Brier) that tunes Conversation's tone.
- New: Immunity in the Health room — NVMe SSD health with end-of-life estimate, blue screens (culprit driver, WHEA, repeats), vulnerable/unsigned drivers and HVCI state (kernel-tainting modules on Linux), shader cache cleanup after a driver change (5-launch grace), cause of CPU and GPU clock drops, heat rising over the weeks (+4 °C) and Windows Update scheduled at play time ("Finish before playing", "Postpone 2 hours"; never turns Windows Update off).
- Improvement: Conversation shows each answer's provider; Immunity notices appear in Cortex bubbles with "See in the Health room"; the Lab records the Windows version and graphics driver of each measurement.
- Fix: the visual installer (Nexo-Instalador) no longer stops at 0% with code -1; it asks for the administrator permission (UAC) that installing to Program Files needs.
- Fix: Nexo opens again after updating. In the first release of 0.11.15, "open as administrator" closed the app before its window and asked for permission behind everything; now the window opens first and Windows asks for permission in front. Anyone who installed 0.11.15 before should install it again over it.
- Improvement: Nexo lives in Program Files and opens as administrator without UAC (Task Scheduler tasks, from the shortcut or with Windows); moving the folder asks for UAC once and brings data, settings and start with Windows; uninstalling removes the tasks; Electron fuses (`runAsNode`, `NODE_OPTIONS`, `--inspect`) turned off.
- Improvement: running the installer again over it repairs Nexo (app files, administrator tasks and the sensor service checked file by file; data and settings stay).
- Fix: the installer closes a Nexo stuck from the old installation, and a broken uninstaller no longer stops the installation with "Failed to uninstall".
- Fix: uninstalling removes PawnIO when Nexo installed it (the `PawnIOByNexo` mark was erased right after being written).
- Fix: with Nexo running as administrator in the tray, clicking the shortcut shows the window again.
- Fix: the window opens right away, without waiting for the administrator check, and Nexo no longer asks for permission every time when the Windows Server service is stopped.
- Security: CodeQL alert in a provider test's fake fetch (host checked with `URL`) and 6 SonarCloud findings in the new code (unhandled promise, fixed `nvme` path, backtracking regex, exact number comparison and default parameter); `npm audit` for the app and the launcher and Dependabot report no alerts.
- Tests: full suite — 1,200 passed, zero failures and one skipped.

### 0.11.14: Cortex live and without interruptions (fourth part)
- Notice: fourth part of the big Cortex update, released in smaller pieces.
- Notice: this version is not digitally signed yet; the signature arrives in a future update. The notice and the steps to open Nexo remain in the notes and the README.
- New: Conversation answers live, word by word (never half a word), with a "Writing…" badge; if the free model drops mid-answer (error, cut connection or 30 s without data), another model continues from the same sentence without repeating, with "Continued by another model" and both models on hover.
- New: Groq as a second free AI provider (Settings → Connections), used when OpenRouter is busy or out of quota, even mid-answer, or on its own; key encrypted on the PC and the same privacy filter; each Groq model has its own limit, moving to the next one when one runs out.
- New: "No interruptions" mode (switch at the top of Cortex or a request in Conversation): no menu dot, no "Cortex asks" card and no game recording/report notifications; kept requests never count as "yes"; turning it off shows a summary of just that period.
- New: Cortex picks the right time to speak, weighing how much a notice matters against how much it disturbs (waits with a game open and 3 min after closing one; with the PC in use, only what matters).
- New: with the AI connected, extreme mode comes on by default and tests risky tweaks on its own with the PC idle, keeping the safety checks (back to the original, 24 h restore point created with the person present, restarts always wait for the person).
- New: extreme mode tests in rounds with several tweaks and combinations; the combination that wins again in the confirmation stays active as the "Nexo — Ajustado" plan, logged in the Change log with a one-click undo.
- New: the AI finds tweaks on the internet (Super User, once a day with the PC idle; only the system and processor names leave the PC); what the Lab can test is measured before any recommendation, the rest is kept as an idea; nothing found runs directly. New "AI discoveries on the internet" section in Cortex's Analysis.
- Improvement: reasoning models show "reasoning before answering", with the reasoning hidden (including `<think>` mid-text) and kept out of the history.
- Improvement: stopping mid-answer keeps the written part ("You stopped the answer here."); if every model drops, the written part stays with "The answer stopped midway" and Regenerate.
- Improvement: Cortex requests that have waited a long time gain weight until they show up.
- Fix: Nexo's icon and name show up correctly on the Windows taskbar again (before it could have no icon or show as "Electron", even after reinstalling); the window uses the sharp `.ico` icon from 16 to 256 px and the installer refreshes the Windows icon cache.
- Security: CodeQL alert in the tests' fake Groq fetch (host checked with `URL`); `npm audit` for the app and the launcher reports no vulnerabilities.
- Behind the scenes: running from source (`npm start`) uses the `com.samuklvm.nexo.dev` ID, so it doesn't mix the icon cache with the installed app.
- Tests: full suite — 1,140 passed, zero failures and one skipped.

### 0.11.13: a more autonomous Cortex (third part)
- Notice: third part of the big Cortex update, released in smaller pieces.
- Notice: this version is not digitally signed yet; signing arrives in a future update. The warning and the steps to open Nexo remain in the notes and README.
- New: with the cloud AI connected, Cortex's recommended mode becomes "Test on my own while the PC is idle" and applies before the user chooses; without AI it stays "Only observe".
- New: free-text request in Conversation for Cortex to keep testing while the user uses the PC (and to go back to waiting for an idle PC), with the mode and a button to revert on the Cortex page. Games, battery, heat and heavy programs still stop tests; the full check and maintenance still require an idle PC.
- Visuals: Dream Field flowers that glow and fade plus light motes at three depths (respects "reduce motion"); Cortex body text in Alegreya Sans (the Conversation chat keeps the app font).
- Notes: full signing warning in the 0.11.12 notes and "Inspired by Hollow Knight: Silksong" credit in the 0.11.9 and 0.11.11 notes.
- New: Cortex can run as many tests as needed; the counter reports how many tests actually ran today. Automatic deep analysis keeps its separate schedule and all safety checks remain in place.
- New: in chat, people can ask Cortex to start an eligible test now or return to waiting until the PC is idle. The request applies to that action; foreground games, battery power, excess heat and other heavy work still block or interrupt measurements when needed.
- New: more local instruments for Cortex, including memory-latency and disk-write measurements; Linux also exposes frame, latency, timer, memory and disk tests.
- Improvement: local measurements can be cancelled without being shown as failures; the disk test creates a unique probe file and verifies cleanup after cancellation without overwriting an earlier probe.
- Improvement: the main window opens maximized within the available work area; auxiliary windows and pop-ups fit the screen and scroll their content instead of clipping.
- Improvement: the visual installer lets people choose the app’s initial language from its ten available interface languages. Some areas are translated; full localization of every screen and dynamic message is deferred to a future update and is not included in this release.
- Improvement: update checks run after startup and every five minutes; when account sync is already enabled, connecting an account refreshes its data without requiring another click.
- Fix: the uninstall command now opens the Windows uninstaller, waits for its result and leaves the installation in place if the user cancels.
- Security: build and installer dependencies updated and pinned with a lockfile; `npm audit` reports no vulnerabilities for the app or launcher. The disk probe uses exclusive file creation so existing files are not touched.
- Security: 3 CodeQL alerts closed (double unescaping on driver pages, exponential-backtracking regex in the GPU name and a substring URL check in a test) and the 5 open SonarCloud issues cleared.
- Behind the scenes: the release build creates the release before uploading files in parallel and resumes publishing when the tag already exists.
- Tests: full suite: 1,101 passed, no failures and one skipped.

### 0.11.12: more reliable Steam sign-in
- Fix: when the browser could not open at the start of Steam sign-in, a synchronous failure escaped handling and left the attempt pending for up to five minutes; the error is now handled immediately and the local server is closed.
- Tests: client Steam sign-in coverage for valid callbacks, stale state, invalid passes, timeout, browser-launch errors and API responses.

### 0.11.11: the Conversation room (end of the second part)
- Notice: this version is not digitally signed yet; the signature arrives in a future update. The notice and the steps to open Nexo stay in the notes and in the README.
- Notice: the Conversation room completes the second part of the Cortex update (it was meant to ship in 0.11.10).
- New: Conversation room ("The Chamber of Echoes") to talk to Cortex through the cloud AI, with several conversations (new, search, rename, delete), copy, 👍/👎, regenerate, stop midway, suggested questions and a step-by-step of what it is doing; the memory stays outside the model.
- New: animated "Dream Field" scene (respects "reduce motion"), moonlight palette in the Conversation and floors in every chamber.
- Change: the storybook typeface stays only in the journal, titles and Cortex's thoughts; everything else uses the app's normal font.
- Privacy: PC summary without the PC's name or personal data, "What goes with the question" button, conversations only on the PC; privacy policy updated.

### 0.11.10: the bridge to AI (second part)
- Notice: this version is not digitally signed yet; the signature arrives in a future update. The notice and the steps to open Nexo stay in the notes and in the README.
- Notice: second part of the big Cortex update, released in smaller parts.
- New: optional cloud AI in Settings → Connections, with your own OpenRouter account (through the browser or by pasting a key; key encrypted on the PC), always the best free model with its reasons, free quota in sight, rotation when a model is busy, a "Test the AI" button and optional paid models (off, with a monthly cap).
- Improvement: "Test now" stops when a game opens or the PC is unplugged (and no longer stops when the mouse moves); switching to "Ask before testing" during a risky test also stops it; cancelling the deep analysis stops the network part immediately.
- Fix: Cortex no longer gets stuck in heavy-work mode when the system doesn't report idle time; on Linux, the system disk shows with unpartitioned NVMe, LVM and encrypted disks.
- Accessibility: Cortex's and the Sanctuary's decorative effects hidden from screen readers; the vigil respects "reduce motion".
- Privacy: personal data is removed before any text goes to the AI; data map and privacy policy include OpenRouter.
- Security: build tools updated (cross-spawn 7.1.2, tar 8.1.2, minimatch 11.0.10), clearing the Dependabot and npm audit alerts; SonarCloud warnings fixed (Cortex pause function, unhandled promise in Settings → Connections, decorative canvases out of keyboard focus).

### 0.11.9: Cortex's rooms (first part)
- Notice: this version is not digitally signed yet; the signature arrives in a future update. The notice and the steps to open Nexo stay in the notes and in the README.
- Notice: first part of a big Cortex update, released in smaller parts; the next ones come soon.
- New: Cortex gets rooms (Investigations, Analysis and optimization, Sessions, Lab, Health); the Analysis and optimization, Sessions, Extreme optimization and Maintenance pages leave the sidebar, and old paths lead to the right room.
- New: each room is a chamber with its own layered parallax scene (Library, Observatory, Chamber of Records, Alchemy Chamber, Sanctuary), a "now" line written by Cortex, the vigil (lanterns on the side) and "Skills of this chamber" replacing the "Resources" grids.
- New: Cortex runs the deep analysis on its own (at most once a day, PC free, plugged in, cool and with no game; asks in Ask mode; never in Only observe), respects each part's normal heat (only stops on real heat for 15 s), turns findings into clues and shows panels and proposals from its memory; low-risk power tweaks are proven in the lab before being recommended.
- New: sessions kept forever in Cortex's memory (no limit of 10, one-time migration; a real problem can open an investigation), a lab whose learning moves into the memory, and Health with drive optimization and SFC as Cortex skills (on its own only after 20 min idle; administrator only with your "Do it now").
- New: extreme mode inside Cortex, in the Lab room (off by default; ENTENDO O RISCO; on its own with a 24 h restore point or only on "Test now"; same safeguards).
- Change: the session delete buttons are gone; "Forget learning" becomes "Start over" (history is kept); the risk cap leaves "Ask before testing" (a moderate or high cap moves to extreme mode "only when I press").
- Fix: a stuck performance test no longer stays "in progress" forever; Cortex visual fixes (stray letters, icons, body typeface, width and the "Recommended" badge).
- Improvement: privacy policy with what the rooms and memory keep, what Cortex does on its own in each mode and extreme mode; SonarCloud review in src/cortex/skills.cjs.

### 0.11.8: Cortex after its first field test
- Notice: this version is not digitally signed yet; the signature arrives in a future update. The notice and the steps to open Nexo stay in the notes and in the README.
- Improvement: Cortex no longer investigates the game's own load (a full processor or memory while playing) or curiosities like "the graphics card rises when the processor rises"; it only asks when the symptom is a problem. Investigations already opened for that are archived as "not a problem", with nothing deleted.
- Improvement: with the PC idle, Cortex runs the tests that help while it waits for a problem to repeat, and takes every baseline measurement that was missing (it used to stop at two).
- Improvement: a test is postponed instead of dropped when the PC is hot, on battery or another program is weighing on it (growing wait, at most 3 times a day), without filling the journal with "Postponed".
- Fix: correct signal names ("Highest PC temperature", previously shown as the graphics card, and "Disk space used"); Cortex remembers games after the app is closed; the notice that a tweak was not undone always shows; the backup on launch waits for the PC to be free; pauses say "Paused: …".
- Improvement: SonarCloud review (fixed, explicit order in the key of Cortex signal pairs).

### 0.11.7: Cortex, Nexo's new brain
- Notice: this version is not digitally signed yet; the signature arrives in a future update. The notice and the steps to open Nexo stay in the notes and in the README.
- New: Cortex, Nexo's new brain, with its own page in the sidebar: an eternal memory kept on this PC only (measured minutes, events, machine snapshots, hypotheses, tests and conclusions), investigation through competing hypotheses (always including "a cause I can't measure yet"), the test picked by what best tells the hypotheses apart, and honest conclusions (suspected, correlated, supported or "not found", with what was left to measure).
- New: investigation journal, with hypotheses, tests, evidence and a timeline of what Cortex thought.
- New: light and deep rhythm (light while the person uses the PC or plays; in depth only when the PC has been idle for ~10 min with no game; never alongside the Lab, benchmark, deep analysis, optimization, session recording or the FPS test).
- New: three modes chosen on first launch, including for people who updated (Only observe, the default; Ask before testing; Test on its own while the PC is idle, low risk only, at most 3 a day and restored to the original); "ENTENDO O RISCO" to allow moderate or high risk; tests in the Change journal; Cortex memory export (the memory has no erase button).
- New: the Library of Memory, the Cortex page's look inspired by Hollow Knight: Silksong (a layered parallax scene, a pulsing globe, ambient effects and creatures that gain color when a cause is proven), still in Lite mode, with reduce animations and when the window is hidden.
- Improvement: sidebar in each page's tone (Cortex, Settings and Extreme optimization), with a smooth transition.
- Improvement: new "Cortex (eternal memory)" section in the privacy policy.
- Improvement: SonarCloud review of the Cortex code (fixed, explicit key order in the memory, Number.NaN, punctuation without backtracking regex, decorative canvases without an accessibility role and art scripts marked as development-only).

### 0.11.6: windowless drivers and the Sanctuary
- Notice: this version is not digitally signed yet; the signature arrives in a future update. The notice and the steps to open Nexo stay in the notes and in the README.
- New: "Download and install" on the Drivers page: downloads from the official site, checks the signature and installs without a window; explains the first time that this accepts the maker's license; declines telemetry where possible (NVIDIA driver only, without the NVIDIA App); an installer with no known silent mode opens its window, and one that hangs is stopped at the time limit with "Install with window"; an "Install without windows" switch turns it off.
- New: one-click AMD through the official auto-detect installer on AMD's page (opened in the background); the AMD chipset opens the page to pick the motherboard and installs what you download.
- New: a graphics card on the "Basic Display Adapter" is recognized by its part ID ("AMD/NVIDIA/Intel graphics without a driver"), even with another graphics chip working.
- New: Update all (one at a time, motherboard first and graphics last, restore point first, can be stopped, checks at the end what really changed) and driver backup and restore (dated folder in Documents, or the user folder when Documents lives in OneDrive; restoring never downgrades and checks the signature).
- New: more sources (Intel's assistant, Logitech G HUB and SteelSeries GG directly, Razer and Corsair through their sites, Visual C++ 2005 to 2013) and the Microsoft Catalog as a last resort for a part with no driver and no maker (never through Windows Update, signed only).
- New: "Good for your games" on the NVIDIA card, version history with a celebration, search, group chips, an "only what needs attention" filter, guided order, a sidebar dot and the driver constellation at the top.
- New: Settings became the Sanctuary (an ink-drawn hall with lanterns, bells, runes, ruins and embers; original art inspired by the atmosphere of Hollow Knight: Silksong), with refreshed sign-ins (Google, Steam, Xbox, Discord), a section bar and settings search (also through Ctrl+K), charms (Spectacle, Game mode, Low candle), undo and restore default, automatic lite mode on battery and during game sessions, a privacy map, a settings backup file and the "Sanctuary" wallpaper.
- Improvement: SonarCloud review (Lenovo catalog regex without backtracking, silent-mode default, the decorative Settings canvas and the Microsoft Catalog sample in the tests).

### 0.11.5: drivers from your PC maker
- Notice: this version is not digitally signed yet; the signature arrives in a future update. The notice and the steps to open Nexo stay in the notes and in the README.
- New: official drivers from the PC maker on the Drivers page (Windows): Nexo identifies the exact model (Dell by system ID, HP by board ID, Lenovo by machine type, ASUS by model) and reads the official list from Dell, HP, Lenovo and ASUS/ROG; every package that fits a part becomes an "Official package" card with Download, picked by the most specific hardware ID; parts with no driver or with Windows' basic driver become updates; graphics always stay with NVIDIA/AMD/Intel; a newer BIOS is only a notice with the support page; MSI, GIGABYTE, ASRock and Acer open the support page; the list loads in the background and the top shows the PC, when the list was checked and when the source is down or the model has no list.
- Improvement: no guessing from the driver's age: with no version published by the maker, the card says "Check the website"; the headline only counts what the app knows, each part once.
- Improvement: safer installs: restore point only after the package is checked; Dell and HP lists only opened with the maker's signature; HTTPS and exact official servers only (also after redirects); .zip and .cab opened in an admin-only folder, with the installer signed by the PC or part maker, and with no installer only when the whole catalog (.cat) is signed; the installed file is checked against the downloaded one (SHA-256); when Windows already uses the same or a newer driver, the app says nothing changed.
- Improvement: the maker source list lives on GitHub (docs/drivers/fontes.json), with a copy in the app, so a source can be switched off without a new release; new "fonte-de-driver" watcher tells the creator when a maker's list fails (at most once per source per day).

### 0.11.4: flowers, open source and one-click drivers
- Notice: this version is not digitally signed yet; the signature has been requested and arrives in a future update. The notice and the steps to open Nexo stay in the notes and in the README.
- New: Nexo is open source, under the GPL-3.0 (LICENSE and NOTICE.md); name and icon reserved for the official version; pull requests accepted under the contribution terms.
- New: animated app background, a field of glowing blue flowers under Nexo's sky (grass, petals in the wind and fireflies), played by the graphics card; it pauses out of focus and stays still in Lite mode, with reduced motion or with your own wallpaper. The installers got the same art, original to the project.
- New: one-click drivers on the Drivers page (Windows): the Download button gets the right official file for the part and the PC (NVIDIA for desktop or laptop, Visual C++, DirectX 9 and .NET), with a progress bar, cancel, a queue of up to 4 downloads at a time and resume if the internet drops; it checks the maker's signature (and the checksum for .NET) before handing it over; Install opens the official installer, one at a time, with an optional restore point set by a switch at the top of the page; Reinstall for an up-to-date NVIDIA card. Never through Windows Update.
- New: anonymous usage count, on by default (Settings > Privacy and data and both installers): once a day the app reports that this PC opened, with a scrambled PC code (the system identifier never leaves the PC; reinstalling counts as the same PC); turning it off sends a single "+1 turned off" with no code; the installer reports install, update and uninstall without holding up the installation; new "Usage count" section in the privacy policy.
- Improvement: optional error reports, on by default (Settings > Privacy and data); when turned back on, only what happens afterwards is sent.
- Improvement: the privacy policy states that the creator uses an AI assistant (Claude, by Anthropic) to analyze telemetry and error reports, never emails or account data.
- Improvement: error watchers: error reports (same switch, on by default) now also carry warnings about things working in a strange way (impossible reading, sensors that disappear, a failing data source, slow launch, slow sky, memory above 1.5 GB and a usage count refused by the server), once per launch each, with only numbers and fixed names; only warnings from after 0.11.4 opens; new "Error watchers" section in the privacy policy.
- Fix: the system map errored when the screen had no size yet; the "Background during games" card broke on sessions with a program weighing on the PC in the background; on Linux, "View processes" opens the desktop's system monitor (GNOME, KDE, Xfce, MATE, LXDE or Qt) and, with none, shows a notice instead of an error, also from the command palette.
- Improvement: SonarCloud review (regular expressions without backtracking on the Drivers page and in the analysis, handled promises, benchmark seeds as integers, a development script that only writes to the current folder).
- Server: Claude connector for the creator panel (MCP with sign-in through the panel), with "Claude connections" and "What Claude did" cards in the Team and access tab; Users and Versions tabs in the panel, with the downloads and users funnel and health by version; Watchers card in the panel and nexo_vigias and avisosAbertos in the connector; "PCs with errors" counts only errors.

### 0.11.3: analysis and optimization
- New: Analysis and optimization on one screen. Every finding that needs action has a button (automatic tweak, guided BIOS steps with a restart straight into it, official driver, network fixes, Task Manager or step by step).
- New: a complete check of at least 10 minutes: memory stability test, graphics card under load, a real disk write, drivers by role, 30 days of events with each blue screen's code and the kind of each shutdown, one minute of network, longer observation, processor load and the errors logged during the tests themselves.
- New: probable cause of blue screens, shutdowns and freezes, crossing every clue (memory, graphics card, driver, disk, processor, power supply or heat), with "Why I think so" and the right button.
- New: Optimize this PC. A plan for this PC (chosen game, Roblox included; network; power; what starts with Windows; system tweaks), a single Windows permission with a restore point, measurement before and after, automatic undo of whatever got worse and, after the restart, a check of what only applies after restarting. Everything in the Journal with "Revert".
- New: Drivers page in place of Optimize: each driver with the manufacturer's official icon, what it is for, installed and latest version (NVIDIA and .NET checked at the official sources), status and a button to the official site; also Visual C++, DirectX 9, .NET, Vulkan, PhysX, devices without a driver and every other device. Never through Windows Update.
- New: the Analysis becomes space: an animated sky (Full HD or 4K, depending on the screen and the graphics card), nebula, aurora, Milky Way, real constellations and four-point stars; the constellation reacts to the optimization.
- Improvement: Safe cleanup, Power plan and Startup moved to Maintenance.
- Fix: the Intel driver assistant button did not open the page.

### 0.11.2: deep analysis
- New: deep analysis in Analysis (at least 60 s, longer when it needs to): parts understood by name (the chipset and what it allows, the processor generation and the socket's upgrade path, each memory stick's rated speed from its part number, the PCIe link of the graphics card and the SSD, the monitor's port and refresh rate), 30 days of events, what runs behind the game (the game, launchers and Nexo itself are left out), a load test with the graphics card awake, a plan for the PC (BIOS, lab, keep an eye on) and a comparison with the previous analysis. On Linux too.
- New: the PC constellation during the analysis (each part lights up and gets its name) and a report with the PC's star chart, score, tally, thermometers up to each part's limit and the PCIe lanes.
- Improvement: recognition of parts from Core 2 to Core Ultra, Ryzen, Xeon on X79/X99 boards, Steam Deck and Snapdragon; gaming, workstation and integrated graphics; chipsets with a maker prefix; memory part numbers from dozens of brands; SSD/HDD by model; network adapters.
- Improvement: the creator panel button appears and disappears when the account joins or leaves the team, without turning sync off and on; the app's what's new window only lists what changes for users.
- Fix: the power plan experiment measured the whole current plan first and the new one after (the hotter processor made the new plan look worse); it now measures in interleaved pairs. The lab called a tweak with a positive composite gain "worse" when a low-weight test dropped; the verdict now follows the composite gain and the cost is noted.
- Fix: the lab results table showed "undefined" in four columns.

### 0.11.1: a complete review
- New: error reports always on (only errors from after the update, without user name, folders or typed text); the Google account email goes along and unchecking it in Settings also removes it from reports already sent. Telemetry and sync are still optional.
- New: sessions say what limited the PC (processor, a single core, graphics card by power, heat, video memory or low clock, memory, frame cap); telemetry with the current day's partial summary and what limited the PC; error log with slow actions, freezes, interruptions and the trail before each error.
- New: creator panel with new users (updates do not count), what limits PCs and a new look.
- Improvement: sensors do not freeze out of focus; graphics load from the 3D engine and low-clock reasons from nvidia-smi; FPS for the whole session and "1% low" as the average of the worst 1%; games with anti-cheat recognized; lighter probe; clock ruler from loaded minutes; learning saved before the history.
- Improvement: security and quality review with SonarCloud, CodeAnt and three audits (system programs by full path, no code from text, closed security policy, sign-in with expiry, no-backtracking regex, accessibility).
- Fix: extreme mode aborted at the start because of its own warm-up; an old Windows error blamed the next tweak; a 1 s RAM spike marked the session; the error log lost counts and could grow past its limit; app diagnostics were not saved; the server accepted future days and gave an internal error on malformed sign-in; the Linux notice said Nexo does not send telemetry.

### 0.11.0: more room and lighter
- New: sign in with Steam (official login; account games and achievements through the server, no personal key).
- New: network diagnosis in Maintenance (DNS, IPv6, proxy, cable, real site) with fixes that can be undone from the Journal.
- New: each screen's features in groups (Pinned, Readings, Tools, Actions), bigger cards and "see more".
- New: sync carries the accent color and sky options; telemetry with the full day's summary, sent after the day ends.
- Improvement: decorative animations on a single clock of up to 30 frames and cards without their own blur: Complete mode is much lighter on the graphics card; the Home map stops when the app is out of focus.
- Fix: Hardware memory shown in "B" and "SmallData" sensors; inverted free-memory bar; cleanups counted as active changes; repeated program in cards; "-0.0".

### 0.10.0: living night
- New: living sky (twinkling stars, shooting stars, meteor showers) and fireflies, with options in Settings > Appearance.
- New: seven accent colors and a sky tone that follows the time of day.
- New: more than 30 features on each of the 12 screens (389 on Windows, 375 on Linux), with search, filters and favorites.
- New: what's-new window after each update.
- Improvement: refreshed interface (glass, neon, titles, buttons) and a test that checks the installer files.

### 0.9.0: Nexo server (sync, errors and telemetry)
- New: sync between PCs with Google sign-in; one encrypted copy per PC and you choose what to bring from another PC.
- New: grouped error reports (no user name or folders; optional email) and anonymous daily telemetry, all off by default.
- New: local error log in Settings and a single question on first launch.
- Fix: Google sign-in in published builds.

### 0.8.1: fixes from testing on a real PC
- Fix: NVMe SSD warning and critical limits showed up as temperatures; "0 °C" minimum and maximum now show "—".
- Fix: the lab check counts only what applies to this PC (no P/E cores when there are none) and the settings space shows the PC's numbers.
- Fix: the Atlas has the lab's new groups, the X-ray and the reboot test.
- Fix: Maintenance shows the disk's temperature and type; Home no longer uses an old temperature after the app restarts; update notes no longer cut words.

### 0.8.0: extreme optimization at its peak
- New: lab with 71 hidden settings and 393 options (processor, cores, idle states, hybrid cores, thermals, SATA, NVMe, PCIe, Wi-Fi), nine tests (including frame pacing, timer, memory and network), ABBA order, session goal, two-stage screening, novel combinations, radical exploration and high risk.
- New: PC X-ray with 109 settings and 309 options (registry, 30 services, the active power plan, network, browsers), the evidence for each, apply and revert through the Journal; anything that reduces security stays refused.
- New: reboot test: measures the PC restarting without and with the settings (A, B, B, A) and only keeps what won on both sides.
- Improvement: 180 automated tests, including brute-force tests against the safety locks.
- New: real-time readings (dashboard every 1 s, sensors every 2 s) without stutter, with a "Reading speed" option.

### 0.7.1: full review
- Fix: update notes at every step (downloading, downloaded, error); the "Check again" button shows the right state.
- Fix: 0 °C temperature ignored in every source and in old history.
- Fix: duplicated sessions and stuck recordings; clear maintenance messages (declined UAC, SFC with warnings).
- Fix: the sensor service waits for its process to close when updating or removing; the library asks before removing a game and the covers notice no longer stays forever; CSV with decimal comma.
- Fix: power plan accents, a column overflowing in Optimize, overlapping dialogs, a game watcher that recovers on its own.
- Improvement: 60% smaller history, charts without excessive redraws, FPS on by default when ready, sensor service in the Journal, user-facing wording.

### 0.7.0: processor temperature, everything on the latest version
- New: sensor service with the PawnIO driver (Windows) to read processor and motherboard temperature; installed with permission (UAC) and removed on uninstall.
- New: built-in Inter font.
- Improvement: refined animations (single curve, one entrance per page, background with inertia).
- Improvement: Electron 45.2.3, electron-updater 6.8.11, .NET 10, Node 24 and updated GitHub actions.
- Fix: update notes shown as raw HTML, flags turning into letters, a false 0 °C temperature and the Dependabot alert (minimatch 11).

### 0.6.2: sensors and FPS back, a tidier library
- Fix: the sensor collector is back in the Windows installer (it was missing since 0.4.0).
- Fix: PresentMon 2.6.0 bundled, with verified integrity; FPS works without downloading anything.
- Fix: power plans that came back empty on some PCs; a side menu that stayed open over the page title.
- Fix: extra content (DLC) left out of the library; Steam programs moved to the “Apps” filter.
- Fix: the Atlas reads “Record what happened” from the right place; no repeated drive letter; repeated activities grouped; total achievements shown without a connected account.
- Change: proprietary software (all rights reserved), still free.

### 0.6.1: official Discord app and Google sign-in
- New: Discord status with the official “Nexo Device Care” app (icon, playtime and a “Get Nexo” button), no setup needed.
- New: Google sign-in turned on.

### 0.6.0: Linux, full game page and connected accounts
- New: Linux support (AppImage and .deb) with sensors, sessions, FPS through MangoHud, Steam/Heroic library, power profiles and the lab.
- New: a page for every game with overview, achievements (with global rarity), official news and updates, and performance.
- New: official covers (Steam and Microsoft Store) and connected accounts (Steam on this PC, Steam Web API and Discord).
- Improvement: automatic lite mode, paused animations when unfocused, less frequent background readings and Nexo's own cost in Settings.
- Fix: lab consent checkbox, release workflow, FPS chart, wrapping dates, Steam paths and full HTML cleanup of Steam text.
- Change: removed the Nintendo card.

### 0.5.0: Extreme optimization (beta), game library and Atlas
- New: Extreme optimization (beta), an autonomous lab with a copy of the power plan, a restore point, A/B measurement against noise, guards, automatic recovery and assisted and autonomous modes.
- New: game library (Steam, Epic, GOG, Xbox, EA, Ubisoft, Battle.net, Riot, Rockstar and manual entries).
- New: automatic session when a game opens, tray and start with Windows (optional).
- New: automatic FPS access (Performance Log Users) with a revert option in the Journal.
- New: Options Atlas (41 items, with myths and refusals) and an optional Google account.
- Improvement: sessions measure at 1 Hz with a full-screen game; centralized elevation; more complete uninstall.
- Dependencies: Electron 42.11.16 and electron-builder 26.18.0.

### 0.4.0: Observation sessions
- Sessions with a report of what limited the PC (graphics card, a processor core, memory, heat or a background program), a program probe and FPS through PresentMon.

### 0.3.0: Catalog, Journal and profiles
- Catalog of operations with risks and sources, a Journal with revert, A/B measurement of the power plan and usage profiles (Gaming, Work, General).

### 0.2.0: New interface and local engine
- Redesigned interface, installer wallpaper, local analysis engine (routine, slowdowns, culprits, disk forecast), visual installer and complete uninstall.
