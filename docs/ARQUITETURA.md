# Arquitetura do Nexo Device Care

Como o app está dividido hoje (0.11.18) e as regras que cada parte segue. Para rodar, gerar instaladores e publicar, veja [DESENVOLVIMENTO.md](DESENVOLVIMENTO.md); para o servidor, [SERVIDOR.md](SERVIDOR.md).

## Visão geral

```
 tela (sandbox)                    processo principal                         fora do app
┌──────────────────┐  IPC   ┌──────────────────────────────┐
│ index.html       │ ─────► │ main.cjs → electron/ipc/*    │ ──► PowerShell, powercfg, reg (listas fechadas)
│ app.js, src/     │ ◄───── │   nx: o estado comum         │ ──► electron/elevate.cjs (único UAC)
│ sem Node, sem    │        │ src/cortex/ (o Cortex)       │ ──► sensor-host (.NET), PresentMon, nvidia-smi
│ acesso direto    │        │ electron/sync, ia, detect…   │ ──► servidor do Nexo, Drive, OneDrive, rede de casa
└────────┬─────────┘        └──────────┬───────────────────┘ ──► provedores de IA que a pessoa ligou
         │ MessagePort (flag)          │ utilityProcess (flag app.utilityWorker)
         └──────────────► electron/workers/utility.cjs ──► pool de workers
```

A informação corre numa direção só. O barramento interno (`electron/runtime/event-bus.cjs`) tem camadas, na ordem **sensores → caixa-preta → imunidade → cortex → sync → ui → runtime**: só a camada dona publica num tópico e só as seguintes o assinam. Quando a tela quer algo, ela pede por IPC, e o pedido passa pelas travas.

## Processo principal

`main.cjs` só junta as partes e cuida do ciclo de vida (instância única, pedido de administrador, abrir e fechar). Cada domínio é um arquivo em `electron/ipc/` que se instala num objeto comum, o `nx`, numa ordem fixa (a do `main.cjs`): uma parte pode usar o que as anteriores já puseram lá.

| Parte (`electron/ipc/`) | O que faz |
|---|---|
| `registro` | Registro de erros, contadores anônimos, trilha de migalhas e o abridor de links (`nx.abrirExterno`) |
| `estado` | Barramento de eventos e `state.db` (os modos do Cortex voltam depois de reiniciar) |
| `vida` | Vida do app: o escudo de energia, o vigia dos processos e os retratos de queda nativa |
| `sistema` | PowerShell e programas com tempo-limite, unidades, pedidos HTTP |
| `sensores` | Temperaturas, sensor-host, avisos de troca de janela (`nx.winEvents`), anel de sensores (`nx.anel`) e retrato do sistema |
| `atualizacao` | Atualizador e o `registerIpcHandler`, por onde passa todo canal IPC |
| `idioma` | Textos do idioma escolhido, para a tela e para a bandeja |
| `janela` | Janela, política de segurança e área de transferência (só escrita) |
| `copias` | A cópia rápida de antes de cada mudança (`nx.copias.guardar`) e a pasta que a tela abre |
| `manutencao`, `bench`, `monitor` | Limpeza e energia; testes de desempenho; sonda ao vivo e FPS |
| `drivers`, `detect`, `lojas` | Drivers com assinatura conferida; jogos e launchers; Steam, Xbox e Discord |
| `preferencias` | Ajustes do app (`nexo-settings.json`), privacidade, bandeja e início com o sistema |
| `reinicio-seguro` | Antes de reiniciar: o que espera um reinício, o que se perderia e a contagem que não força programa a fechar (`nx.reinicioSeguro`) |
| `ajuste-adiado` | O ajuste que só vale depois de reiniciar: anota quem aplicou, confere se o PC caiu com ele valendo e devolve o valor de antes (`nx.adiados`) |
| `interrupcoes` | Como a placa de vídeo, a rede e o som chamam o processador: o que dá para oferecer neste PC, e dizer ao serviço de ajustes que o PC abriu bem com a mudança (`nx.interrupcoes`) |
| `guardiao` | O guardião contra o Windows Update: confere o que a pessoa adotou depois de cada atualização e põe de volta o que ela desfez (`nx.guardiao`) |
| `inicio-rapido` | O início do Windows: quem abre com o PC, quem está parado há 14 dias, quanto cada um atrasou e o teste da espera do Windows (`nx.inicioRapido`) |
| `perfis-jogo` | O plano de energia de cada jogo: liga quando o jogo abre, devolve o de antes quando ele fecha, e decide se o observador de jogos fica ligado (`nx.perfisJogo`, `nx.vigiarJogos`) |
| `memoria` | Quem só acumula memória neste PC e a limpeza da memória de espera (`nx.memoriaDoPc`); antes do `jogo-aberto`, que usa a limpeza |
| `jogo-aberto` | O PC arrumado enquanto um jogo está aberto: núcleos do jogo, programas de fundo no modo de eficiência e modo de energia (`nx.jogoAberto`); o coletor faz e desfaz (`sensor-host/JogoAberto.cs`) |
| `ventoinhas` | A placa de vídeo mais fria com o jogo aberto (`nx.ventoinhas`): repete o pedido ao serviço a cada 10 s; quem controla e devolve é ele |
| `silencio` | As horas de silêncio (`nx.silencio`): nelas o PC fica no modo de energia mais econômico, e o Nexo não acelera ventoinhas nem começa teste sozinho; um jogo ou um teste da pessoa devolve o modo de antes |
| `vigia` | O vigia de travadas: com um jogo na frente, marca o que segurou o PC naquele instante, e a Caixa-Preta junta as marcas da hora da travada (`nx.travadas`, `src/cortex/marcas.cjs`) |
| `pecas-linux` | As duas peças do Linux que só a pessoa liga, com a senha do sistema: o olhar profundo (qual driver atrasou o jogo) e o agendador de jogo (`nx.pecasLinux`) |
| `criadores` | O espaço de quem cria e programa (`nx.criadorAbriu`), com as regras em `electron/criacao/`: os caches de edição, a limpeza deles e o aviso de disco cheio |
| `portao` | Antes de instalar um driver: lista pública de drivers perigosos (`nx.perigosos`) e a chave do BitLocker (`nx.portao`) |
| `banda` | Download grande na hora certa (`nx.guarda`): espera com internet medida ou jogo aberto, e continua sozinho |
| `dns` | O DNS deste PC (`nx.dns`): a troca pedida no diagnóstico e a reserva, que entra quando o DNS da rede para e sai quando ele volta. Só pelo serviço, nunca em rede de empresa |
| `rede-carga` | O teste da internet cheia (`nx.redeCarga`), só a pedido: abre `workers/rede-carga.cjs`, guarda a última medida e a entrega ao diagnóstico de rede |
| `rede-linux` | A placa de rede no Linux (`electron/linux/ajustes-rede.cjs`): a fila de envio organizada, o envio que não enche a fila (BBR, onde a fila não pode ser organizada) e a placa que avisa sem esperar. Pede a senha, mede e só deixa o que melhorou |
| `lab`, `analise`, `reinicio`, `otimizador` | Laboratório, análise profunda, teste com reinício, plano do otimizador |
| `mente` | A Caixa de Vidro: a linha do tempo ao vivo do Cortex (`nx.menteViva`) e a porta que a tela abre |
| `cortex`, `imunidade` | A costura do Cortex e o vigia de ameaças |
| `consertos` | Os consertos com um clique (`nx.integridade`), o som do PC, a taxa da tela e o aparelho USB travado, só a pedido, com as regras em `electron/heal/` |
| `pulso` | A leitura de cada segundo (`nx.pulso`): os anéis em memória e a surpresa que vira assunto para o Cortex |
| `mcp` | Monta os servidores MCP internos, as pastas liberadas, os hooks e as habilidades (`nx.mcp`), antes de a Conversa nascer |
| `ia`, `jarvis` | Conexões de IA e a Conversa, com as ferramentas que o Cortex pode usar |
| `embeddings` | Busca por sentido: o modelo baixado, a thread dele e os vetores da memória |
| `utility` | Liga o utilityProcess e as flags locais |
| `sync`, `sync-v2` | Conta, nuvem e telemetria; Sync 2.0 |
| `desinstalar` | Remove o Nexo e tudo o que ele criou |

