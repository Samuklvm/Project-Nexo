# DR-D — Relatório Consolidado & Auditoria Crítica (Jarvis por Voz Local, Companion Mobile E2EE & Frota Multi-PC)

**Origem:** Gemini Deep Research (`Voz_Local_e_Companion_E2EE.pdf`, 42 págs., 197 referências verificadas)  
**Data:** 15/12/2026  
**Auditado por:** Antigravity (Arquiteto de Formulação)  
**Alimenta:** [`../02-experiencia-produto-e-camadas.md`](../02-experiencia-produto-e-camadas.md)

---

## 1. Vereditos Executivos Verificados (2025–2026)

### 1.1 Jarvis por Voz 100% Local (`< 500 ms` pós-fala em CPU AVX2, 10 idiomas, `GPL-3.0-only`)
- **Nenhum modelo monolítico fecha 10/10 idiomas sob `< 500 ms` em CPU AVX2 (sem AVX-512) + conformidade `GPL-3.0-only`.**
- **Runtime único padronizado:** processo filho descartável **`nexo-speech-worker`** em C++ (`Silero VAD v6.2.1` + `sherpa-onnx` Apache-2.0 / ONNX Runtime MIT, zero Python), habilitando delegação futura aos Execution Providers assinados do **Windows ML 2.0/2.1** (OpenVINO EP / VitisAI EP / QNN EP; DirectML tornou-se legado) sem manter múltiplos motores.
- **Stack Modular de STT (download sob demanda apenas do idioma ativo, orçamento total pós-soltura PTT `< 500 ms`):**
  - `pt-BR, fr, it, ru` (+ bloco europeu unificado opcional): **`sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8`** (`~640 MB`, pesos externos **CC-BY-4.0** fixados no commit da Hugging Face, ~30× RT em i7 AVX2 → `~246 ms` para comando de 3 s; FLEURS `pt` 4,76% WER). Obriga normalização de ganho (`k2-fsa/sherpa-onnx#4024`) e corte por silêncio `<= 15–20 s`.
  - `en, es, de, ja`: **`Moonshine v2 Small Streaming`** (`~123 MB`, **MIT**, `~261 ms` pós-fala; `Medium 245 MB` opcional em `en`). Opção `Qwen3-ASR-0.6B INT8` (`~940 MB`, Apache-2.0, ~12× RT CPU) para `ja` (CER 17,2% no Moonshine Small) ou *code-switching* intenso.
  - `ko, zh-CN`: **`sherpa-onnx-streaming-zipformer-korean-2024-06-16`** (`~132 MB`, Apache-2.0, `~191 ms`) e **`sherpa-onnx-streaming-zipformer-zh-int8-2025-06-30`** (Apache-2.0).
  - *Nota crítica sobre Moonshine v2:* tabela oficial (`docs/models/available-models.md`) **não tem STT para `pt-BR`, `fr`, `it` ou `ru`**, e `ko` é apenas legado não-streaming sob *Moonshine Community License* (teto comercial US$ 1M — incompatível com `GPL-3.0-only`).
- **Stack Modular de TTS (CPU-nativo, 10/10 idiomas sob `GPL-3.0-only`):**
  - `pt-BR, en, es, fr, it, ja, zh-CN`: **`Kokoro-82M ONNX`** (Apache-2.0 + `espeak-ng` GPL-3.0 + `pyopenjtalk` MIT/BSD; preferir **`fp16 169 MB`** ou quantização mista validada por escuta — AWS Labs FastThaiG2P mostrou degradação de camadas AdaIN sob INT8 dinâmico ingênuo; segmentar saída LLM em cláusulas de `25–200 tokens`).
  - `de, ru` (+ modo econômico `< 8 GB RAM`): **`OHF-Voice/piper1-gpl v1.9.1`** (GPL-3.0-or-later; `rhasspy/piper` foi arquivado em 06/10/2025) usando **exclusivamente** vozes auditadas de `COMMERCIAL_USE.md` (`de_DE-thorsten-medium` CC0, `ru_RU-denis-medium` CC0, `pt_BR-cadu/faber-medium`, `zh_CN-chaowen-medium`).
  - `ko`: **`MeloTTS-Korean`** exportado via `scripts/melo-tts` do `sherpa-onnx` (MIT; sujeito a benchmark interno de RSS/RTF no PoC 8).
