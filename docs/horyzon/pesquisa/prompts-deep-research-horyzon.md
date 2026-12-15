# Nexo Horyzon 1.0.0 — Bateria de Super-Prompts para Gemini Deep Research

**Finalidade:** Extrair engenharia de sistemas, ciência de computação, criptografia, ergonomia de produto e verificação formal **no estado da arte absoluto (2025–2026)** para cada mínimo detalhe do **Nexo Horyzon 1.0.0**, produzindo evidências verificáveis que o **Antigravity** consolidará nos contratos `01`–`04` de `docs/horyzon/`.

**Como usar:**
1. Execute cada Super-Prompt (`DR-A` a `DR-E`) em uma sessão dedicada do **Gemini Deep Research** (evitando diluição por excesso de tópicos num único relatório).
2. Salve o relatório retornado em `docs/horyzon/pesquisa/DR-X-resultado.md` (ex.: `DR-A-shell-runtime-zero-overhead.md`).
3. Envie o relatório ao **Antigravity** para cruzamento crítico, auditoria das 5 Fronteiras Rígidas e fechamento dos contratos definitivos.

---

## Super-Prompt `DR-A` — Shell Sub-Milissegundo, Runtime Zero-Perturbação & Modo Portátil

> **Alimenta:** `01-arquitetura-shell-e-runtime.md` e `02-experiencia-produto-e-camadas.md`

```markdown
Atue como Arquiteto Principal de Sistemas Operacionais, Runtimes Desktop (Rust/Tauri v2/Electron/Win32/Linux) e Engenharia de Performance Sub-Milissegundo.

Estou formulando o **Nexo Horyzon 1.0.0** (evolução do Project-Nexo / Nexo Device Care, GPL-3.0-only, Windows 10/11 24H2–26H2 e Linux kernel 6.8–6.12+ X11/Wayland).
Pressuposto da base atual (v0.11.26 já concluída):
- Broker privilegiado separado: `Nexo.PrivilegeHost` (.NET 10 Sessão 0 via Named Pipe SDDL/HMAC no Windows) e `nexo-helper` (Polkit no Linux). UI roda SEM privilégio Admin (UIPI/Drag&Drop intactos).
- Cérebro cognitivo atual ("Cortex") em JavaScript/Node.js (`node:sqlite` WAL + `sqlite-vec` ONNX 256d int8 + MCP Bus + Pensamento 24/7 em 144 ciclos/dia + QuickJS-WASI).
- Motor de telemetria RAGE Zero-GC (`SharedArrayBuffer` 1,25 MiB a 60 fps / 16,67 ms), Overlay Externo Anti-Cheat Safe, WGC (`display-capture`), `AudioWorklet` FFT, Dualidade Visual (`studio` com `@layer`/`@scope`/`oklch()` + `scenic` com Canvas/WebGL e **A Vila** estilo Stardew Valley).
- Invariantes invioláveis: filosofia *Around-the-Apps* (zero edição em apps de terceiros), zero desativação de Defender/VBS/HVCI/Secure Boot/SAC, zero interferência em anti-cheats (Vanguard/EAC/BattlEye/FACEIT/Ricochet), custo nuvem US$ 0,00/mês, módulos de 150–350 linhas (máx 450).

Faça uma **pesquisa técnica profunda baseada em documentação oficial 2025–2026, issues reais, benchmarks e APIs de SO** para responder com precisão de engenharia cirúrgica (citando versões, nomes exatos de APIs, structs, flags, limitações reais e armadilhas conhecidas):

### 1. Decisão Go/No-Go: Shell Unificado Rust + Tauri v2 vs. Tray Daemon Rust + Electron-on-Demand
1.1 **WebKitGTK 4.1 / 6.0 no Linux (Ubuntu 24.04/26.04, Fedora 41–43, Arch — X11 e Wayland):**
- Qual é o suporte real, bugs abertos e limitações para: CSS `@layer`, `@scope`, `oklch()`, Canvas 2D / WebGL de jogos 2D (A Vila), `AudioWorklet` FFT, escala DPI fracionária (125%–225%) em Wayland, e `SharedArrayBuffer` com COOP/COEP sobre custom protocol (`tauri://`)?
- Existe alguma limitação bloqueante no WebKitGTK com Wayland/NVIDIA (DMABUF/explicit sync) em 2025–2026 que exija mitigações específicas ou inviabilize Tauri v2 como shell único?