### Pastas de `electron/`

| Pasta | Conteúdo |
|---|---|
| `db/` | Afinação única do SQLite, esquema canônico e o guardião (cópia, conferência, recuperação) |
| `lifecycle/` | Decisões do escudo de energia (`power-shield.cjs`) e do vigia (`watchdog.cjs`); retratos de queda nativa, que nunca saem do PC |
| `system/` | O reinício do PC: marcadores de reinício pendente (`pending-reboot.cjs`), os seis portões (`safe-reboot-guard.cjs`), o pedido sem `/f` (`reiniciar.cjs`), o ajuste que espera o reinício e volta depois de uma queda (`deferred-reboot.cjs`) e as horas ativas pelo uso (`active-hours.cjs`) |
| `net/` | A internet sob carga, como o IETF mede (RPM): quem enche e sonda (`carga.cjs`) e as contas e frases (`rpm.cjs`). O DNS: quando não se mexe nele e a reserva (`auto-dns.cjs`), e quanto o criptografado demora (`doh.cjs`). Pacotes que somem no caminho (`mtu-qos.cjs`). Quando um download grande espera (`bandwidth-guard.cjs`) |
| `memoria/` | A leitura da memória no Windows e no Linux (`leitura.cjs`) e quem só acumula sem devolver (`vazamentos.cjs`) |
| `criacao/` | Os caches de quem edita e programa: o que nenhuma limpeza apaga (`nunca-apagar.cjs`), os de edição parados (`caches-de-edicao.cjs`), os que podem mudar de disco (`caches-pesados.cjs`), Dev Drive (`dev-drive.cjs`), compilar no Linux (`compilacao-linux.cjs`) e o aviso de disco cheio (`sentinela.cjs`) |
| `perf/` | O início do Windows: o que está parado e quanto cada programa atrasou (`boot-optimizer.cjs`) e o teste da espera entre um login e outro (`inicio-ab.cjs`). Com um jogo aberto: em quais núcleos ele roda (`topology-scheduler.cjs`), quando o modo de energia sobe (`power-overlay.cjs`) e a ordem de tudo (`jogo-aberto.cjs`); `ventoinhas.cjs` repete o pedido da placa mais fria. `silencio.cjs` troca e devolve o modo de energia nas horas de silêncio |
| `linux/` | Só do Linux: os pedidos de "não desligue" do systemd (`inhibit.cjs`) e quem usa o som, pelo PipeWire (`som.cjs`); a janela da frente no Wayland (`wayland-toplevel.cjs`, `dono-da-janela.cjs`); a placa AMD pelo `/sys` e o resumo do PC (`gpu-sysfs.cjs`, `anel.cjs`); e o vigia de travadas: pressão, quem está parado e som falhando (`psi.cjs`, `espera.cjs`, `pipewire.cjs`, `nucleos.cjs`, `vigia.cjs`); e as peças opcionais com administrador (`com-senha.cjs`, `profundo.cjs`, `agendador.cjs`) |
| `windows/` | Só do Windows: as marcas de travada que vêm dos eventos do sistema, sem passar pelo disco (`etw-ram.cjs`); quem ouve os eventos é o serviço (`privilege-host/VigiaDeTravadas.cs`) e quem pergunta por quem um programa parado espera é o coletor (`sensor-host/WctProbe.cs`). O pulso do PC (`pulso-100hz.cjs`), cem batidas por segundo, diz se a pausa foi do PC inteiro ou só do jogo |
| `broker/` | O cliente do serviço `privilege-host/`: a conversa assinada pelo pipe, a tradução das tarefas do `elevate` em verbos, o lote do otimizador dividido entre eles e a volta ao UAC quando o serviço não pode atender |
| `snapshots/` | Camada A das cópias de segurança: um `.reg` só com os valores que vão mudar, o plano de energia e um LEIA-ME, em até 400 ms e sem administrador. A camada B é o ponto de restauração do Windows, em `elevate/` |
| `runtime/` | Motor RAGE: barramento, flags, utilityProcess, pool de workers, gravação em pedaços, métricas do próprio app |
| `workers/` | Entradas dos workers e do utilityProcess (medições do laboratório, testes de disco e memória) |
| `ia/`, `ia-tools/` | Provedores, roteador com troca automática, chaves, teto de gasto das chaves pagas (`teto-gasto.cjs`: pré-voo com +30%, reserva, aviso em 80%, bloqueio em 100%); ferramentas que a IA pode chamar, com esquema e permissão |
| `mcp/` | O barramento MCP interno por onde a Conversa pede ações: 12 meta-ferramentas pelo SDK oficial, em memória (`app-registry.cjs`), as ações de cada uma (`acoes.cjs`), as leituras feitas pelos canais da tela (`leituras.cjs`), a memória inteira do Cortex (`leituras-memoria.cjs`), a classe de todo canal (`catalogo-canais.cjs`) e a política por conversa (`policy-engine.cjs`). O resto do PC fica atrás do anfitrião (`mcp-host.cjs`), que fala com os servidores de `servidores/` |
| `skills/` | As habilidades da Conversa: uma pasta por receita de investigação, com um `SKILL.md` |
| `cortex-remoto/` | O Cortex no utilityProcess: a ponte de mensagens, o lado de lá e o hospedeiro que o abre e o traz de volta |
| `sync/` | Sync 2.0: cifra ponta a ponta, CRDT com relógio híbrido, delta, fila offline, transportes |
| `telemetria/` | O envio único ao servidor: a fila `telemetry_outbox` (`outbox.cjs`), quem manda e espera o jogo sair (`ingest-client.cjs`), a contagem de uso (`contagem.cjs`), as medidas do dia em t-digest (`medidas.cjs`, `tdigest.cjs`), o corte do resumo (`caber.cjs`) e o escritor de CBOR |
| `drivers/` | A página de Drivers lendo o PC: os aparelhos e os drivers deles pelo coletor (`pnp.cjs`) e, sem ele, pelo PowerShell (`scripts.cjs`); o que o Windows Update (`windows-update.cjs`) e as listas oficiais da NVIDIA, da Intel e da AMD (`fabricantes.cjs`) têm para ele; no Linux, as peças, o DKMS, o fwupd e os pacotes (`linux-engine.cjs`) |
| `detect/` | Jogos, launchers, anti-cheat, GPU híbrida, telas |
| `elevate/`, `system-scan/`, `optimizer-system/` | Corpo das tarefas com administrador, catálogo do Raio-X, leitura e aplicação do otimizador |
| `deep-scan/`, `deep-run/`, `driver-download/`, `imunidade/`, `forge/` | Etapas de cada recurso, separadas do arquivo que as junta |
| `imunidade/base.cjs`, `imunidade/linux.cjs`, `imunidade/bateria.cjs`, `imunidade/ssd-linux.cjs`, `imunidade/erros-de-memoria.cjs`, `imunidade/disco-urgente.cjs` | As peças que gastam ou falham: bateria, vida do SSD, erros de memória e o disco prestes a parar, conferido a cada meia hora. As regras ficam em `src/cortex/imunidade-pecas.js` |
| `heal/` | Os consertos com um clique. `os-integrity.cjs` confere, baixa e troca os arquivos do próprio Windows, com uma permissão só; `audio-heal.cjs` reinicia o som e devolve a caixa e o microfone escolhidos; `bt-stereo-guard.cjs` diz quando o microfone do fone Bluetooth derruba o som estéreo; `display-guard.cjs` acha a tela presa em 60 Hz e troca a taxa, que volta sozinha sem resposta em 15 s; `usb-reset.cjs` reinicia só o aparelho USB que o Windows parou; `gpu-shader-heal.cjs` termina, quando o Nexo abre de novo, a limpeza do cache de shader que tinha arquivo em uso |
| `imunidade/windows-update.cjs` | A história do Windows Update: o que falhou, o código do CBS.log e as horas em que ele trabalha. As regras ficam em `src/cortex/imunidade-windows.js`; a tela azul, em `imunidade-parada.js`; o calor ao longo dos meses, em `imunidade-calor.js` |
| `conexao-placa.cjs`, `imunidade/cache-linux.cjs`, `imunidade/forja.cjs` | O que piorou no PC: a conexão da placa de vídeo, os caches de shader do Linux e o selo "Forja fria" |
| `memoria/leitura.cjs`, `memoria/vazamentos.cjs` | Uma leitura leve a cada dez minutos: programa que só acumula memória, itens abertos ou objetos de desenho, sem devolver, vira achado da Análise profunda |
| `perf/memoria-de-espera.cjs` | Quando esvaziar a memória de espera do Windows (ajuste desligado de fábrica): quase nada livre, muita coisa guardada e o jogo fora da frente. Quem esvazia é o serviço, que confere a conta de novo |
| `detect/blocos.cjs`, `windows/ftpm.cjs` | Peças do processador que pesam no jogo: os dois blocos dos Ryzen de 12 e 16 núcleos e o engasgo antigo do módulo de segurança (fTPM) |

