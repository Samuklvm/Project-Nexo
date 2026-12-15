# 02 — Cognição Formal, Experiência de Produto, Voz Local & Companion E2EE (`ADR-002` / `ADR-003` / `ADR-005` / `ADR-006`)

**Status:** 🟡 Formulado — **Todas as seções fechadas (`DR-C` + `DR-D`); aguarda aprovação experimental dos PoCs 8, 9 e 11**  
**Bases de Evidência:** [`pesquisa/DR-A-shell-runtime-zero-overhead.md`](./pesquisa/DR-A-shell-runtime-zero-overhead.md) · [`pesquisa/DR-B-fisica-topologia-termodinamica.md`](./pesquisa/DR-B-fisica-topologia-termodinamica.md) · [`pesquisa/DR-C-cognicao-e-experiencia.md`](./pesquisa/DR-C-cognicao-e-experiencia.md) · [`pesquisa/DR-D-voz-local-e-companion-e2ee.md`](./pesquisa/DR-D-voz-local-e-companion-e2ee.md)  
**Invariantes Preservados:** Filosofia *Around-the-Apps*, 5 Fronteiras Rígidas, custo `US$ 0,00/mês` (`0` escritas D1), Dualidade `studio`/`scenic`, **A Vila** 100% intacta, 10 idiomas (`pt-BR, en, es, fr, de, it, ja, ko, zh-CN, ru`), `GPL-3.0-only`, módulos `150–350 L` (teto `450 L`).

---

## 1. `ADR-005` — Verificação Formal Determinística & Cirurgia de Grafo Causal Online

### 1.1 Verificador Simbólico Determinístico no `nexo-daemon` Rust (`< 5 ms`, ~150 L, Zero Deps)
- **Separação Arquitetural (*Compliance-by-Construction*):** o *Proposal Plane* (LLM local/nuvem + MOBO 4D) nunca alcança o Broker diretamente. Toda proposta atravessa o **Portão de Admissão Determinístico embutido no `nexo-daemon` (Rust)** à frente do pipe/socket do Broker — tornando bypass via `nexo-ui` ou `cortex-worker` fisicamente impossível mesmo com Electron destruído na bandeja (`ADR-001`). `src/cortex/verifier.cjs` permanece como especificação de paridade para testes unitários/fuzzing.
- **Committed-Transition Log (CTL):** planos aprovados são gravados atomicamente no SQLite WAL com prova BLAKE3 assinada e *outbox* transacional; qualquer rejeição produz código simbólico determinístico sem efeito colateral.
- **4 Passos Obrigatórios em $O(k(n+L) + k^2 + |\Theta_t|)$:**
  1. **Passo 1 — Invariantes, Frescor & EPR:** impõe as 5 Fronteiras Rígidas e *Around-the-Apps* usando **delimitadores estritos de serviço/binário** (`\b(BEService|BEDaisy|vgk\.sys|vgc\.exe|EasyAntiCheat|FACEIT|atvi-randgrid)\b`, evitando falso positivo de substring `BE`); rejeita planos obsoletos (`plan.stateEpoch !== ctx.currentEpoch` → `STALE_WORLD`); aplica o **Teorema 3 ATP (*Evidence-Preserving Repair*)** bloqueando qualquer mutação/limpeza de logs diagnósticos ou eventos da Caixa-Preta antes da confirmação de resolução (`EPR_EVIDENCE_TAMPERING`).
  2. **Passo 2 — Rede de Petri 1-Safe, Horn-SAT & Envelopes Físicos:** valida pré-condições, conservação 1-safe ($M(p) \in \{0,1\}$) e estados proibidos; propaga conflitos mutex/transitivos via **Dowling–Gallier Horn-SAT linear** ($O(n+L)$ com contadores de cláusulas); veta combinações que violem envelopes acoplados $(\Delta Q_{\text{therm}}, \Delta C_{\text{pwm}}, \Delta P_W, \Delta L_{\text{dpc}})$ (ex.: elevar potência/calor enquanto reduz refrigeração, ou estourar teto térmico/PSU).
  3. **Passo 3 — DAG Acíclico de Rollback & DCC:** exige `compensatorId`, `snapshotDescriptor` (`< 400 ms`) e `idempotencyKey` (`BLAKE3(planId||i||target)`) em toda ação; ordenação topológica de Kahn $O(|V|+|E|)$ prova ausência de ciclos; **Dependency-Closed Compensation (DCC)** verificada sobre cada prefixo de crash $S_j = \{a_1,\dots,a_j\}$ usando **contador de referências `Map<capId, number>`** (evita remoção prematura quando múltiplas ações compartilham `capId`); grava **`recoveryAuthToken`** independente no CTL permitindo ao Broker completar o rollback pós-crash/queda de energia mesmo sem Electron ou com Cortex em "Somente Observar".
  4. **Passo 4 — Risco de Cauda CVaR (Student-$t$ $\nu=4$) & E-Processo em Runtime:** avalia risco de cauda com **Student-$t$ ($\nu = 4$)** (`q95=2.131847, pdf=0.056225`; `q99=3.746947, pdf=0.008682`; `scaleFactor = sqrt(0.5)` — corrigindo a subestimação Gaussiana de `-13,7%` no CVaR 99%) + **HE-CV-UCB** sobre $|\Theta_t| = 4$ surrogates candidatos (pior limite superior). Em runtime, **e-processo *anytime-valid* de Expected Shortfall (Wang et al., 2026)** ($\Gamma = 40, \delta = 0.001$, aborta quando $M_t \ge 1/\alpha = 20$) com **guarda explícita de fronteira** (`if (r <= z) return x <= z ? 1 : Infinity`, ou `zVar <= rBudget - 1e-6`) eliminando `0/0 = NaN` em IEEE 754.