1.2 **Transporte Binário Zero-Copy a 60–240 fps (substituindo ou complementando `SharedArrayBuffer`):**
- No Tauri v2, compare benchmarks reais de latência, CPU e GC entre: IPC Raw (`tauri::ipc::Response` / `ArrayBuffer`), Custom Protocol binário, WebSocket loopback, e Shared Memory/MMF — qual caminho sustenta streaming contínuo de 1,25 MiB a 60 fps (16,67 ms) sem travar o compositor?

1.3 **WebView2 no Windows 10/11 (24H2–26H2) & Reidratação `< 300–500 ms`:**
- Ao destruir 100% o `WebviewWindow` na bandeja (ficando em ~7–15 MB no daemon Rust), qual é o tempo real de cold-recreate do WebView2 em SSD e HDD? Quais técnicas legítimas eliminam o "flash branco" (DWM `DwmSetWindowAttribute`, cor nativa da janela, pré-aquecimento seletivo)?
- Como suportar **Modo Portátil** em Windows 10 limpo sem WebView2 Evergreen instalado (comparativo entre Bootstrapper, Fixed Version Runtime e degradação)?

1.4 **Overlay Externo Anti-Cheat Safe + Captura WGC sem Electron:**
- Comparativo técnico de implementar em `windows-rs` (Rust): janela transparente click-through (`WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_NOACTIVATE | WS_EX_TOPMOST`) + captura `Windows.Graphics.Capture` (WGC) cross-GPU + detecção de MPO/DirectFlip sem jamais abrir handle nem injetar em processos de jogos/anti-cheats.

1.5 **Hospedagem do Cortex JS (`src/cortex/*` + `node:sqlite` + ONNX) a `<= 15 MB` na Bandeja:**
- Como orquestrar um cérebro JS/TS existente a partir de um `nexo-daemon` Rust sem gastar 80–120 MB ociosos 24/7? Compare: (a) processo Node.js efêmero despertado a cada ciclo de 10 min e encerrado em seguida; (b) Node SEA / Bun / Deno compile; (c) migrar apenas o loop quente de sensores/watchdogs/heartbeats para Rust mantendo o worker cognitivo JS sob demanda; (d) impacto real de `sqlite-vec` ONNX nesse ciclo.

### 2. Engenharia "Zero Perturbação" (Paradoxo do Observador)
- Quais APIs exatas no Windows 11 24H2–26H2 (`SetProcessInformation` / `PROCESS_POWER_THROTTLING_IGNORE_TIMER_RESOLUTION`, `EcoQoS`, `SetWaitableTimerEx` com tolerância) e Linux 6.8–6.12+ (`timerfd` slack, `PR_SET_TIMERSLACK`, `io_uring`, `cgroups`) garantem que o próprio `nexo-daemon` consuma `< 0,1%` CPU ocioso e **nunca degrade os estados `C6`/`C10` ou a resolução global de timer (`NtQueryTimerResolution`) do PC**?

### 3. Modo Portátil Zero-Trace & SQLite sob Pendrive / Remoção Súbita
- Quais armadilhas reais ocorrem ao rodar **SQLite WAL** em pendrives **FAT32 / exFAT** (falta de `mmap`/locks, `-shm`, corrupção em remoção súbita sem ejetar)? Qual configuração exata (`PRAGMA journal_mode`, `synchronous`, `locking_mode`, `temp_store`) é segura em mídia removível?
- Mapa completo de quais sondas/otimizações dos 12 Pilares funcionam **100% sem privilégio Admin / sem UAC / sem serviço Sessão 0** em Win11 24H2–26H2 e Linux (incluindo EDID no Registro, `GET_ADVANCED_COLOR_INFO_2`, `IcmpSendEcho2Ex`, `WlanGetNetworkBssList` + consentimento de Localização Precisa 24H2+, `StartupApproved\Run`, detecção `.vhdx`, SMART/NVMe, e alternativa sem admin para `powercfg /sleepstudy`).