## Cortex

A lógica mora em `src/cortex/`; `electron/ipc/cortex.cjs` só a liga ao sistema. `src/cortex/sequential-ab.js` é a conta do teste A/B sequencial (CUPED + mSPRT): pode ser lida a cada amostra sem passar de 5% de falso positivo.

- `index.cjs` cria o Cortex e instala os ciclos de `ciclos/` (observar, investigar, laboratório, propor, sonhar, saúde…).
- `engine.js` e `engine/` decidem o próximo passo de cada investigação. São puros: sem disco, rede ou relógio próprio.
- `memory.cjs` e `memory/` são a memória eterna (`memoria.db`). Minutos, eventos, retratos da máquina e registros só aceitam INSERT; gatilhos do banco recusam UPDATE e DELETE.
- `memory-healer.cjs` cuida de uma memória corrompida em três estágios, do que perde menos para o que perde mais, e nunca apaga o arquivo estragado.
- `portao.js`, `planner.js` e `evidencia.cjs` são as travas: o que pode ser testado, em que ordem e quanto cada resultado pesa.

**O pensamento 24 horas.** Com uma IA grátis conectada, o Cortex se faz uma pergunta por vez (`ciclos/pensamento.cjs`):

- `pensamento24h.cjs` diz quando: a cada 10 min com o PC parado, a cada 20 min em uso, nunca durante um jogo. Bateria abaixo de 25%, calor, jogo e "Pausar 24/7" cortam a pergunta no meio.
- `agenda.cjs` diz o quê: a pergunta mais importante que tem número novo. `curiosidades.cjs` junta os números; a resposta só é guardada se todo número dela estiver neles.
- O pulso (`electron/runtime/pulso.cjs`, com `aneis.cjs` e `surpresas.cjs`) lê o PC de 1 em 1 segundo, só na memória, e avisa quando algo foge do normal daquele uso: a surpresa vira a próxima pergunta.
- `ciclos/lacos.cjs` fecha os laços: a travada que a Caixa-Preta guardou abre uma investigação na hora (só escreve na memória; nenhum teste roda com o jogo aberto), e a medida que mudou de patamar e a tela azul que a Imunidade leu também. `grafo-incidentes.cjs` diz que nó do mapa cada sinal de travada mostra. O nó só entra no mapa do PC que o mostrou, como "visto", e só um experimento o promove.
- `ciclos/causal.cjs` roda uma vez por noite, na tomada, o PCMCI+ de `src/cortex/motores/` (`pcmci.js`, `parcorr.js`, `cmi-knn.js`) sobre os minutos dos últimos 14 dias: que sinal vem antes de qual, e quantos minutos, descontando os outros. Buraco continua buraco (nada é repetido para tapar), minuto de teste do laboratório não conta, e o resultado passa pela correção de Benjamini-Hochberg. As ligações vão para `digital_twin_edges` (tipo `pcmci`, com `lag_ms`). A conta só roda num worker do processo auxiliar (`soLa`); sem ele, fica para outra noite.
- `motores/sismografo.js` recebe cada quadro do medidor de FPS (PresentMon ou MangoHud) e guarda só um resumo de tamanho fixo: a distribuição (t-digest), a hora em que o ritmo mudou de patamar (`adwin.js`) e a dos engasgos (CUSUM). `ciclos/fluidez.cjs` usa esse resumo no relatório da sessão: nota de fluidez, distância das últimas sessões do jogo (`wasserstein.js`) e o antes e depois do último ajuste (`deslocamento.js`, com a sessão como unidade e outro jogo como controle).
- `ciclos/sintese.cjs` guarda o que muda o que ele sabe. Investigação que terminou sem causa: a IA sugere outras (`mind.js`), que entram no mapa como semente fraca e só um experimento promove. Reflexões que se acumulam: viram uma de um nível acima (`arvore.cjs`), com as folhas apontando para os registros medidos e a certeza da fonte mais fraca.
- O cientista noturno (`ciclos/cientista.cjs`) roda uma vez por noite, com o PC parado e na tomada, e só lê a memória. `cientista.cjs` compara os últimos 7 dias com os 7 anteriores e acha o que se repete. `receitas.cjs` guarda como fato a combinação de ajustes que o laboratório deste PC confirmou, e registra quando ela deixa de se confirmar. A síntese da noite, escrita pela IA grátis, já vai pronta para a Conversa.
- A memória é lida de dois jeitos (`memory/vetores.cjs`): por palavra (FTS5) e, com o modelo baixado nos Ajustes, por sentido. Cada texto vira 256 números de 1 byte, o vizinho mais próximo é exato e as duas listas se juntam por posição (RRF, k = 60). Quem calcula é `electron/ia/embeddings.cjs` numa thread própria (`ipc/embeddings.cjs` liga ao app), com o PC na tomada e sem jogo. A tabela `busca_vetor` se refaz dos registros.
- O Jornal do Guardião (`jornal.cjs` e `ciclos/jornal.cjs`) nota quando a pessoa volta depois de 4 horas ou mais e escolhe até quatro pontos do que a memória ganhou nesse tempo, mais o próximo passo. São fatos já gravados: nenhuma IA é chamada. Ele espera no Início e na Conversa, sem notificação.
- `consolidador.cjs` faz as contas da mesma noite, sem IA: o que é normal neste PC (p50, p95 e p99 de 14 dias, por t-digest), o dia em que uma medida mudou de patamar (CUSUM sobre a mediana de cada dia, guardada por até 400 dias), o que sobe e desce junto e a nota das previsões (Brier). O retrato vai para a IA e para a resposta sem IA.
- `electron/ia/orcamento-fundo.cjs` diz quanto: de metade a 90% de cada limite grátis é da pessoa, pelo dia em que ela mais usou nas últimas duas semanas. O resto é espalhado até a cota renovar, em rodízio entre os modelos.