### 1.2 Cirurgia de Grafo Causal Online (`nexo-daemon` Rust + spec `causal-surgery.cjs`, ~135 L, Zero Python)
- **Proteção contra Poluição de Referência (GDRC) & Drift Tripartido:** opera continuamente sobre janelas de telemetria sem depender de Python nem reescrever o grafo global:
  - **Nível 0 (Ganchos Determinísticos de Contexto):** alteração em `os_build`, `gpu_driver_ver`, `monitor_edid_hash` ou `ambient_bin` eleva o *hazard* do BOCPD (`0,01 → 0,25`) **somente** nos nós do domínio físico afetado.
  - **Nível 1 (GDRC Dual-Branch + 2-Wasserstein + BOCPD Float64 Log-Space):** distância $W_2^2$ exata 1D em $\text{Pa}(j)$ distingue `INCOMPARABLE_WARMUP` (`> 4,5`, suspende inferência local) de `VIRTUAL_DRIFT_REWEIGHT` (`> 1,2` sem ganho estrutural, preserva o DAG); comparação Ramo Invariante congelado vs. Ramo Variante (Ridge + *soft-thresholding* `2·SE`) calcula ganho BIC $g_j^{(t)}$; peso $w^{(t)} = \exp(-0,08\sum g_j^{(t)}) \in (0,1]$ impede picos transitórios de contaminar a referência; **BOCPD Normal-Inverse-Gamma** obrigatoriamente em **`Float64` log-space** com `lgamma` de Lanczos ($R \le 96$, imune ao underflow de Float32 em $10^{-38}$).
  - **Nível 2 (Cirurgia Local & Regimes Recorrentes):** acionado apenas quando `gain > 6,0` persiste por $\zeta = 4$ janelas OU nó suspeito do Nível 0 atinge `shortRunMass > 0,75`: (1) arquiva snapshot $(\theta^{\text{inv}}, \sigma^2, \text{Pa}(j))$ na tabela SQLite **`causal_regimes(node_id, context_hash)`** para restauração instantânea se o usuário voltar ao driver/monitor anterior; (2) invalida **apenas** arestas entrantes $\text{Pa}(j) \to j$ para $j \in S$ e agenda revalidação P12 CUPED+mSPRT; (3) roda PCMCI+ restrito ao Markov Blanket $U = S \cup \text{MB}_{\text{ant}}(S) \cup \text{Vizinhos}_{\text{dom}}(S)$, reduzindo o custo de $O(|V|^2\tau_{\max})$ para $O(|S|\cdot|\text{MB}|\cdot\tau_{\max})$.

---