### Formato Obrigatório de Saída
Entregue: (1) Matriz de Decisão Go/No-Go com critérios numéricos objetivos; (2) Arquitetura recomendada de processos e canais IPC; (3) Tabela de armadilhas críticas 2025–2026 com mitigação exata; (4) Lista de PoCs mínimos (1 dia cada) para validar antes de congelar o contrato.
```

---

## Super-Prompt `DR-B` — Física Profunda de Silício, Cadeia *Click-to-Photon*, Acústica & Energia (Além dos 12 Pilares)

> **Alimenta:** Evolução dos 12 Pilares em `04-roadmap-horyzon-1-0-0.md` e revisão de `horizonte-v7-definitivo.md`

```markdown
Atue como Engenheiro Principal de Kernel Windows/Linux, Microarquitetura de Silício (Intel/AMD/NVIDIA), Gráficos/Display Pipeline e Termodinâmica/Psicoacústica aplicada a PCs, notebooks e handhelds.

No **Nexo Horyzon 1.0.0** (GPL-3.0-only, Windows 11 24H2–26H2 e Linux 6.8–6.12+), já temos pesquisados 12 Pilares (USN/fanotify+VHDX, NVAPI/ADLX/IGCL+EDID, SuperIO/PawnIO PWM+SleepStudy, MTR/Wi-Fi/OpenWrt, Integridade Passiva, Markov+wsb.exe/bwrap, Introspecção powrprof/sysfs, PMU VBS-safe/perf_event_open, Envelopamento I/O/Mem/Banda, PSU ATX 3.1/ΔT/pSLC/C-States, MOBO 4D Pareto, Auto-Higiene+Arena v2 Piecewise).

Regras invioláveis:
- **Around-the-Apps estrito:** NUNCA alterar configs/arquivos/executáveis de apps de terceiros nem injetar DLLs/hooks em jogos ou processos protegidos.
- **5 Fronteiras Rígidas:** zero edição BCD sob BitLocker, zero flash BIOS/EC, zero desativação de Defender/VBS/HVCI/Secure Boot/SAC/Windows Update, zero toque em anti-cheats (Vanguard/EAC/BattlEye/FACEIT/Ricochet), zero fechamento forçado de apps.

Pesquise profundamente (documentação Microsoft Learn, WDK, kernel.org, datasheets PCIe/USB/HDMI/DP/ACPI, papers 2024–2026) as seguintes **frentes avançadas inéditas** para avaliar viabilidade real, APIs exatas, overhead e riscos:

### 1. Auditoria End-to-End *Click-to-Photon* & Quebra Silenciosa de DirectFlip/MPO (Sem Injeção)
- Como detectar passivamente via **ETW (`Microsoft-Windows-DxgKrnl`, `Microsoft-Windows-Dwm-Core`, PresentMon 2.x)** e no Linux (**Wayland `wp_presentation` / DRM-KMS atomic flips / Gamescope**) quando um jogo ou app de vídeo cai silenciosamente de **Independent Flip / Hardware MPO** para **Composed Flip** (+1 a +2 frames de latência) — e identificar qual janela/overlay do sistema está causando a degradação sem injetar nada?
- Como correlacionar deterministicamente **USB HID 8 kHz polling / xHCI IRQ affinity**, picos **DPC/ISR por driver `.sys`**, **XRUNs/glitches de áudio WASAPI/PipeWire** e **VRR/FreeSync/G-Sync LFC micro-stutter** num único grafo temporal de baixa latência?

### 2. Auditoria Profunda de Topologia de Hardware Mal Configurado (Zero-Admin / Broker Read-Only)
Quais APIs oficiais e estáveis (Win32/SetupAPI/WMI/SMBIOS/ACPI/PCI config space via broker + Linux `sysfs`/`dmidecode`/`lspci`) detectam com 0% de falso positivo:
- **PCIe Link Downgrade silencioso:** GPU ou NVMe operando abaixo de `MaxLinkWidth`/`MaxLinkSpeed` negociado (ex.: `x8` ou `Gen3` em slot `x16 Gen4/5`), distinguindo corretamente economia de energia ASPM em idle vs. gargalo real sob carga!
- **RAM mal configurada:** XMP/EXPO desativado (JEDEC base vs. velocidade nominal/perfil SMBIOS Type 17), modo Single-Channel acidental ou assimetria Flex Mode;
- **Resizable BAR / Smart Access Memory** inativo em GPU/chipset compatíveis;
- **Contenção de Barramento / Bifurcação M.2 / USB Bandwidth Saturation** (ex.: webcam 4K + interface de áudio + mouse 8 kHz competindo no mesmo controlador raiz xHCI).