**Quem passa na frente.** Toda pergunta a uma IA passa por `electron/ia/governador.cjs`: a pessoa (P0) e o apoio a um pedido dela (P1) nunca esperam; o fundo (P2) espera os dois acabarem e mais 5 s. Se o fundo está usando a IA deste PC, a pergunta da pessoa o corta. A mesma pergunta mais de 3 vezes em 6 h, ou mais de 30 trabalhos de fundo por hora, é recusada antes de sair.

**A IA deste PC.** O Nexo não instala nem carrega modelo: usa o que já estiver aberto em 127.0.0.1.

- `local-discovery.cjs` procura seis programas nas portas de fábrica, `local-capacidades.cjs` lê qual é, os modelos, o tamanho e o que já está na memória, e `local-quando.cjs` decide se dá para usar agora.
- O fundo só usa com o PC parado, na tomada e sem jogo. A que o Nexo achou sozinho, só com modelo menor que 9 bilhões de parâmetros, e nunca liga o pensamento do Cortex por conta própria.
- No Ollama, `vram-planner.cjs` calcula com que tamanho o modelo cabe na placa (`electron/memoria-da-placa.cjs`), `ollama-nativo.cjs` o abre assim pela porta própria dele, e `placa-local.cjs` pede a placa de volta quando um jogo abre. Um modelo travado na saída só é encerrado se foi o Nexo que o abriu (`encerrar-travado.cjs`, só o processo do modelo).
- No llama.cpp, `llamacpp-llguidance.cjs` pede primeiro a análise livre e depois o JSON com contrato. O texto que veio do PC vai em tokens comuns, então um registro não consegue se passar por ordem. O Nexo nunca manda `%llguidance`: servidor montado sem esse suporte se encerra ao receber isso.