## 2. `ADR-006` — *Aha! Moment* `< 30 s`, Estatuto Anti-Scareware, 3 Camadas, Pareto 4D & Engenharia Sub-Pixel

### 2.1 Coreografia *Aha! Moment* (`< 30 s`, 100% Zero-Admin) & Estatuto Anti-Scareware
- **Sequência Inicial (Zero Login, Zero UAC, Zero API Key, Zero Escrita no SO):**
  - **`0–2 s` (Ancoragem):** inventário instantâneo de hardware + selo fixo `"Somente leitura · 0 alterações no PC · 100% local"`.
  - **`2–8 s` (Raio-X Paralelo Zero-Admin com latência real em `ms`):** combina sondas sem privilégio de `ADR-001` (EDID `SetupDiOpenDevRegKey`, HDR `GET_ADVANCED_COLOR_INFO_2` tipo `15`, `IcmpSendEcho2Ex`, `HKCU\StartupApproved\Run`, detecção `.vhdx`, NVMe `IOCTL_STORAGE_QUERY_PROPERTY(dwDesiredAccess=0)`, **`EvtQuery` Kernel-Power `506/507/566/105/42/41` + `CallNtPowerInformation`** — substituindo `powercfg /sleepstudy` que exige Admin) e `ADR-004` (`2.1` PCIe Anti-ASPM, `2.2` Win SMBIOS Type 17, `2.3` ReBAR `0%` FP, `3.1a` Bateria SoH/$R_{\text{int}}$, `3.2` USB-PD Linux). O Radar Wi-Fi (`WlanGetNetworkBssList`) **nunca** roda automaticamente sem clique explícito do usuário.
  - **`8–18 s` (Máx. `2–3` Achados de Alto Sinal):** mostra apenas achados verificáveis (ou estado positivo `"Sistema saudável · 0 gargalos ativos"`), cada um com `"Conferir no SO"` abrindo/indicando o local nativo onde o usuário comprova o fato por conta própria (*calibrated trust*, CHI 2025).
  - **`18–30 s` (Convite Simétrico):** banner inferior não-bloqueante com peso visual idêntico entre **`Continuar só observando`** e **`Conectar IA grátis em 1 clique`**.
- **Estatuto Anti-Scareware (travado em CI por `scripts/check-anti-scareware.cjs`):** proíbe contadores inflados (`"552 problemas!"`), alarmismo sobre Event Viewer normal ou arquivos temporários, pulsações/contagens regressivas/pontos de exclamação em diagnósticos, falsos limpadores de registro/RAM, botões assimétricos (*dark patterns* AUI) e imitação de diálogos de alerta do Windows/Linux.

### 2.2 3 Camadas de Profundidade, Explainability em 3 Zooms & Slider de Pareto 4D
- **View Única via `ClaimEnvelope` + `DepthSlot` (`<main data-depth="essential|enthusiast|forensic">`):** zero duplicação de telas; quando em `essential`, nenhum DOM/Canvas de Zoom 2 ou 3 é montado. Override pontual por cartão (`"Por quê?"` → `data-card-depth="enthusiast"`). Módulos dentro do teto: `depth-store.js` (~70 L), `depth-slot.js` (~85 L), `claim-card.js` (~195 L), `forensic-drawer.js` (~230 L), `depth-layers.css` (~110 L).
  - **Zoom 1 (*Essencial*):** frase humana `<= 9º ano`, números `tabular-nums` e `verifyInOsHint`.
  - **Zoom 2 (*Entusiasta*):** expansão inline de `causalChain`, `beforeAfterDist` e `counterfactualPreview`.
  - **Zoom 3 (*Forense*):** `ForensicDrawer` compartilhado exibindo evidências `ev:*`, `sprtTrace`, `cvarBound`, `verifierProof`, `merkleReceipt` e `rawQuerySql`.