### 3. Eletroquímica de Bateria, USB-PD & Handhelds/Notebooks (Windows + Linux)
- APIs exatas (`IOCTL_BATTERY_QUERY_INFORMATION`, WMI `BatteryFullChargedCapacity`/`BatteryStaticData`, `Microsoft-Windows-Kernel-Power`, ACPI UCSI / USB-PD, Linux `/sys/class/power_supply/*` + `/sys/class/typec/*`) para:
  - Estimar **State-of-Health (SoH)** real e detecção de degradação acelerada / inchaço indireto por anomalia térmica-tensão;
  - Detectar **USB-PD Negotiation Downgrade** (ex.: cabo/carregador negociando 45 W em vez de 100 W causando throttling silencioso em jogos/renders);
  - Suportar handhelds modernos (Steam Deck, ROG Ally, Legion Go — TDP/cTDP read-only e limites de carga seguros onde o kernel Linux ou OEM expõe interface oficial sem violar EC/BIOS).

### 4. Termodinâmica Preditiva (Modelo RC) & Psicoacústica (Zonas de Exclusão de RPM)
- Viabilidade matemática e prática de identificar online um **modelo térmico RC de 2ª ordem** (die rápido + dissipador/líquido lento) em JS `Float64Array` / Rust para suavizar curvas de ventoinha sem efeito "serra" (fan ramping) mantendo margem segura de `Tj_max - 8 °C`.
- Na calibração acústica opcional via microfone (`AudioWorklet` FFT), qual algoritmo psicoacústico leve (ex.: razão tom-para-ruído / **Prominence Ratio ECMA-418-2 / ISO 7779** simplificado) identifica faixas de RPM com **ressonância tonal irritante** do gabinete/ventoinha para criar **"Notches / Zonas de Exclusão de RPM"** que a curva pula rapidamente?

### Formato Obrigatório de Saída
Para cada subitem: (1) API/IOCTL/sysfs exato em Win11 24H2–26H2 e Linux 6.8–6.12+; (2) Se exige elevação ou roda em usuário padrão; (3) Taxa de falsos positivos e guarda fail-closed obrigatória; (4) Veredito claro: *Incluir no Horyzon 1.0.0*, *Adiar para 1.1*, ou *Descartar (com motivo técnico)*.
```

---

## Super-Prompt `DR-C` — Cognição Neuro-Simbólica, Verificação Formal de Planos & Psicologia de Produto

> **Alimenta:** `02-experiencia-produto-e-camadas.md` e evolução do Cortex em `04-roadmap-horyzon-1-0-0.md`

```markdown
Atue como Pesquisador Sênior em IA Neuro-Simbólica, Verificação Formal Aplicada, Estatística Causal Online e Design de Produto/HCI (nível Apple HIG / Linear / Bret Victor).

Estou projetando a camada cognitiva e de experiência humana do **Nexo Horyzon 1.0.0** (app desktop GPL-3.0-only de cuidado autônomo de PC, Windows/Linux, custo de nuvem estritamente US$ 0,00/mês, 10 idiomas).
O app já possui na fundação v6.1 + P1–P12:
- Cortex rodando 24/7 com modelos gratuitos/locais (144 ciclos LLM/dia), memória híbrida CoALA (`FTS5` + `sqlite-vec`), PCMCI+/2-Wasserstein, CUPED + mSPRT / E-Values, Escudo Anti-Alucinação em 9 camadas, MOBO 4D (ParEGO + MC-NEHVI), Gêmeo Digital e Recibos Merkle.
- Dualidade visual estrita: `studio` (0% elementos de jogo, precisão Linear/Raycast, `oklch()`, IBM Plex Sans Variable + JetBrains Mono) vs. `scenic` (sprites autorizados Team Cherry, zero AI slop) + **A Vila** (estilo Stardew Valley, preservada 100%).

Faça uma pesquisa científica e prática profunda (papers 2023–2026, frameworks HCI, algoritmos leves em JS/Rust sem Python) cobrindo:

### 1. Verificação Formal Determinística de Planos de Otimização (Zero Alucinação Operacional)
- Como construir um **Verificador Simbólico Determinístico leve** (ex.: solver SAT/CSP compacto ou verificador de pré/pós-condições em **Petri Nets / Finite-State Guardrails** com `< 5 ms` e `< 350 linhas` de código) posicionado *entre* o planejador do Cortex (LLM/MOBO) e o Broker privilegiado, que **prova formalmente** antes de aplicar qualquer plano composto:
  1. Invariantes das 5 Fronteiras Rígidas preservadas sob todas as transições;
  2. Ausência de conflitos entre atuadores simultâneos (ex.: reduzir curva PWM enquanto eleva envelope térmico, ou combinar dois tweaks mutuamente exclusivos);
  3. Existência de um caminho de **rollback atômico acíclico** garantido mesmo após crash/queda de energia no meio do plano;
  4. Limitação de risco por **CVaR (Conditional Value at Risk)** em experimentos do Laboratório sob Active Inference / Expected Free Energy.

### 2. Cirurgia de Grafo Causal em Mudanças de Regime (Non-Stationary Environments)
- Em um PC real, atualizações do Windows, novos drivers de GPU, troca de monitor ou mudanças de temperatura ambiente quebram estacionariedade. Quais algoritmos leves de **detecção online de mudança de regime (BOCPD / Page-Hinkley / ADWIN / CUSUM multivariado)** permitem fazer **invalidação cirúrgica seletiva** apenas dos subgrafos causais afetados (preservando aprendizados ainda válidos) sem refazer toda a descoberta causal?

### 3. Psicologia de Produto: *Aha! Moment* `< 30 s` + 3 Camadas de Profundidade + Explainability em 3 Níveis
- Com base em estudos empíricos de HCI, confiança em sistemas autônomos (calibrated trust / automation bias / alarm fatigue) e arquitetura de interfaces densas (Linear, Raycast, Datadog, Apple):
  - Como coreografar os **primeiros 30 segundos** para maximizar confiança e utilidade imediata (2–3 descobertas reais read-only antes de qualquer pedido de login/API) sem soar como "scareware / PC cleaner fraudulento" (quais padrões visuais e textuais **jamais** usar para diferenciar cientificamente o Nexo de otimizadores enganosos)?
  - Como arquitetar **3 Camadas de Profundidade (*Essencial / Entusiasta / Forense*)** sobre o **mesmo modelo de dados e mesmas views** (sem triplicar código UI nem violar o teto de 350 linhas/arquivo), incluindo **Explainability Progressiva em 3 zooms** (frase humana → evidência visual/causal → prova forense crua + recibo Merkle).
  - Como projetar o **Slider de Fronteira de Pareto 4D (P11)** para ser intuitivo em 1 eixo na Camada Essencial e explorável em 4 dimensões na Camada Entusiasta/Forense sem sobrecarregar cognitivamente o usuário?

### 4. Acabamento Microscópico de Interface (Sub-Pixel, Acessibilidade, Som Procedural, 10 Idiomas)
- Melhores práticas concretas de 2025–2026 para:
  - Nitidez real em **DPI fracionário (125%, 150%, 175%, 225%)** para bordas `1px`, gráficos Canvas/SVG e sprites pixel-art/2D;
  - Taxa de atualização adaptativa (`0 fps` estático → `120/240 Hz` em interação) sem acordar a GPU dedicada em notebooks híbridos;
  - **Acessibilidade científica real:** verificação de daltonismo em espaço `oklch()` (APCA-W3 + codificação dupla forma/padrão), leitura acessível de gráficos de telemetria (`aria-live` sem poluir leitores de tela) e Command Palette (`Ctrl+K`) com busca fuzzy que funcione bem em **CJK (`ja`, `ko`, `zh-CN`), cirílico (`ru`) e acentuação latina (`pt-BR`, `es`, `fr`, `de`, `it`)**;
  - **Design sonoro procedural via Web Audio API (0 KB de arquivos de áudio):** síntese minimalista (opcional/mutada em jogo) para feedback tátil discreto sem fadiga auditiva.

### Formato Obrigatório de Saída
Entregue especificações concretas, fórmulas/pseudocódigo compacto dos algoritmos leves (verificador simbólico + invalidação causal), diretrizes anti-scareware explícitas, e um checklist de acabamento UI verificável por testes automatizados (Playwright/unitários).
```

---

## Super-Prompt `DR-D` — Jarvis por Voz Local (10 Idiomas), Companion Mobile E2EE & Frota Multi-PC a US$ 0,00/mês

> **Alimenta:** `02-experiencia-produto-e-camadas.md`

```markdown
Atue como Engenheiro Principal de Áudio/Speech On-Device (STT/TTS em CPU/NPU), Redes P2P/WebRTC, Criptografia Aplicada (Noise/E2EE) e PWAs/Mobile (Android + iOS 2025–2026).