**Como a IA consulta anos de memória.** `src/cortex/rlm/` não despeja a memória na conversa: entrega um índice e abre o pedaço pedido.

- `manifesto.cjs`: o índice, com até 10 mil caracteres. Cada linha tem um ponteiro (`e:812`, `r:93`, `m:2026-12-20`) que abre o original inteiro.
- `rlm-repl.cjs`: os comandos de leitura, com contrato. Nada que a IA escreve roda como código. O `sub_llm_map` recusa texto com menos de 4 KB, lê até 4 blocos e não abre outro dentro dele.
- `forense.cjs` e `macros.cjs`: a linha do tempo de uma travada com a idade de cada leitura, e os três exames prontos.
- `investigador.cjs`: de 4 a 8 chamadas de IA por investigação, conforme o esforço (abaixo). Quem usa: `ciclos/forense.cjs` (sozinho, uma por janela de 4 h com travada) e a Conversa, pela `memory.query`.
- `quadro.cjs`: o que a investigação já olhou fica gravado fora do modelo. Cada passo pode cair em outra IA, e a pessoa pode voltar ao PC no meio: a próxima lê o quadro e segue dali. O palpite de uma IA vai separado dos dados e nunca serve de fonte. Vale 24 horas.
- Na Conversa, `src/ia/conversa/quadro.js` faz o mesmo com as ações: o Nexo escreve o que já foi feito, desfeito e medido, e isso entra no pedido da próxima resposta.

**O que a Conversa alcança além da lista curta.** O pedido leva 12 ferramentas; o resto aparece quando a IA procura.

- `electron/mcp/servidores/`: quatro servidores MCP em memória. `telemetria.cjs` (leituras cruas em páginas de até 5 MiB, com cursor), `documentos.cjs` (memória, Diário, erros, telas azuis e cache de shader), `arquivos.cjs` (registros do sistema) e `automacao.cjs` (janelas de outros programas: por enquanto só o contrato, sem nenhum caminho ligado). Pelo anfitrião só roda ferramenta de leitura, e um servidor que peça para usar a IA é recusado sem o consentimento da pessoa.
- `electron/mcp/raizes.cjs`: as pastas que o servidor de arquivos abre, fixadas na abertura e congeladas. Atalho para fora, disco inteiro e pasta pessoal são recusados.
- `electron/mcp/busca-de-ferramentas.cjs`: a procura (BM25) devolve de nenhuma a seis ferramentas, conforme o quanto cada uma combina.
- `electron/ia-tools/hooks.cjs` e `hooks-nativos.cjs`: o que o Nexo confere antes e depois de cada ferramenta e quando um jogo vai para a frente. Só função do próprio app entra, e a lista fecha na abertura. Hook que falha fecha a porta.
- `electron/ia-tools/skills-loader.cjs`: as habilidades em três níveis (nome e quando usar; a receita; os anexos). Cabeçalho com qualquer coisa além de nome e descrição é recusado.
- `electron/ia/qualidade.cjs`: quantas vezes cada habilidade, e cada pedido com contrato, deu certo de primeira. Quem julga a habilidade é o `loop.cjs`; um 👎 ou refazer a mesma pergunta derruba o acerto. A conta recomeça quando o SKILL.md muda, e aparece no Raio-X.
- `electron/ia-tools/subagente.cjs`: uma IA grátis à parte lê um registro comprido e devolve só os trechos que existem mesmo nele. Um por vez; para quando um jogo abre.

**De onde vêm as descobertas.** `src/cortex/fontes-descoberta.js` diz o que perguntar a cada site e como ler a resposta; `electron/descoberta-fontes.cjs` faz os pedidos, em paralelo, e a falha de um não derruba os outros.

- Windows: Super User, Microsoft Learn (pelo servidor MCP público dela) e as notas do driver da NVIDIA. Linux: Super User, docs do kernel.org e ArchWiki. A AMD e a Intel não publicam as notas num formato que um programa leia.
- A lista de sites é fechada: a IA só pode citar um link que veio da busca, e o botão da fonte só abre um endereço que `fonteDe` reconhece.

**Quando uma pergunta vale mais que uma IA.** Só o pensamento de fundo faz isso; a Conversa segue com uma resposta só.