- **Slider de Pareto 4D (`src/ui/pareto-slider.js`, ~240 L):**
  - *Essencial:* trilho 1D parametrizado por comprimento de arco geodésico sobre `K ∈ [3, 7]` *detents* **provados** (`MoSH-Sparse` — **jamais** interpola configurações sintéticas não provadas), destacando o *Knee Point*.
  - *Entusiasta:* 4 barras horizontais de unidade única (`1% Low ms`, `°C`, `dBA`, `W` — proibido gráfico radar) com **tetos duros PAVED / Active-MoSH ($\alpha_{\ell,H}$)** esmaecendo pontos inválidos + inferência lexicográfica `PL-MPL-MOP` + pílula de sensibilidade cruzada `T-MoSH`.
  - *Forense:* tabela completa da fronteira + escalarização Augmented Tchebycheff + limites HE-CV-UCB + recibo Merkle.

### 2.3 Acabamento Sub-Pixel, Zero Acordar dGPU, Acessibilidade Científica, `Ctrl+K` & Som Procedural
- **DPI Fracionário (`125%, 150%, 175%, 225%`):** `box-sizing: border-box`, `--nexo-dpr` sincronizado por `matchMedia`, `--nexo-hairline: calc(1px / var(--nexo-dpr))`, `--ozone-platform-hint=auto`; Canvas 2D via `ResizeObserver({ box: 'device-pixel-content-box' })` + `Math.floor(px) + 0.5`; SVG inline com `vector-effect="non-scaling-stroke"` (`crispEdges` só em grades ortogonais); **A Vila (pixel-art)** com *nearest-neighbor* em escalas inteiras e **Sharp-Bilinear** em passo único em escalas fracionárias; **`scenic`** (sprites 2D pintados à mão) sem `pixelated` e com alfa pré-multiplicado + indexador alfa bruto `sharp`.
- **Taxa Adaptativa `0 fps → 240 Hz` & Zero Acordar dGPU:** `FrameScheduler` central cancela `rAF` `300 ms` após último frame sujo (`0 fps` estático; `1 Hz` visível ocioso / `0,2 Hz` bateria); `:root[data-renderer-animations-paused]` em `blur`/`minimize`/jogo; `appendSwitch('force_low_power_gpu')`, proibido `NvOptimusEnablement`/`AmdPowerXpressRequestHighPerformance`, **WebGL proibido no modo `studio`**, Linux checa `/sys/class/drm/card*/device/power_state` antes de NVML/GLVND.
- **Acessibilidade Científica (APCA-W3 0.098G-4g + Machado 2009 em RGB linear):** base `oklch(0.16 0.007 255)`: `--text-primary` `oklch(0.93 0.004 255)` (`Lc -92,5`), `--text-secondary` `oklch(0.78 0.009 255)` (`Lc -63,5`), `--state-ok` `oklch(0.80 0.135 165)` (`Lc -70,4`, sólida + círculo), `--state-warn` `oklch(0.88 0.130 86)` (`Lc -82,0`, tracejada `6 3` + triângulo), `--state-err` `oklch(0.74 0.155 22)` (`Lc -53,7`, Prot `-44,7` — **apenas ícones/bordas, jamais texto `< 24px`**), `--state-info` `oklch(0.75 0.130 248)` (`Lc -58,6` — **apenas ícones/bordas**); dupla codificação cor + forma obrigatória (tritanopia $\Delta E_{\text{OK}} = 0,059$, acromatopsia `0,031`). **Chartability + Data Navigator:** zero `aria-live` em contadores `1/60 Hz`; status `polite` único (`3 °C` histerese, `15 s` cooldown); `role="alert"` isolado sem `aria-live="assertive"` redundante; navegação por teclado em 12 blocos agregados (`Enter`, setas, `S` resumo, `T` tabela HTML).
- **Command Palette `Ctrl+K` em 10 Idiomas (`< 2 ms` / 1.000 cmds):** Smith-Waterman (`fzf`/`nucleo`) sobre grafemas `Intl.Segmenter`: Latim NFKD + dobras (`ß→ss`, `ä→ae`, `ç→c`, `ñ→n`), Cirílico `ё→е`, Coreano Hangul Choseong aritmético (12 linhas), Japonês NFKC + Katakana→Hiragana + `< 2 KB` aliases Kanji (`locales/ja.json`), Chinês Pinyin/shoupin em build (`locales/zh-CN.json`), e guarda `event.isComposing` anti-disparo prematuro de IME.
- **Síntese Sonora Procedural Web Audio (`src/ui/sound-synth.js`, ~135 L, `0 KB` assets):** 6 eventos (`detent_tick`, `proof_confirmed`, `rollback_safe`, `guard_blocked`, `caution_notice`, `vila_chime` exclusivo `scenic`/Vila), opt-in + silenciamento automático em jogo/modo silencioso + rate-limit `65 ms`, ganho mestre `<= 0,12`, ataque `>= 3 ms`, decaimento via `exponentialRampToValueAtTime(0.0001, tEnd)`, `AudioContext` preguiçoso chamando `suspend()` após `1.500 ms` ociosos.
- **9 Portões Automatizados de CI:** `node --test` (verificador/cirurgia/fuzzy/anti-scareware), Playwright Electron (`1.0x–2.25x` DPI + teclado), CDP `Performance.getMetrics` (`0 fps` estático), `axe-core`, `scripts/check-anti-scareware.cjs` e `scripts/check-size.cjs`.

