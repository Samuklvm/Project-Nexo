# 02 — Experiência de Produto, Camadas, Jarvis por Voz Local & Companion Mobile E2EE (`ADR-002` / `ADR-003`)

**Status:** 🟡 Parcialmente Formulado — **Seções 3, 4 e 5 fechadas (`DR-D`)**; **Seções 1 e 2 aguardam `DR-C`**  
**Bases de Evidência:** [`pesquisa/DR-A-shell-runtime-zero-overhead.md`](./pesquisa/DR-A-shell-runtime-zero-overhead.md) · [`pesquisa/DR-D-voz-local-e-companion-e2ee.md`](./pesquisa/DR-D-voz-local-e-companion-e2ee.md) · `DR-C` *(pendente)*  
**Invariantes Preservados:** Filosofia *Around-the-Apps*, 5 Fronteiras Rígidas, custo `US$ 0,00/mês` (`0` escritas D1), Dualidade `studio`/`scenic`, **A Vila** 100% intacta, 10 idiomas (`pt-BR, en, es, fr, de, it, ja, ko, zh-CN, ru`), `GPL-3.0-only`, módulos `150–350 L` (teto `450 L`).

---

## 1. *Aha! Moment* (`< 30 s`), 3 Camadas de Profundidade & Verificação Cognitiva *(⏳ Aguardando `DR-C`)*

> **Ganchos já validados pelo `ADR-001` (`DR-A`):** a sonda inicial de `< 30 s` roda 100% em usuário padrão (sem UAC / sem login) combinando EDID (`SetupDiOpenDevRegKey`), `GET_ADVANCED_COLOR_INFO_2` (tipo `15`), `IcmpSendEcho2Ex`, `HKCU\StartupApproved\Run`, detecção `.vhdx`, `IOCTL_STORAGE_QUERY_PROPERTY(dwDesiredAccess=0)` em NVMe `stornvme.sys` e `EvtQuery` (`Microsoft-Windows-Kernel-Power` `506/507/566`) + `CallNtPowerInformation`. O Radar Wi-Fi (`WlanGetNetworkBssList`) **nunca** dispara automaticamente sem clique explícito do usuário (`AppCapability("wiFiControl")`).
>
> *Pendente de consolidação após `DR-C`:* Verificador Simbólico Determinístico (`< 5 ms`, `< 350 L`) entre Cortex/MOBO e Broker, Cirurgia de Grafo Causal em mudanças de regime, diretrizes anti-scareware, morfologia das 3 Camadas (*Essencial / Entusiasta / Forense*), Explainability em 3 zooms e Slider de Pareto 4D.

## 2. Acabamento Sub-Pixel, Acessibilidade, Som Procedural & A Vila *(⏳ Aguardando `DR-C`)*

> *Pendente de consolidação após `DR-C`:* DPI fracionário (`125%–225%`) em Wayland/Windows, taxa adaptativa `0 fps → 240 Hz`, daltonismo em `oklch()`, Command Palette `Ctrl+K` fuzzy CJK/Cirílico/Latim e síntese sonora procedural Web Audio (`0 KB`). **A Vila (*Stardew Valley*)** permanece integralmente preservada no desktop e acessível pelo Companion Mobile (Seção 4).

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

## 6. PoCs Adicionais Obrigatórios (`PoC 8` e `PoC 9`, 1 Dia Cada)

- **PoC 8 — Voz Local Modular + Evicção `< 1 s` (`Dia 8`):** medir em CPU x86-64 AVX2 (sem AVX-512) latência pós-fala e RSS de `Parakeet-TDT-0.6B-v3 INT8` (`pt-BR`), `Moonshine v2 Small` (`en`), `Zipformer` (`ko`), `Kokoro-82M fp16` vs. quantização mista e **`MeloTTS-ko` ONNX** sob `nexo-speech-worker` em Job Object/cgroup v2. **Gate:** pós-fala `< 500 ms`; devolução de 100% da RAM/NPU `< 1 s` ao focar jogo; `0 MB` VRAM dGPU; microfone fechado em idle (headset BT mantém A2DP).
- **PoC 9 — Companion PWA WebRTC LAN `prflx` + Noise + Web Push iOS 26.5 (`Dia 9`):** validar em iPhone real (Safari iOS 18–26) + Android Chrome 147+: conexão LAN `1–3 ms` via candidato `host` do daemon + `prflx` sem `getUserMedia()`, handshake `Noise_XXpsk3` + SAS + troca `SignalRoomDO` (`0` escritas SQLite/D1) e entrega Web Push E2EE passando na verificação `500 ms` do `webpushd`.