- `src/cortex/effort-controller.cjs`: quatro níveis de esforço, de 1 a 15 pedidos. Sobe quando a pergunta decide o que o Laboratório vai testar, a surpresa foi grande, a temperatura mudou de patamar ou as previsões andam erradas. Desce com pouca cota ou na bateria, e uma pergunta nunca leva mais que um décimo do que ainda cabe no dia.
- `electron/ia/enxame.cjs`: a pergunta sai ao mesmo tempo para até 5 IAs grátis de famílias diferentes, uma tentativa cada. A chave paga nunca entra aqui; ela só desempata, se a pessoa ligar "Desempate" nos Ajustes, dentro do teto do mês.
- `src/cortex/enxame/verificadores.cjs`: quatro conferências sem IA nenhuma (número que ninguém mediu, pedido perigoso, causa já derrubada, conta que não fecha).
- `src/cortex/bon-mav.cjs`: o voto. Quem confere é de outra família e só recebe os dados e as afirmações soltas, nunca a resposta inteira nem quem a deu.
- `src/cortex/ancoras.cjs`: cada dado que vai para a IA leva um endereço (`[ev:sensor:3]`, `[ev:mem:1820]`), e cada frase que volta tem de apontar para um que existe. Endereço inventado, número que ninguém mediu e unidade trocada derrubam a frase sem gastar IA.
- `electron/ia/verify-march.cjs`: o conferente isolado. Vê só as afirmações soltas e os dados crus, e uma derrubada com prova inventada não vale. Entra no nível alto e em uma de cada quatro perguntas dos outros níveis.
- `electron/ia/verify-cove.cjs`: a Conversa confere antes de afirmar. Cada afirmação sobre este PC vira uma pergunta a uma ferramenta que só lê; outra IA, de outra família, compara a afirmação solta com o que o PC respondeu. Só cai a frase desmentida por um dado de agora, e o que caiu fica na fala e na Caixa de Vidro. Sem outra IA livre em 15 s, a resposta fica como veio.
- `electron/ia/fontes-da-fala.cjs`: os endereços das lembranças (`[ev:mem:12]`) na resposta da Conversa. Tira do texto que chega ao vivo e corta a frase que cita uma lembrança que não existe.
- `electron/ia/verify-adversarial.cjs`: no nível máximo, quatro IAs tentam derrubar cada uma por um lado (ancoragem, conta, dado vencido, exagero). Três cortam; duas a duas fica como suspeita.
- `electron/ia/two-stage.cjs`: quando o app precisa de um formato fixo (o coordenador, as descobertas, os métodos da Forja), a IA pensa em texto livre e só depois outro pedido copia o texto para o formato. O que não estava no texto derruba o resultado.
- `src/cortex/enxame/calibragem.cjs`: o peso de cada IA neste PC, pelas chances que ela deu às causas que um teste depois confirmou ou derrubou (Brier) e pelas respostas dela que foram cortadas.
- `src/cortex/ciclos/enxame.cjs` junta tudo. Concordância entre IAs nunca confirma uma causa: ela entra no mapa como suspeita fraca, e só um experimento a promove.
- `scripts/golden-replay.cjs` mede se isso vale o que gasta: 35 casos fixos com gabarito, respondidos por uma IA grátis, pelo Claude Opus 5.5 (só com `--pago` e um teto) e pela pilha. É rodado à mão; `--simular` só confere o caminho, com IAs falsas.

### A ponte visual (0.11.19)

- Quase toda IA grátis só lê texto. `electron/ia/vision-bridge.cjs` entrega a imagem que a pessoa anexou na Conversa (`src/view-conversa/imagem.js`) a uma IA grátis que enxerga e devolve campos fixos (`src/ia/conversa/imagem.js`). Só esse texto segue para a IA da conversa e para o `conversa.json`; a imagem não é guardada.
- O Nexo nunca captura a tela sozinho, e o aviso de para onde a imagem vai aparece a cada envio.
- O que está escrito numa imagem é texto de estranhos: a conversa fica marcada como contaminada, e toda mudança no PC passa a pedir confirmação.

**Quando uma IA trava ou cai no meio.** `electron/ia/midstream-resume.cjs` tem o vigia, o portão e a emenda:

- Na conversa, uma IA grátis tem 12 s para dar o primeiro sinal e 8 s entre dois pedaços. Quem pensa antes, quem costuma demorar, a IA local, a paga e o trabalho de fundo esperam mais. Se nenhuma responder, a primeira que demorou ganha outra chance, com calma.
- Um pedido de ferramenta ou um JSON pela metade não entra na resposta: o próximo modelo escreve o pedido inteiro. Num bloco de código só saem linhas inteiras, e a emenda é por linha.
- Todo JSON escrito por IA é lido por `src/ia/json-tolerante.js` e conferido pelo contrato em `src/ia/esquema-json.cjs` (Zod). Resposta cortada vale até o último valor inteiro; o que vai agir (método de teste, ferramenta) só aceita JSON inteiro.

**Conversa longa e volta atrás.** A IA recebe só as últimas falas; `electron/conversa-resumo.cjs` escreve o resto:

- O começo vai em 450 a 650 tokens, por referência: cada linha é um trecho do que foi dito, com o número da fala, que a IA pode reler inteira (`tools.discover`, `fazer: fala`). Nenhum modelo escreve esse resumo.
- Quem entra é escolhido por um índice FTS5 em memória: ação feita no PC pesa 3, fala da pessoa 2, resposta da IA 0,5.
- Com mais de 75% da cota do dia usada em todas as IAs grátis que podem responder (`cotaBaixa`), ou só com a IA local, vai uma ida e volta inteira e o pacote do Cortex fica só com as linhas do assunto.
- `electron/conversa-pontos.cjs` guarda por 30 dias o que saiu ao voltar a conversa ou editar uma pergunta. Voltar a conversa não mexe no PC: os ajustes daquele trecho continuam valendo, entram no quadro da próxima resposta e só são desfeitos com um clique.

**Quando nenhuma IA responde.** A fila cai em três degraus: as IAs da nuvem, a IA local (Ollama, LM Studio, llama.cpp, Jan, KoboldCpp, GPT4All) e, por último, nenhuma IA.

- `src/ia/offline-blackboard.js` recebe o mesmo contexto que iria para o modelo. Cada fonte (leitura de agora, sismógrafo, travadas, investigações, propostas, Imunidade…) pendura fatos num quadro, com peso tirado do próprio número; o controle escolhe pelo assunto da pergunta e a redação junta resposta, apoio e próximo passo.
- As frases vêm de `cortex.offline.*`, inclusive as palavras que dizem o assunto, então vale nos 10 idiomas. Sem medição sobre o assunto, ele diz que não tem.
- Ele só responde: pedido de ação continua dependendo de uma IA. A Conversa guarda `via: 'offline'` e o motivo da queda.