Estou especificando duas frentes de presença ubíqua para o **Nexo Horyzon 1.0.0** (GPL-3.0-only, 10 idiomas obrigatórios: `pt-BR, en, es, fr, de, it, ja, ko, zh-CN, ru`, custo de infraestrutura em nuvem rigorosamente **US$ 0,00/mês com 0% de escritas extras no Cloudflare D1**).
A nuvem atual do projeto já utiliza Cloudflare Workers + Durable Objects Free (WS Hibernation, usado na **Vila**) + R2/Pages CDN + Upstash Redis Free + Sync E2EE via Google Drive (`drive.appdata`) e OneDrive (`approot`).

Faça uma pesquisa técnica exaustiva de 2025–2026 cobrindo:

### 1. Jarvis por Voz 100% Local (Push-to-Talk, 10 Idiomas, CPU + NPU, Zero Interferência em Jogos)
1.1 **Benchmark Real de STT Local Multilíngue (10 idiomas):**
- Compare com números reais (tamanho de download, RAM residente, RTF / latência até 1º token em CPU x86-64 sem AVX-512 e em NPUs Windows DirectML / ONNX Runtime / OpenVINO / Ryzen AI, e **licença compatível com GPL-3.0-only**):
  - `whisper.cpp` (tiny / base / small / `large-v3-turbo` quantizados Q5/Q8);
  - `Moonshine` / `Moonshine v2` (verificar com rigor quais dos 10 idiomas têm suporte real vs. apenas inglês!);
  - Alternativas modernas 2025–2026 (`SenseVoice-Small`, `Parakeet`, `Sherpa-ONNX`, `Vosk`, `Silero VAD`).
- Qual combinação de **VAD + STT streaming** entrega melhor equilíbrio de `< 500 ms` pós-fala em `pt-BR` e nos outros 9 idiomas com download modular sob demanda (baixar apenas o pacote do idioma ativo)?

1.2 **Benchmark Real de TTS Local Multilíngue (10 idiomas):**
- Compare com números reais (naturalidade em `pt-BR`, `ja`, `ko`, `zh-CN`, `ru` e línguas europeias, footprint disco/RAM, latência até 1º chunk de áudio, e compatibilidade de licença com `GPL-3.0-only`):
  - **Piper (ONNX)** vs. **Kokoro-82M** vs. **MeloTTS / Supertonic / Orpheus quantizado / Sherpa-ONNX VITS**.

1.3 **Segurança de Áudio & Gate de Jogo/Anti-Cheat:**
- Como implementar captura Push-to-Talk via **WASAPI (Windows)** e **PipeWire (Linux)** em modo estritamente compartilhado (*shared mode*), sem derrubar modo exclusivo, sem conflitar com Discord/OBS ou anti-cheats, e com garantia de **descarregamento de RAM/VRAM em `< 1 s`** (`keep_alive: 0`) quando jogo ou render pesado entra em foco?
- Qual protocolo de **confirmação segura para ações por voz** impede que um comando mal transcrito (ex.: ruído de fundo) altere estado do sistema?

### 2. Companion Mobile E2EE a US$ 0,00/mês (0 Escritas D1) — LAN + Remoto + A Vila no Celular
2.1 **O Problema Crítico de Rede Local em PWA (Mixed Content + Private Network Access 2025–2026):**
- No Chrome Android e Safari iOS (2025–2026), quais bloqueios exatos impedem um **PWA HTTPS** de conectar diretamente a um `nexo-daemon` na rede local (`192.168.x.y` / `.local` mDNS)?
- Compare rigorosamente as 4 soluções reais:
  1. **WebRTC DataChannel com ICE `host candidates` sobre LAN** (trocando SDP/ICE por QR Code local ou sinalizador efêmero) — funciona 100% em PWA HTTPS no iOS Safari e Android Chrome sem avisos de certificado e já entrega DTLS + E2EE?
  2. Certificados locais / mDNS / PNA preflight (`Access-Control-Allow-Private-Network`);
  3. **Tauri v2 Mobile / Capacitor** (app nativo leve em vez de PWA puro);
  4. Hybrid (PWA para acesso imediato + app leve opcional).