---

## 3. `ADR-002` — Jarvis por Voz 100% Local (10 Idiomas, `< 500 ms` CPU, Zero Impacto em Jogos)

### 3.1 Runtime Isolado & Cumprimento Físico de `keep_alive: 0` (`< 1 s`)
- **Processo filho efêmero `nexo-speech-worker`:** binário C++ unificado **`Silero VAD v6.2.1` (MIT) + `sherpa-onnx` (Apache-2.0) / ONNX Runtime (MIT)**, zero Python, controlado diretamente pelo **`nexo-daemon` (Rust)** — funcionando mesmo com `nexo-ui` (Electron) 100% fechado na bandeja!
- **Isolamento físico:** confinado em **Windows Job Object** (encerramento em cascata ao fechar handle) ou **Linux cgroup v2**, prioridade `BELOW_NORMAL`, afinidade fora dos núcleos primários de jogo e **`0 MB` na VRAM da dGPU** por padrão (CPU AVX2, com delegação transparente futura aos EPs assinados do **Windows ML 2.0/2.1**: OpenVINO/VitisAI/QNN).
- **Antídoto contra retenção de arena ONNX Runtime (`#11801/#12207/#25996`, ~517 MB):** ao receber evento de jogo/render pesado em foco ou expirar `keep_alive: 0`, `nexo-daemon` pede saída limpa (`<= 150 ms`) e encerra o Job Object/cgroup, garantindo devolução de **100% da RAM/NPU em `< 1 s`**.

### 3.2 Roteamento Modular por Idioma (Download Sob Demanda, 100% `GPL-3.0-only`)
Pesos baixados sob demanda **exclusivamente via GitHub Releases / Hugging Face CDN** (commit/hash BLAKE3+SHA-256 fixado; **proibido** hospedar no Cloudflare Pages ou R2):

| Camada | Idiomas | Modelo Oficial (10/10 sob `GPL-3.0-only`) | Tamanho / Latência CPU AVX2 | Guardrails Obrigatórios |
| :--- | :--- | :--- | :--- | :--- |
| **VAD** | Todos (`10/10`) | **`Silero VAD v6.2.1`** (MIT) | `~2 MB` / `0,24 ms`/frame | Margem de cauda `80 ms` anti-corte. |
| **STT** | `pt-BR, fr, it, ru` *(+ bloco EU)* | **`sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8`** *(ativos externos CC-BY-4.0 HF)* | `~640 MB` / `~246 ms` (cmd 3 s) | Normalizar ganho (`#4024`); cortar segmentos `<= 15–20 s`; manter atribuição NVIDIA em Sobre/`THIRD-PARTY-NOTICES.md`. |
| **STT** | `en, es, de, ja` | **`Moonshine v2 Small Streaming`** (MIT) *(opção `Qwen3-ASR-0.6B INT8` Apache-2.0 p/ `ja`/code-switching)* | `~123 MB` / `~261 ms` | Jamais usar Moonshine legado non-streaming (Community License). |
| **STT** | `ko, zh-CN` | **`sherpa-onnx-streaming-zipformer-korean-2024-06-16`** + **`zh-int8-2025-06-30`** (Apache-2.0) | `~132 MB` / `~191 ms` (`ko`) | Excluir variantes Kroko-ASR (`CC-BY-SA`). |
| **TTS** | `pt-BR, en, es, fr, it, ja, zh-CN` | **`Kokoro-82M ONNX`** (Apache-2.0 + `espeak-ng` GPL-3.0 + `pyopenjtalk` MIT/BSD) | **`fp16 169 MB`** (ou mista validada) / RTF `0,20–0,40` | Evitar INT8 ingênuo (degrada AdaIN); segmentar LLM em cláusulas `25–200 tokens`. |
| **TTS** | `de, ru` *(+ modo `< 8 GB RAM`)* | **`OHF-Voice/piper1-gpl v1.9.1`** (GPL-3.0+) — apenas lista `COMMERCIAL_USE.md` | `~63 MB`/voz / RTF `0,15–0,20` | Somente `de_DE-thorsten-medium` (CC0), `ru_RU-denis-medium` (CC0), `pt_BR-cadu/faber-medium`, `zh_CN-chaowen-medium`. |
| **TTS** | `ko` | **`MeloTTS-Korean`** exportado via `sherpa-onnx` (MIT) | A validar no **PoC 8** | Proibido Python puro; monitorar `Pocket TTS` pós-1.0. |