**Em qual processo ele roda.** Por padrão, no principal. Com a flag `app.utilityWorker`, o Cortex e a memória vão para o utilityProcess, e a tela deixa de dividir o processo com o SQLite e com as contas das investigações:

- Um processo só abre `memoria.db` por vez. O principal não abre o arquivo enquanto o outro o tem; se o utilityProcess desistir ou a flag for desligada, ele larga o banco antes de o principal abrir.
- `nx.cortex` é uma fachada com os mesmos métodos. Todos devolvem promessa, menos `settings()` e `rhythm()`, que leem a última cópia que o lado de lá mandou. Quem chama os outros sempre usa `await`, nos dois modos.
- O que mexe no sistema (PowerShell, elevação, chaves, IA) continua no principal: o lado de lá pede por mensagem e recebe o resultado, então as travas são as mesmas.
- Se o processo cair, ele volta sozinho e reabre a memória. Ao fechar o app, o principal espera o banco ser fechado.

## Tela

JavaScript sem framework e sem etapa de compilação: `index.html` carrega os scripts em ordem, e cada um se pendura em `window.Nexo`. Uma tela grande tem um arquivo que a junta (`src/view-conversa.js`) e uma pasta com as peças (`src/view-conversa/`). Outros grupos:

- `src/ui/` e `src/runtime/`: gráficos reduzidos em worker (LTTB), listas virtualizadas, orçamento de quadro, caches e reaproveitamento de objetos.
- `src/brain/`, `src/lab/`, `src/optimizer/`, `src/deep-analysis/`, `src/hardware-kb/`, `src/ia/`: lógica pura, testada fora do Electron.
- `locales/`: todo texto visível. O português é a fonte; os outros nove idiomas saem de `npm run i18n:sync`.

## Onde os dados ficam

Tudo na pasta de dados do usuário, neste PC.

| Dado | Onde |
|---|---|
| Memória do Cortex | `cortex/memoria.db` (SQLite, WAL) |
| Sync 2.0 | `sync/sync.db`: versão mais nova de cada registro, fila e cursores |
| Modos do Cortex | `state.db` |
| Ajustes, bibliotecas, conexões | arquivos JSON (`nexo-settings.json`, `privacy.json`, `library.json`, `ia.json`…) |
| Histórico, Diário e preferências da tela | `localStorage` |
| Chaves e tokens | cifrados pelo cofre do sistema (`electron/vault-async.cjs`); sem cofre, não vão para o disco |

Todo SQLite abre por `electron/db/sqlite-tuning.cjs`: WAL, espera de 5 s quando está ocupado e as mesmas opções em todos. Cada banco tem um processo que escreve nele.

## Agir no PC

Cada mudança percorre o mesmo caminho, e nenhuma etapa pula a seguinte:

**Observação → Análise → Recomendação → Autorização → Execução → Medição → Reversão → Diário**

- Observar e analisar nunca muda o sistema.
- A recomendação aponta para um item de um catálogo fechado e leva a evidência.
- A autorização depende do risco: baixo pede confirmação, moderado é explícito, alto é reforçado, crítico é bloqueado.
- O executor só conhece operações com nome. Nenhum texto livre, nem de IA, vira comando.
- Sem melhora medida acima do ruído, o app não diz que melhorou.
- O valor anterior fica no Diário, e desfazer usa esse valor.

O que o Nexo **nunca** faz: mexer em `bcdedit` com BitLocker ou Secure Boot, gravar BIOS sozinho, desligar Defender, VBS, HVCI, Secure Boot, Smart App Control ou anti-cheat, apagar fora dos caches validados, fechar à força programa com arquivo aberto, gastar com IA paga sem a pessoa ligar, ou trocar DNS, proxy e políticas de um PC corporativo.

## Segurança

| Regra | Onde |
|---|---|
| Tela isolada: `contextIsolation`, `sandbox`, sem Node, CSP com `script-src 'self'` | `electron/ipc/janela.cjs`, `index.html` |
| A tela só fala por funções nomeadas do preload; o `ipcRenderer` e o evento nunca chegam a ela | `preload.cjs` |
| Canal IPC só responde ao documento do próprio app | `registerIpcHandler` |
| Um único lugar pede administrador, com tarefas de nome fixo e corpo montado ali | `electron/elevate.cjs` |
| O que o serviço de ajustes conhece vai para ele; o resto, ou sem o serviço, pede a permissão do Windows | `electron/broker/broker-client.cjs` |
| Com o serviço de ajustes respondendo, a tela roda sem administrador; sem ele, volta ao modo elevado | `electron/broker/sem-admin.cjs`, `electron/admin-relaunch.cjs` |
| Link externo só abre se bater com a regra de quem pediu | `electron/external-whitelist.cjs` |
| Área de transferência só no processo principal, e só para escrever | canal `app:copy-text` |
| Pasta pessoal, nome, e-mail, IP, MAC e chaves saem antes de ir para o registro, para um relatório ou para uma IA | `electron/scrubber.cjs` |
| Chaves só pelo cofre assíncrono do sistema | `electron/vault-async.cjs` |

`tests/security-static.test.cjs` lê o código e falha quando uma dessas regras é quebrada em qualquer arquivo.

## Flags

Recursos que podem ser desligados sem versão nova (`electron/runtime/flags-locais.cjs`): `app.utilityWorker`, `ia.ferramentas`, `sync.automatico`, `sync.lan`, `telemetry.etwStutterRing` (o vigia de travadas; desligada, ficam só as leituras leves), `telemetry.canalBinario` (o coletor manda só os números depois da primeira leitura; desligada, volta ao JSON inteiro) e `drivers.malha` (a lista compartilhada de drivers). O valor sai, do mais fraco para o mais forte, de: padrão, regras do painel, `flags.json`, `"flags"` em `nexo-settings.json` e `--nexo-flag=chave` (ou `--nexo-flag=chave=0`) na linha de comando. Mudar nos ajustes vale na hora.

