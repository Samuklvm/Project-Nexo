# 00 — Plano Mestre Vivo do Nexo Horyzon 1.0.0 (`rev. 0.1`)

> [!NOTE]
> **DOCUMENTO VIVO (NÃO DEFINITIVO):** este plano consolida a **etapa atual** da formulação arquitetural do **Nexo Horyzon 1.0.0** a partir dos `5/5` relatórios auditados do Gemini Deep Research (`DR-A` a `DR-E`, 267 págs., 966 fontes verificadas). **Nenhuma decisão aqui é imutável:** o documento será continuamente refinado, expandido e atualizado entre **Samuel** e **Antigravity** (com suporte do **Gemini Deep Research**) durante todo o ciclo em que o **Claude Code** executa e lança a linha congelada `v6.1` (`v0.11.17` → `v0.11.26`).

**Versão do Plano:** `rev. 0.1` (15/12/2026)  
**Base Assumida:** `v0.11.26` concluída e estável (694 itens / 55 PRs da `v6.1`, 100% isolada desta pasta)  
**Alvos de SO:** Windows 11 **`25H2` / `26H2`** (compatibilidade `24H2` Enterprise/LTSC e Win10 no Modo Portátil) + Linux kernel **`6.8–6.12+`** (`Ubuntu`, `Fedora`, `Arch` — X11 e Wayland)  
**Invariantes Inegociáveis:** Filosofia *Around-the-Apps*, 5 Fronteiras Rígidas, orçamento **`US$ 0,00/mês`** (zero cartão de crédito, `0` escritas extras no D1), `GPL-3.0-only`, Dualidade `studio`/`scenic`, **A Vila** 100% intacta, 10 idiomas (`pt-BR` fonte única) e módulos `150–350 L` (teto `450 L`).

---

## 1. Arquitetura Unificada End-to-End (Topologia de 5 Processos + Workers Efêmeros)

```text
[Nexo.PrivilegeHost (Win S0) / nexo-helper (Linux Polkit)]  ← 16 verbos tipados allowlisted (12 v7 + 4 RO DR-B; ausente no Portátil)
        ▲ Named Pipe (SDDL + Logon SID + HMAC) / Unix Socket (SO_PEERCRED)
        ▼
[nexo-daemon (Rust — 24/7 na bandeja, 7–12 MB RAM, < 0,1% CPU, EcoQoS/C6-C10, Escritor Único SQLite)]
  ├─ Cognição & Proteção: Verificador Simbólico (< 5 ms, Petri 1-Safe + Horn-SAT + Rollback DAG/DCC + CTL + Student-t CVaR + E-Processo)
  ├─ Física & Causalidade: Cirurgia Causal (GDRC + 2-Wasserstein + BOCPD Float64 + causal_regimes) + RC-RLS 2ª ordem (2 Hz, 4 camadas fail-closed)
  ├─ Superfície Nativa: Overlay DirectComposition (MPO-safe) + WGC Cross-GPU + Skeleton Win32/D2D (< 15 ms) + Sondas Zero-Admin (< 30 s)
  ├─ Conectividade & Segurança: Companion PWA WebRTC (LAN host/prflx + SignalRoomDO + Noise XXpsk3/IKpsk2 + Push E2EE) + sigstore-verify + Inspetor Rust
  │
  ├─ MMF Seqlock (320 B + Anel 64 KiB) ──► [nexo-ui (Electron-on-Demand — 0 MB fechado em 30 s)]
  │                                          (RAGE Zero-GC MessagePort → SAB · 3 Camadas · Pareto 4D · 0 fps→240 Hz · A Vila Sharp-Bilinear · viz iframe null)
  ├─ Stdio NDJSON (query_only=ON) ───────► [cortex-worker (--nexo-cortex-worker ASAR · runAsNode=FALSE · 0 MB ocioso)]
  ├─ Stdin/Stdout binário ───────────────► [nexo-embed (Rust ort int8 256d · 0 MB ocioso)]
  ├─ Job Object / cgroup v2 (< 1 s) ─────► [nexo-speech-worker (Silero VAD v6.2.1 + sherpa-onnx 10 idiomas < 500 ms · 0 MB ocioso)]
  └─ Job Object / cgroup v2 (preguiçoso) ► [nexo-sdk-worker (wasmtime 48 LTS + quickjs-ng · 16 MiB · 20 ms Fuel+Epoch · 0 MB ocioso)]
```

---

## 2. Mapa Consolidado dos 8 ADRs (Etapa Atual — `5/5` Relatórios Auditados)