- **Lista de Veto Jurídico/Técnico Permanente:** `SenseVoice-Small` (FunASR License v1.1 §4.2 revogação por crítica e §6 revisão unilateral), `Supertonic 3` (OpenRAIL-M + arquivado em 23/07/2026), `TEN VAD` (restrição anti-concorrência Agora), `Moonshine legado non-streaming` (Community License), `Orpheus-3B` em CPU (`RTF 10,35×`), `Qwen3-TTS-0.6B` como padrão CPU (`RTF 3–5×`, apenas pacote opcional GPU-Pro fora de jogos), `Vosk Small` (WER `68,9%` CORAA pt), e vozes Piper não-comerciais/desconhecidas (`ru_RU-irina-medium`, `zh_CN-huayan-medium`, `ja_JP-hi_fi_captain`, `ko_KR-kss-medium` CC-BY-NC-SA).
- **Captura, Anti-Cheat & `keep_alive: 0` (`< 1 s`):**
  - **WASAPI** exclusivamente `AUDCLNT_SHAREMODE_SHARED` (*event-driven*; aborta graciosamente em `AUDCLNT_E_DEVICE_IN_USE`); **PipeWire** `PW_KEY_MEDIA_ROLE="Communication"` sem exclusividade; abertura preguiçosa apenas entre `key-down` e `key-up + 80 ms` (impede headsets Bluetooth de cair de A2DP para HFP/HSP).
  - **Banir `WH_KEYBOARD_LL`, `WH_MOUSE_LL`, DLL injection e `SendInput`:** usar `RegisterHotKey` (desarmando `RIDEV_INPUTSINK` sob anti-cheat kernel) e no Wayland `org.freedesktop.portal.GlobalShortcuts`.
  - **Fix físico de vazamento de arena ONNX Runtime (`#11801`, `#12207`, `#25996`, ~517 MB retidos):** isolar STT/TTS em processo filho **`nexo-speech-worker`** sob **Windows Job Object / Linux cgroup v2** (0 MB VRAM dGPU); ao entrar jogo/render ou expirar `keep_alive: 0`, encerramento limpo em `<= 150 ms` ou kill do Job Object devolvendo 100% da RAM/NPU em `< 1 s`.

### 1.2 Companion Mobile E2EE & Frota Multi-PC ("Conselho Pessoal") a `US$ 0,00/mês`
- **Bloqueios reais de LAN em PWAs (2025–2026):** Chrome Android 142–157 substituiu PNA por **Local Network Access (LNA)** (estendido a WebSocket/WebTransport no Chrome 147), e Safari iOS 18–26 bloqueia Mixed Content e certificados autoassinados.
- **Veredito PWA vs. Tauri Mobile:** **PWA HTTPS oficial único** (Cloudflare Pages Free, banda ilimitada, `US$ 0,00/ano`, 100% compatível com `GPL-3.0-only`) sobre **WebRTC `RTCDataChannel` unificado**. **Tauri v2 iOS via App Store descartado** (`US$ 99/ano` + incompatibilidade legal entre DRM/termos da App Store e `GPL-3.0-only`); wrapper Tauri v2 Android via GitHub Releases/F-Droid apenas como opcional pós-1.0.0.
- **Descoberta LAN sem `getUserMedia()` nem mDNS falhando no iOS Safari:** `nexo-daemon` (agente nativo) anuncia seus IPs reais `192.168.x.y:porta` como candidatos `host`; o Safari envia STUN Binding UDP direto (isento de Mixed Content/TLS) e a pilha ICE do daemon sintetiza candidato **`peer-reflexive (prflx`, RFC 8445 §7.3.1.3)** fechando DTLS+SCTP na LAN em **`1–3 ms`**!
- **Sinalização Remota & TURN a `US$ 0,00/mês` (`0` escritas D1 / `0` escritas DO SQLite):**
  - **`SignalRoomDO`** (Cloudflare Durable Objects Free com WS Hibernation `20:1`, `ws.serializeAttachment()` `~120 B <= 2 KiB`, `setWebSocketAutoResponse("ping", "pong")`, `0` escritas SQLite — crítico desde cobrança de 07/01/2026). 10% da cota diária (10k req/dia, preservando 90% para **A Vila**) = **4.348 handshakes remotos/dia** (`0,63%` dos `13.000 GB-s/dia`).
  - **STUN:** `stun.cloudflare.com:3478` (ilimitado). **TURN Primário:** Cloudflare Realtime TURN (`1.000 GB/mês` egresso grátis → ~194 mil DAU de controle/MCP ou ~64 mil com 15 min/dia Opus 24 kbps) com **disjuntor em 850 GB** via 1 incremento atômico/sessão no Upstash Redis Free (`500k cmds/mês`), chaveando para **Metered Open Relay** (`20 GB/mês`, sem cartão).