- **Veto Permanente (Proibidos no Projeto):** `SenseVoice-Small` (FunASR v1.1 §4.2/§6), `Supertonic 3` (OpenRAIL-M + arquivado), `TEN VAD` (restrição anti-Agora), `Moonshine legado` (teto US$ 1M), `Orpheus-3B` CPU, `Vosk Small`, e vozes Piper `CC-BY-NC-SA` / `Unknown` (`ru_RU-irina`, `zh_CN-huayan`, `ja_JP-hi_fi_captain`, `ko_KR-kss`).

### 3.3 Captura Anti-Cheat Safe & Matriz de Confirmação em 4 Níveis
- **Captura:** WASAPI exclusivamente **`AUDCLNT_SHAREMODE_SHARED`** (*event-driven*; aborta graciosamente em `AUDCLNT_E_DEVICE_IN_USE`) e PipeWire **`PW_KEY_MEDIA_ROLE="Communication"`** sem exclusividade nem alteração de *quantum*. Abertura preguiçosa apenas entre `key-down` e `key-up + 80 ms` (evita derrubar headsets Bluetooth de A2DP para HFP/HSP).
- **Atalho Global:** **proibição total** de `SetWindowsHookEx(WH_KEYBOARD_LL)`/`WH_MOUSE_LL`, DLL injection e `SendInput`. Usar **`RegisterHotKey`** no Windows (desarmando `RIDEV_INPUTSINK` automaticamente sob anti-cheat kernel) e **`org.freedesktop.portal.GlobalShortcuts`** no Linux Wayland.
- **Portão de 5 Camadas:** (1) PTT contínuo `>= 250 ms` + Silero VAD `>= 200 ms`; (2) descartar baixa confiança + delimitar texto como `untrusted_voice_transcript`; (3) Matriz de Risco abaixo; (4) bloqueio determinístico dos Níveis `1–3` sob jogo em foco ou tela bloqueada (*Lock-Screen Guard*); (5) auditoria local sem salvar áudio bruto.