| ADR | Domínio | Decisão Vigente (`rev. 0.1`) | Especificação |
| :---: | :--- | :--- | :--- |
| **`ADR-001`** | Shell, Runtime & Portátil | **GO:** `nexo-daemon` Rust (`7–12 MB`) + `Electron-on-Demand` (destruído em 30 s); **NO-GO:** Tauri v2 único. RAGE delta `MessagePort` → SAB; Overlay DComp/WGC; Zero Perturbação `C6/C10`; Modo Portátil SQLite `>= 3.51.3` Perfil A (`DELETE`, `EXTRA`, `mmap=0`); `runAsNode: false` preservado. | [`01-arquitetura-shell-e-runtime.md`](./01-arquitetura-shell-e-runtime.md) |
| **`ADR-002`** | Jarvis por Voz Local | `nexo-speech-worker` em Job Object/cgroup v2 (evicção `< 1 s`, `0 MB` VRAM dGPU); `Silero VAD v6.2.1` + roteamento modular `sherpa-onnx` 10/10 idiomas (`Parakeet-TDT`, `Moonshine v2`, `Zipformer`, `Kokoro-82M fp16`, `piper1-gpl`, `MeloTTS-ko`) `< 500 ms` CPU; WASAPI shared/PipeWire sem hooks LL; Matriz de Confirmação 4 níveis. | [`02-experiencia-produto-e-camadas.md`](./02-experiencia-produto-e-camadas.md) |
| **`ADR-003`** | Companion Mobile E2EE | PWA HTTPS oficial (**Cloudflare Pages Free**) sobre WebRTC `RTCDataChannel` (LAN `1–3 ms` via `host`/`prflx` sem `getUserMedia()`; remoto via `SignalRoomDO` `0` escritas D1/SQLite + TURN disjuntor `850 GB` → Metered); Web Push E2EE iOS `26.5` (`500 ms` rule); `Noise_XXpsk3` (QR+SAS) / `Noise_IKpsk2` (1-RTT) + Conselho Pessoal Multi-PC + **A Vila** no celular. | [`02-experiencia-produto-e-camadas.md`](./02-experiencia-produto-e-camadas.md) |
| **`ADR-004`** | Física, Topologia & Termodinâmica | **9 inclusões 1.0.0** (`1.1` MPO, `2.1` PCIe Anti-ASPM, `2.2` RAM SMBIOS+SPD *one-shot*, `2.3` ReBAR `0%` FP, `2.4` M.2/USB, `3.1a` Bateria SoH/$R_{\text{int}}$, `3.2` USB-PD, `4.1` RC-RLS 2ª ordem 4 camadas fail-closed, `4.2` Acústica `ECMA-418-1` PR+TNR diferencial & Notches); **2 adiamentos 1.1** (`1.2` USB 8 kHz/LFC, `3.3` Handhelds OEM); **2 descartes permanentes** (`3.1b` inchaço bateria, `ECMA-418-2`). Total Broker: **`16` verbos**. | [`04-roadmap-horyzon-1-0-0.md`](./04-roadmap-horyzon-1-0-0.md) |
| **`ADR-005`** | Cognição Formal & Cirurgia Causal | **Verificador Simbólico Determinístico** no `nexo-daemon` Rust (`< 5 ms`, Petri 1-Safe, Horn-SAT Dowling–Gallier, Rollback DAG Kahn + DCC `Map<capId, number>`, CTL + `recoveryAuthToken`, Student-$t$ $\nu=4$ CVaR + HE-CV-UCB + e-processo Wang 2026 sem `NaN`) + **Cirurgia Causal Online** (GDRC + 2-Wasserstein + BOCPD `Float64` log-space + tabela `causal_regimes` + PCMCI+ no Markov Blanket). | [`02-experiencia-produto-e-camadas.md`](./02-experiencia-produto-e-camadas.md) |
| **`ADR-006`** | UX, Anti-Scareware & Acabamento Sub-Pixel | Coreografia *Aha! Moment* `< 30 s` 100% Zero-Admin (`DR-A` + `DR-B`); Estatuto Anti-Scareware em CI (`check-anti-scareware.cjs`); 3 Camadas (`ClaimEnvelope`/`DepthSlot`); Slider Pareto 4D (`MoSH-Sparse` + `PAVED`/`Active-MoSH`); DPI `{1.0..2.25}` (`device-pixel-content-box`, Sharp-Bilinear na Vila); `0 fps → 240 Hz` zero-dGPU wake; contraste perceptual (CI fora de banda) + Machado 2009 + Chartability; `Ctrl+K` fuzzy 10 idiomas `< 2 ms`; Web Audio procedural `0 KB`. | [`02-experiencia-produto-e-camadas.md`](./02-experiencia-produto-e-camadas.md) |
| **`ADR-007`** | SDK Comunitário & Galeria a `US$ 0` | `quickjs-ng` WASM (compilado só no CI) sobre `wasmtime 48 LTS` preguiçoso (`16 MiB`, `20 ms` Fuel+Epoch, clocks constantes, Capability Tokens read-only); `theme` JSON `@layer`/`@scope`; `viz` iframe `null` + `CSP none` + `MessagePort` + Canvas 2D em `studio`; Galeria em **Cloudflare Pages Free + GitHub Releases/jsDelivr** (**R2 descartado**); `BLAKE3` + `Ed25519`/`Minisign` + **TUF `tough`** 4 papéis; `apca-w3` banido do binário `GPL-3.0-only`. | [`03-sdk-comunitario-e-supply-chain.md`](./03-sdk-comunitario-e-supply-chain.md) |
| **`ADR-008`** | Supply Chain, Auto-Auditoria & HIL/Chaos | SBOM `CycloneDX 1.6` (`-t asar` incluído) + `SPDX 3.0.1` (**Trivy banido** → `grype` + `OSV-Scanner v2`); **SLSA Build Level 3** via `actions/attest@v4` em `reusable-release.yml` + verificação 2 estágios offline (`sigstore-verify` + `verifysign`/BlockMap/GPG); Reprodutibilidade Bit-for-Bit (double-build Linux+Win + *Payload Strip* `osslsigncode`); Inspetor Interno unificado (Rust+Node+WebView) + Bundle Autópsia 3 estágios; HIL Híbrido blindado + **28 Chaos Tests (`#1–#28`)**. | [`03-sdk-comunitario-e-supply-chain.md`](./03-sdk-comunitario-e-supply-chain.md) |