- **Web Push E2EE (`0` escritas D1) + Regras iOS 16.4–26.5:**
  - `PushSubscription` salvo apenas no cofre local do PC (replicado à frota via `drive.appdata`/`approot` E2EE). Par VAPID P-256 gerado por frota; envio direto HTTP/2 do PC para APNs/FCM (ou fallback via **Worker Relay Stateless em `SubtleCrypto`** — nunca `web-push` Node).
  - Dupla cifragem **XChaCha20-Poly1305 (nonce 192 b)** + **RFC 8291 (`aes128gcm`)** = **`3.948 B`** úteis binários (`<= 4.096 B`).
  - **Regras iOS obrigatórias:** `"display": "standalone"` no manifest; `showNotification()` obrigatório em 100% dos eventos (regra das 3 falhas + verificação de **500 ms** do `webpushd` no **iOS 26.5** contra *Sleeping Agent*); remover assinatura só em HTTP `404`/`410`; modo opcional `web_push: 8030` (Declarative Web Push Safari 18.4+) restrito a envio direto PC → APNs (onde RFC 8291 já é E2EE).
- **Criptografia Unificada (Companion + Conselho Pessoal Multi-PC):**
  - Raiz da frase-semente 24 palavras (PR 17.3) via Argon2id → `SK_fleet/PK_fleet` (Ed25519 emitindo `DeviceCert`), `RendezvousSecret` (`RoomID` cego BLAKE3) e `FleetEpochPSK`.
  - Pareamento QR (`~150–210 B`, TTL `120 s`, uso único): **`Noise_XXpsk3_25519_ChaChaPoly_BLAKE2s`** com `prologue = "nexo-v1" || fp_init || fp_resp` (vinculando fingerprints DTLS contra MitM na sinalização) + **SAS visual** (`6 dígitos + 4 símbolos`).
  - Reconexão 1-RTT e P2P Multi-PC: **`Noise_IKpsk2_25519_ChaChaPoly_BLAKE2s`** (`Rekey()` a cada `120 s` / `2²⁰ msgs` / `1 GB`; novo handshake efêmero a cada `15 min` ou troca Wi-Fi↔5G).
  - **Revogação instantânea (`< 1 s`, 0 escritas D1):** incrementa `fleet_epoch` derivando nova `FleetEpochPSK` e novo `RoomID` cego + propaga `Tombstone` assinado por `SK_fleet` via P2P e `drive.appdata`/`approot`.

---

## 2. Auditoria Crítica do Antigravity (6 Correções/Guardrails Vinculantes)