| Nível | Ações Permitidas | Salvaguarda Obrigatória |
| :---: | :--- | :--- |
| **0 — Leitura** | Consultar sensores, FPS, investigações Cortex, Caixa-Preta | Execução imediata + resposta TTS |
| **1 — UI Reversível** | Trocar sala, ligar/desligar modo "Sem Interrupções" | Cartão discreto com **"Desfazer" (`10 s`)** |
| **2 — Ajuste Reversível *Around-the-Apps*** | Trocar ponto da Fronteira de Pareto, pausar otimização, iniciar benchmark/calibração, rebaixamento reversível P9 (**PROIBIDO encerrar apps do usuário — Fronteira #3**) | Cartão sem roubo de foco + clique/`Ctrl+Enter` **ou** **Desafio-Resposta Falado com Nonce de 3 dígitos** (ex.: *"confirmar 4-7-2"*) |
| **3 — Alto Risco / Privilegiado** | Broker elevado, drivers, limpeza, reboot, Forja Nível 3, revogação de chaves | **Execução por voz estritamente proibida** (voz apenas abre rascunho na UI para confirmação física local) |

---

## 4. `ADR-003` — Companion Mobile E2EE (`US$ 0,00/mês`, `0` Escritas D1)

### 4.1 Cliente Oficial: PWA HTTPS Único sobre WebRTC `RTCDataChannel`
- **Decisão:** **PWA HTTPS oficial** hospedado em **Cloudflare Pages Free** (banda ilimitada, `US$ 0,00/ano`, 100% compatível com `GPL-3.0-only`). **Descartado Tauri v2 iOS via App Store** (`US$ 99/ano` + conflito contratual DRM vs. `GPL-3.0-only`); wrapper Android via GitHub Releases/F-Droid apenas como opcional pós-1.0.0.
- **Contorno Definitivo de Chrome LNA (`142–157`) & Safari iOS Mixed Content:**
  - Na **LAN (`1–3 ms`, zero nuvem):** `nexo-daemon` anuncia seus IPs reais `192.168.x.y:porta` como candidatos `host` no SDP; o Safari iOS dispara STUN Binding UDP direto (sem `getUserMedia()`, sem Mixed Content, sem CA autoassinada) e a pilha ICE do daemon sintetiza candidato **`peer-reflexive (prflx`, RFC 8445 §7.3.1.3)** fechando DTLS + SCTP na LAN.
  - **Fora de casa (`0` escritas D1 / `0` escritas DO SQLite):** classe dedicada **`SignalRoomDO`** no Cloudflare Durable Objects Free usando **WebSocket Hibernation `20:1`** + `ws.serializeAttachment()` (`~120 B <= 2 KiB`) + `setWebSocketAutoResponse("ping", "pong")`, fechando o WS assim que o `RTCDataChannel` abre (10% da cota = `4.348` handshakes/dia; 90% preservados para **A Vila**).
  - **STUN/TURN:** `stun.cloudflare.com:3478` (ilimitado) → **Cloudflare Realtime TURN** (`1.000 GB/mês` grátis) com **disjuntor obrigatório em `850 GB`** contabilizado via 1 incremento atômico por sessão no Upstash Redis Free (`500k cmds/mês`) → fallback automático para **Metered Open Relay** (`20 GB/mês`, sem cartão).

### 4.2 Web Push E2EE Confiável (iOS `16.4–26.5` & Android, `0` Escritas D1)
- `PushSubscription` armazenado **exclusivamente** no cofre local do `nexo-daemon` (e replicado à frota via `drive.appdata`/`approot` E2EE). Cada frota gera seu par **VAPID P-256** (`sub:` lido dinamicamente do domínio oficial de produção em `endpoints.json` ECDSA — nunca `localhost`).
- **Envio & Relay Seguro:** disparo HTTP/2 direto do PC para APNs/FCM; fallback via **Worker Relay Stateless em `SubtleCrypto`** estritamente travado por allowlist de hosts oficiais (`web.push.apple.com`, `fcm.googleapis.com`, `updates.push.services.mozilla.com`, `wns2-*.notify.windows.com`), autenticação/rate-limit Upstash, teto `<= 4.096 B` e zero logs de endpoint.
- **Envelope E2EE Duplo:** `XChaCha20-Poly1305` (nonce 192 b) + `RFC 8291 (aes128gcm)` = **`3.948 B`** úteis binários.
- **Regras Obrigatórias iOS (`16.4–26.5`):** manifest `"display": "standalone"`; `showNotification()` em **100%** dos pushes (com fallback em erro de decifragem — evita revogação por 3 falhas e cumpre a checagem de **500 ms** do `webpushd` no iOS 26.5); remover assinatura apenas em HTTP `404`/`410`; **Modo iOS Alta Confiabilidade** (`web_push: 8030` Declarative Push) opcional e permitido **exclusivamente** em envio direto PC → APNs (onde RFC 8291 já garante E2EE).

---

## 5. Criptografia Unificada & Frota Pessoal Multi-PC ("Conselho Pessoal")