As regras do painel chegam por `electron/runtime/cdn.cjs`, que baixa as listas públicas da CDN com ETag (`docs/SERVIDOR.md`, "Listas na CDN"). `electron/runtime/flags-remotas.cjs` decide no próprio PC o que cada regra significa para ele. A cópia guardada vale já na abertura e sem internet. Pela mesma porta vem o catálogo de modelos do OpenRouter (`electron/ia/catalogo.cjs`): o fluxo da CDN o lê uma vez por todos, e o app só vai direto à fonte se a lista passar de 12 h.

## Peças fora do Electron

- `sensor-host/`: leitor de sensores em .NET 10 com LibreHardwareMonitor. Só lê e responde em JSON. No modo `--session` ele roda com as permissões da pessoa, avisa quando a janela da frente muda e faz a leitura da sonda de sessão (`electron/win-events-s1.cjs`); sem ele, `electron/sonda-fonte.cjs` volta ao PowerShell. Quando uma janela para de responder, ele pergunta ao Windows por qual programa ela espera (`WctProbe.cs`), menos com um anti-cheat aberto. O resumo do PC (processador, placa, temperaturas) vai por 320 bytes de memória compartilhada (`ShmRing.cs`), que o app lê com `electron/shm-reader.cjs`. O pulso (`Pulso.cs`) usa outro bloco igual a esse, maior, só durante o jogo. Nada disso abre o processo do jogo: até o caminho dele vem da lista do Windows (`CaminhoDoPrograma.cs`). `--usb-map` responde uma vez quem está em qual porta USB (`MapaUsb.cs`; `electron/usb-dissector.cjs` lê, e no Linux tira o mesmo mapa de `/sys`). `--power-mode` lê e troca o modo de energia do controle das Configurações (`ModoDeEnergia.cs`). `--memory-map` responde uma vez a memória do PC e os programas que mais têm (`MemoriaDoPc.cs`). O CI testa tudo num Windows de verdade em `sensor-host.yml`.
- `native/shm/`: a peça em C que copia essa memória para o app (`npm run build:shm`). Sempre uma cópia: o Electron não aceita memória de fora. Ela também pede ao Windows para tirar da RAM o que o Nexo não está usando, quando ele fica escondido ou de lado (`electron/lifecycle/faxina.cjs`).
- `native/psi/`: a peça em C que recebe do Linux o aviso de que algo ficou esperando memória, disco ou processador (`npm run build:psi`). Só abre arquivos de `/proc/pressure/`; sem ela, o app lê os totais. O CI compila e testa num Linux de verdade em `linux-helper.yml`.
- `privilege-host/`: serviço de ajustes em .NET 10 (`NexoBroker`), que roda como SYSTEM e só cumpre verbos de uma lista fechada (`catalogo.json`, gerado por `scripts/privilege-catalog.cjs`). Nenhum verbo abre programa. Com um jogo na frente, o verbo `stutter-watch` (`VigiaDeTravadas.cs`) ouve os eventos do Windows só na memória, soma o que cada driver e cada parte gastou (`Instante.cs`) e fecha sozinho 30 s depois do último pedido. O verbo `memory-standby` (`MemoriaDeEspera.cs`) esvazia a memória de espera, no máximo uma vez a cada 5 minutos e só depois de conferir ele mesmo que falta memória livre. O verbo `gpu-fans` (`Ventoinhas.cs`, regras em `CuidadoDasVentoinhas.cs`, driver da NVIDIA em `Nvml.cs`) gira mais cedo as ventoinhas da placa com o jogo aberto e as devolve em quatro casos: o app pede, o app some por 30 s, o serviço para, ou o serviço foi morto e o Windows o abriu de novo. O lado do app fica em `electron/broker/`. O instalador o põe em `Arquivos de Programas\Nexo Device Care\Broker` (`installer/servico.ps1`), fora da pasta do app, para não travar a atualização.
- `installer/` e `installer-launcher/`: instalador NSIS e o instalador visual que o executa.
- `installer/linux/`: o que só o pacote `.deb` leva: o ajudante `nexo-helper.py` (root, aberto pelo systemd a cada pedido, só faz o TRIM), a regra do polkit e os scripts de instalação. O lado do app é `electron/broker/ajudante-linux.cjs`; o CI instala e testa tudo em `linux-helper.yml`.
- `server/`: servidor em Cloudflare Worker com D1. As rotas ficam em `server/src/routes/`, o painel em `server/src/panel/` e o conector MCP em `server/src/mcp.js`.
- `third-party/`: PresentMon, com versão e SHA-256 fixados. Sem hash fixado, nada é embutido.

## Tamanho dos arquivos e testes

Um arquivo tem de 150 a 350 linhas, com teto de 450 (`scripts/check-size.cjs`, que roda antes dos testes). Passou disso, vira um arquivo que junta e uma pasta com as peças.

`scripts/bench-lacunas.cjs` mede num PC de verdade o que a documentação pública não responde (lacunas L1 a L4 do roteiro). Só lê, e o que não dá para medir sai como "não medido", com o motivo.

Dois testes longos moram em `scripts/`: `soak.cjs` vive 48 h simuladas do Cortex e da IA e exige memória plana (24 h rodam no `npm test`), e `visual-e2e.cjs` fotografa todas as telas num Chromium sem janela, em português, alemão e russo, e reprova erro no console, texto cortado e foto que muda sozinha (`visual.yml` nos PRs; `--contra origin/main` mostra o que mudou).

`npm test` roda no Linux, sem Windows de verdade: PowerShell, registro, `powercfg`, UAC e sensores são simulados. O que só um PC real mostra (NSIS, drivers, PresentMon, sensores, reinício) precisa ser conferido à mão, com matriz mínima de Windows 10 e 11, notebook na bateria e na tomada, processador Intel e AMD, placa NVIDIA, AMD e integrada, e SSD e HD.