2.2 **Canal Remoto E2EE (Fora de Casa) + Push Notifications a US$ 0,00/mês:**
- Como usar **Cloudflare Durable Objects Free (WebSocket Hibernation, já ativo no projeto)** estritamente como **sinalizador efêmero em RAM** (0 escritas D1) para estabelecer WebRTC DataChannel E2EE direto entre celular e PC, e quais são as cotas gratuitas reais em 2025–2026 de **STUN/TURN** (Cloudflare Calls/Realtime TURN free tier vs. alternativas) quando ambos estão atrás de CGNAT/NAT simétrico?
- Como implementar **Web Push (VAPID)** confiável no iOS Safari (PWA na tela inicial) e Android Chrome com **payload cifrado ponta-a-ponta** (RFC 8291 / camada adicional XChaCha20-Poly1305) sem armazenar histórico no servidor (0 escritas D1)?

2.3 **Protocolo Criptográfico & Frota Pessoal Multi-PC:**
- Desenhe o handshake ideal de pareamento por QR Code (**Noise Protocol `IK`/`XX`**, `X25519`, `XChaCha20-Poly1305`, verificação visual SAS, rotação de chaves, revogação instantânea) que sirva **tanto** para o Companion Mobile quanto para sincronização P2P entre múltiplos PCs do mesmo usuário ("Conselho Pessoal").

### Formato Obrigatório de Saída
Entregue tabelas comparativas com números/licenças verificadas (STT e TTS nos 10 idiomas), diagrama de sequência completo do pareamento QR + conexão LAN/Remoto + Web Push E2EE, veredito claro PWA vs. Tauri Mobile, e lista de limites/cotas gratuitas reais de 2026.
```

---

## Super-Prompt `DR-E` — SDK Comunitário QuickJS-WASI, Supply Chain Bancário (SBOM/SLSA/Reprodutibilidade) & Matriz HIL a US$ 0

> **Alimenta:** `03-sdk-comunitario-e-supply-chain.md` e `04-roadmap-horyzon-1-0-0.md`

```markdown
Atue como Engenheiro Principal de Segurança de Software, Sandboxing WebAssembly/WASI, Supply Chain (SLSA/Sigstore/SBOM) e Infraestrutura de Testes Hardware-in-the-Loop (HIL).

Estou arquitetando as camadas de ecossistema aberto, confiança criptográfica e verificação contínua do **Nexo Horyzon 1.0.0** (repositório público open-source no GitHub, `GPL-3.0-only`, stack poliglota: Rust + Node.js/JS + .NET 10 `Nexo.SensorHost`, distribuição Windows NSIS/MSIX/WinGet/Portátil + Linux AppImage/`.deb`, custo operacional estritamente **US$ 0,00/mês** e **0 escritas extras no Cloudflare D1**).

Pesquise profundamente o estado da arte real de **2025–2026** para responder com comandos, crates/bibliotecas exatas, formatos e limitações reais:

### 1. SDK Comunitário Sandboxed (`QuickJS-WASI`) & Galeria Validada a US$ 0
1.1 **Runtime QuickJS-WASI em Produção (Rust e/ou Node.js):**
- Compare embedders reais de 2025–2026: `quickjs-ng` compilado para WASM rodando sobre **`wasmtime`** (com `StoreLimits` + `epoch_interruption` / `consume_fuel`), `javy`, `extism` e `rquickjs` nativo — qual oferece isolamento mais forte e determinístico garantindo:
  - Teto rígido de **16 MiB de RAM** por pacote (imune a memory bombs / zip bombs);
  - Hard-stop determinístico em **20 ms** (imune a loops infinitos e ReDoS);
  - Zero acesso a rede, filesystem, relógio de alta precisão (mitigando timing side-channels) e processos;
  - Interface de *capability tokens* estritamente **read-only** para Packs de Diagnóstico.

1.2 **Isolamento de Visualizações (`viz`) & Temas (`theme`) no WebView:**
- Como isolar visualizações comunitárias dentro de `<iframe sandbox>` (sem `allow-same-origin`, CSP `default-src 'none'`, canal único `MessagePort` binário read-only) evitando escapes de CSS/DOM, vazamento de dados da tela principal e exaustão de GPU/WebGL (watchdog de frame `<= 4 ms`)?
- Como estruturar o pipeline de validação automática em GitHub Actions para a Galeria Comunitária (submissão por PR → AST Gate + indexador alfa bruto `sharp` + contraste **APCA-W3** + fuzzing de crash/tempo no sandbox WASI → publicação estática no Cloudflare R2/Pages)?
- Arquitetura criptográfica offline dos pacotes: combinação de **BLAKE3** (integridade e content-addressing) + **Ed25519 / Minisign / TUF (The Update Framework) simplificado** para verificação offline com rotação e revogação de chaves sem servidor dinâmico!