- **Raiz da Frota:** frase-semente de 24 palavras (PR 17.3) → Argon2id → `K_fleet_root` → par Ed25519 `SK_fleet/PK_fleet` (emite `DeviceCert`), `RendezvousSecret` (`RoomID = BLAKE3("nexo-sig-v1|" || RendezvousSecret || fleet_epoch)`) e `FleetEpochPSK` (`256 bits`).
- **Pareamento QR (`~150–210 B`, TTL `120 s`, uso único):** **`Noise_XXpsk3_25519_ChaChaPoly_BLAKE2s`** com `prologue = "nexo-v1" || fp_init || fp_resp` (vincula fingerprints DTLS contra MitM na sinalização) + confirmação visual **SAS** (`6 dígitos + 4 símbolos`) no desktop antes de gravar `DeviceCert`.
- **Reconexão 1-RTT & P2P Multi-PC (Conselho Pessoal):** **`Noise_IKpsk2_25519_ChaChaPoly_BLAKE2s`** (`Rekey()` a cada `120 s` / `2²⁰ msgs` / `1 GB`; novo handshake efêmero a cada `15 min` ou troca Wi-Fi↔5G). Pacotes assíncronos (Web Push, beacons LAN, deltas CRDT em `drive.appdata`/`approot`) usam **`XChaCha20-Poly1305`** com nonces aleatórios de `192 bits`.
- **Revogação Instantânea (`< 1 s`, `0` escritas D1):** revogar um dispositivo derruba o túnel, apaga a assinatura Push local, incrementa `fleet_epoch` derivando nova `FleetEpochPSK` e novo `RoomID` cego, e propaga `Tombstone` assinado por `SK_fleet` aos demais PCs da frota via P2P e `drive.appdata`/`approot`.

---

## 6. PoCs Adicionais Obrigatórios (`PoC 8`, `PoC 9` e `PoC 11`, 1 Dia Cada)

- **PoC 8 — Voz Local Modular + Evicção `< 1 s` (`Dia 8`):** medir em CPU x86-64 AVX2 (sem AVX-512) latência pós-fala e RSS de `Parakeet-TDT-0.6B-v3 INT8` (`pt-BR`), `Moonshine v2 Small` (`en`), `Zipformer` (`ko`), `Kokoro-82M fp16` vs. quantização mista e **`MeloTTS-ko` ONNX** sob `nexo-speech-worker` em Job Object/cgroup v2. **Gate:** pós-fala `< 500 ms`; devolução de 100% da RAM/NPU `< 1 s` ao focar jogo; `0 MB` VRAM dGPU; microfone fechado em idle (headset BT mantém A2DP).
- **PoC 9 — Companion PWA WebRTC LAN `prflx` + Noise + Web Push iOS 26.5 (`Dia 9`):** validar em iPhone real (Safari iOS 18–26) + Android Chrome 147+: conexão LAN `1–3 ms` via candidato `host` do daemon + `prflx` sem `getUserMedia()`, handshake `Noise_XXpsk3` + SAS + troca `SignalRoomDO` (`0` escritas SQLite/D1) e entrega Web Push E2EE passando na verificação `500 ms` do `webpushd`.
- **PoC 11 — Verificador Simbólico + Cirurgia Causal Float64 + Bancada UX Sub-Pixel (`Dia 11`):** validar em CI + desktop Win11 `25H2/26H2` e Linux Wayland: (a) paridade Rust (`nexo-daemon`) vs. JS (`verifier.cjs`) em `< 5 ms` com fuzzing sobre os **3 bugs auditados** (regex sem falso positivo `"probe"/"number"`, DCC multi-ação via `Map<capId, number>`, guarda `r <= z` anti-`NaN` no e-processo Wang 2026); (b) estabilidade numérica BOCPD `Float64` log-space em `10.000` passos + preservação do DAG sob `VIRTUAL_DRIFT_REWEIGHT` e restauração via `causal_regimes`; (c) Playwright Electron em DPR `{1.0, 1.25, 1.5, 1.75, 2.25}` + Sharp-Bilinear na Vila, CDP `0 fps` estático (`ΔLayoutCount === 0`, `rAF === 0`), auditoria APCA-W3 + Machado em RGB linear, busca fuzzy 10 idiomas `< 2 ms` em 1.000 comandos (`isComposing` protegido) e `AudioContext.suspend()` em `1,5 s`.