> **Ajuste Transversal Consolidado (`P12 Arena v2` ↔ `ADR-007`):** pela descoberta de cobrança sem teto e exigência de cartão no Cloudflare R2 (`DR-E`), o atlas estático Brotli `~180 KB` do **Pilar 12 (Arena v2)** — e qualquer ativo estático público do Horyzon — também migra do Cloudflare R2 para **Cloudflare Pages Free + GitHub Releases/jsDelivr** (unificando `100%` da infraestrutura pública em zero-cartão e teto rígido `US$ 0,00/mês`).

---

## 3. Orçamento Consolidado de Recursos & Custo Operacional

| Estado Operacional | RAM Alvo | CPU / GPU / Energia | Custo Nuvem / Escritas D1 |
| :--- | :---: | :--- | :---: |
| **Bandeja Ociosa 24/7** (`nexo-ui` destruído após 30 s) | `7–12 MB` (`nexo-daemon`) | `< 0,05%` CPU · `0` pedidos timer · delta `C6/C10 <= 0,5%` · `0` dGPU | `US$ 0,00` · `0` D1 |
| **Jogo em Foco** (com Overlay DComp opcional) | `7–12 MB` (ou `18–28 MB` c/ overlay) | `Independent Flip` MPO intacto · `nexo-speech-worker` e `viz` suspensos · `0` handles anti-cheat | `US$ 0,00` · `0` D1 |
| **UI Aberta Estática** (`studio` / `scenic`) | `~140–220 MB` (reidrata `<= 450 ms`) | **`0 fps` estático** (`rAF` cancelado após `300 ms`) · `0` acordar dGPU (`studio` sem WebGL) | `US$ 0,00` · `0` D1 |
| **UI em Ação / A Vila** (`60–240 Hz`) | RAGE SAB `1,25 MiB` (delta `4–16 KiB`) | `p99 IPC < 0,5 ms` · `0` pausas major GC · Sharp-Bilinear em DPI fracionário | `US$ 0,00` · `0` D1 *(DO Free)* |
| **Voz Local / SDK Ativo** (sob demanda) | Pico isolado em Job Object/cgroup v2 | Evicção 100% RAM `< 1 s` (voz) · hard-stop `20 ms` / `16 MiB` (pack WASI) | `US$ 0,00` · `0` D1 |
| **Modo Portátil** (pendrive `FAT32`/`exFAT`) | Zero escrita no Registro/`%AppData%` | SQLite `>= 3.51.3` Perfil A (`DELETE`, `EXTRA`, `mmap=0`) · 100% Zero-Admin | `US$ 0,00` · `0` D1 |

---

## 4. Backlog Vivo de Aprofundamento — Onda 2 (Fronteiras Candidatas para Evoluir o Plano)

Estes **10 temas ainda não foram aprofundados** na Onda 1 (`DR-A` a `DR-E`) e representam o próximo salto de qualidade de produto, engenharia e sustentabilidade enquanto o `v6.1` avança:

| ID | Frente de Aprofundamento (Onda 2) | Problema Real que Resolve / Salto para o App | Prioridade Sugerida |
| :---: | :--- | :--- | :---: |
| **`W2-1`** | **Ponte Viva Hardware ↔ A Vila & Economia Extrema de Durable Objects** | Conectar estado físico real do PC (termos, saúde, conquistas) à simulação viva da **Vila** (*Stardew Valley*) com `0 fps` minimizada, zero despertar de dGPU, sincronização CRDT no PWA Mobile e blindagem da cota DO Free sob crescimento. | 🔥 Alta |
| **`W2-2`** | **Nexo Time-Machine Forense & Cartão "Antes vs. Depois" Comprovável** | Linha do tempo causal imutável unificando CTL do Verificador, updates de Windows/drivers, mudanças de EDID/periféricos e `causal_regimes` — respondendo em 1 clique *"o que mudou desde terça quando o PC estava liso?"* + cartão compartilhável zero-PII. | 🔥 Alta |
| **`W2-3`** | **SLMs Locais `2026–2027` & NPU (Windows ML 2.x / Vulkan) 100% Offline** | Definir qual classe de SLM local (`1B–4B` quantizado + `LLGuidance`) assume o Cortex sem internet/API (modo avião / privacidade máxima) com evicção `< 1 s`, zero disputa de VRAM com jogos e fallback gracioso em CPU AVX2. | 🔥 Alta |
| **`W2-4`** | **Migração Zero-Data-Loss `v0.11.26` → `Horyzon 1.0.0` & Coexistência `v0.11.27`** | Protocolo transacional de migração de `memoria.db`, `.nexoseed`, cofres `safeStorage`, histórico da **Vila** e perfis para o `nexo-daemon` Rust, com rollback automático Boot-Canary (`N → N-1`) e integração limpa com o Nexo Arquivos opcional. | 🔥 Alta |
| **`W2-5`** | **Saúde Preditiva & "Laudo Pericial para Garantia/RMA" (Fronteira #5)** | Correlacionar NVMe SMART + WHEA 17/18/19 + droop PSU ATX 3.1 + divergência RC-RLS (bomba AIO/pasta) + $R_{\text{int}}$ de bateria num **Dossiê Técnico PDF/HTML verificável por hash/Merkle** pronto para garantia ou assistência. | ⚡ Média-Alta |
| **`W2-6`** | **Perfis Contextuais de Vida Real (Além de Jogos)** | Máquina de estados automática: *Bateria/Viagem*, *Reunião Silenciosa* (mic em chamada → teto acústico), *Noturno*, *Maratona de Render/Compilação* (notificação E2EE no celular ao concluir) e *Dock/Multi-Monitor*. | ⚡ Média-Alta |
| **`W2-7`** | **Engenharia de Áudio & Streaming Sem-Stutter (*Around-the-Apps*)** | Diagnóstico/envelopamento seguro para criadores (OBS, CapCut, DAWs, Discord): fila de encoder NVENC/QSV/AMF, XRUNs WASAPI/PipeWire, saturação USB de placa de captura/câmera/mic e isolamento de núcleos sem tocar em configs de apps terceiros. | ⚡ Média |
| **`W2-8`** | **DX do SDK Comunitário (`nexo-sdk` CLI + Bot de Curadoria Solo)** | Tornar criar temas/visualizações/packs irresistível (`nexo-sdk init/dev/test/pack` com telemetria sintética e hot-reload em sandbox real) e automatizar 95% da revisão de PRs na Galeria (preview + contraste + benchmark WASI no comentário do PR). | ⚡ Média |
| **`W2-9`** | **Acessibilidade Avançada, Modo Controle/HTPC & Localização Cultural (10 Idiomas)** | Suporte completo a `forced-colors` (alto contraste SO), `prefers-reduced-motion`, navegação por **gamepad (XInput/SDL)** para TV/HTPC e refinamento cultural/idiomático do tom do Cortex e da Vila nos 10 idiomas. | 💡 Média |
| **`W2-10`** | **Escala Viral a `US$ 0,00/mês` (`1K → 100K+` Usuários) & Distribuição Completa** | Modelagem de estresse sob viralização súbita (Pages, GitHub Releases, jsDelivr, Upstash 500k, TURN `850 GB` → degradação LAN-only), canais extras (`Flatpak/Flathub`, `AUR`, `Scoop`, `.rpm`) e reputação SmartScreen/SignPath sustentável. | ⚡ Média-Alta |

---

## 5. Changelog Vivo

- **`rev. 0.1` (15/12/2026):** Primeira consolidação unificada integrando os `5/5` relatórios auditados (`DR-A` a `DR-E`), os `8 ADRs` (`ADR-001` → `ADR-008`), `16` verbos de Broker, `12` PoCs, `28` Chaos Tests, ajuste transversal `P12 Arena v2` (saída do R2 para Cloudflare Pages Free) e abertura do Backlog Vivo da **Onda 2 (`W2-1` → `W2-10`)**.