### 2. Confiança Nível Bancário em Open-Source (SBOM, SLSA Level 3, Builds Reprodutíveis & Auto-Auditoria)
2.1 **SBOM Poliglota Unificado (CycloneDX 1.6 + SPDX 3.0):**
- Quais ferramentas open-source (ex.: `syft`, `cdxgen`, `cargo-cyclonedx`, `dotnet sbom-tool`) geram um **SBOM completo, sem lacunas e determinístico** cobrindo simultaneamente Rust (`Cargo.lock`), Node/npm (`package-lock.json`), .NET 10 self-contained (`Nexo.SensorHost`), binários WASM e `third-party/bin` (PresentMon, PawnIO)?

2.2 **SLSA Build Level 3 Provenance + Verificação no Auto-Updater:**
- Como configurar **`actions/attest-build-provenance` (GitHub Artifact Attestations / Sigstore)** no pipeline de release público (custo US$ 0) e **como fazer o próprio auto-updater do Nexo verificar offline/online a proveniência SLSA + assinatura Authenticode/MSIX/GPG** antes de aplicar qualquer atualização?

2.3 **Builds Bit-for-Bit Reprodutíveis — Verdade Nua e Crua em 2025–2026:**
- Quais artefatos do Nexo conseguem ser **100% reproduzíveis bit-for-bit** e onde estão as barreiras reais (com workarounds concretos): Rust (`--remap-path-prefix`), `.NET 10` (`ContinuousIntegrationBuild=true`, `Deterministic=true`), `NSIS` (`SOURCE_DATE_EPOCH`), `MSIX`, `AppImage`, `.deb`, e o efeito de assinaturas Authenticode / timestamps RFC 3161 (como publicar o hash pré-assinatura ou verificação de payload strip)?

2.4 **Transparência Radical ("Inspetor Interno de Rede & Disco" + Bundle de Autópsia Anonimizado):**
- Padrões técnicos para gerar **Pacotes de Replay/Autópsia 1-clique** para suporte/issues com **garantia formal de remoção de PII** (nomes de usuário, paths pessoais, IPs, SSIDs, seriais de hardware com HMAC salgado efêmero, detector de segredos por entropia).

### 3. Matriz de Testes Hardware-in-the-Loop (HIL) & 28 Cenários de Chaos Testing a Custo Zero
- Como montar a melhor matriz **HIL** possível combinando **GitHub Actions gratuitos** (`windows-2022`/`windows-2025`, `ubuntu-24.04`, containers Fedora/Arch + KVM/QEMU nested virtualization para testar X11/Wayland, `bwrap`, `systemd-nspawn`, `fanotify`) com um **runner self-hosted opcional do mantenedor** (para testes reais de PawnIO, NVAPI/ADLX/IGCL, PMU, Wi-Fi BSS, USB 8 kHz) — definindo protocolos de isolamento para que o runner self-hosted nunca exponha a máquina pessoal do mantenedor a PRs de terceiros (segurança de `pull_request_target` / dispatch manual)?
- Proponha a especificação executável dos **6 novos cenários de Chaos Testing exclusivos do Horyzon** (além dos 12 da v6.1 e 10 da v7.0+): queda/travamento de WebView2, remoção física súbita de pendrive no Modo Portátil, corte de rede durante sessão E2EE Mobile, pacote comunitário hostil tentando escape WASI/memory bomb, desconexão súbita de microfone/áudio durante voz local, e corrupção/adulteração de artefato de update barrada pela verificação SLSA.

### Formato Obrigatório de Saída
Entregue: (1) Arquitetura completa de segurança do SDK + tabela de ameaças (STRIDE) e mitigações; (2) Workflow concreto de GitHub Actions para SBOM + SLSA L3 + verificação de reprodutibilidade; (3) Tabela do que é testável em CI público vs. HIL físico; (4) Especificação dos 6 novos Chaos Tests com critério de aprovação objetivo.
```