| # | Achado no Relatório `DR-D` | Conflito / Risco Detectado | Decisão Corretiva Vinculante |
| :-: | :--- | :--- | :--- |
| **1** | Exemplo *"encerrar processo pesado"* no Nível 2 da Matriz de Risco por Voz (p. 18) | **Viola Fronteira Rígida #3** (zero fechamento forçado de aplicativos com trabalho aberto). | **VETADO.** Remover qualquer ação de encerramento de processo da voz. Nível 2 por voz restringe-se a ajustes reversíveis *around-the-apps* (trocar ponto Pareto, pausar otimização, iniciar benchmark/calibração ou rebaixamento reversível P9). |
| **2** | Exemplo hardcoded `sub: "https://nexo.app"` no JWT VAPID (p. 23) | Domínio ilustrativo; pode não pertencer ao projeto. | Ler `sub` dinamicamente do domínio oficial de produção configurado em `config/server.json` / `endpoints.json` ECDSA (nunca `localhost`, que falha com `403 BadJwtToken` na Apple). |
| **3** | Worker Relay Stateless encaminhando Web Push (p. 23) | Sem allowlist rígida, um relay HTTP stateless vira vetor de **SSRF / open-relay abuse**. | Restringir destino estritamente aos domínios oficiais APNs/FCM/Mozilla/WNS, exigir token assinado/rate-limit Upstash, limitar corpo a `<= 4.096 B` e proibir log de endpoints/headers. |
| **4** | Referências a `jarvis-host/AudioHost.cs` e `cortex.cjs` como hospedeiros do PTT | Conforme **ADR-001**, `nexo-ui` (Electron) morre na bandeja (`0 MB`). | **`nexo-daemon` (Rust)** detém `RegisterHotKey` / Portal `GlobalShortcuts`, gate anti-cheat e o Job Object/cgroup do **`nexo-speech-worker`** — permitindo usar Jarvis por voz mesmo com Electron fechado! |
| **5** | Pesos STT/TTS (`123–640 MB`) vs. Cloudflare R2/Pages | Pages tem teto `25 MiB`; R2 cobra excedente se houver cartão cadastrado. | Proibido hospedar pesos STT/TTS no Pages ou R2. Distribuir exclusivamente via **GitHub Releases / Hugging Face CDN** (commit/hash BLAKE3+SHA-256 fixado no manifesto). |
| **6** | Lacuna empírica declarada em `MeloTTS-ko` e `Kokoro fp16` + iOS Safari `prflx` / iOS 26.5 | Métricas de `MeloTTS-ko` ONNX não têm benchmark independente publicado; comportamento `prflx` e `webpushd 500 ms` variam por roteador/iOS. | Adicionar **PoC 8** (benchmark CPU AVX2 de `Parakeet`/`Moonshine`/`Zipformer`/`Kokoro fp16`/`MeloTTS-ko` + evicção Job Object `< 1 s`) e **PoC 9** (iOS Safari real `host/prflx` + `Noise_XXpsk3` + Web Push `500 ms`). |

---

## 3. Fontes-Chave Verificadas no Relatório Original
- STT & Licenças: `arxiv.org/html/2602.12241v1` (Moonshine v2), `moonshine-ai/moonshine/docs/models/available-models.md`, `nvidia/parakeet-tdt-0.6b-v3` (Hugging Face CC-BY-4.0), `k2-fsa/sherpa-onnx` (`pretrained_models`), `modelscope/FunASR#3715`, `wavekat/wavekat-vad`, `microsoft/onnxruntime#25996`, AMD Ryzen AI 1.9.0, WinML 2.0/2.1.
- TTS & Licenças: `OHF-Voice/piper1-gpl/docs/COMMERCIAL_USE.md`, `hexgrad/Kokoro-82M/VOICES.md`, `awslabs/FastThaiG2P`, `kyutai-labs/pocket-tts`, `QwenLM/Qwen3-TTS`, Picovoice On-Device TTS 2026.
- Rede, PWA, Push & Cripto: Chrome Enterprise 145–152 (Local Network Access), `openpwa.net/reference/capabilities/local-network-access/`, `draft-ietf-mmusic-mdns-ice-candidates-02`, RFC 8445 (`prflx`), RFC 8291/8292, `bountyy.fi/blog/sleeping-agent-web-push` (iOS 26.5 `webpushd`), Cloudflare Durable Objects & Realtime TURN Pricing 2026, Metered Open Relay, Noise Protocol (`XXpsk3`/`IKpsk2`).
