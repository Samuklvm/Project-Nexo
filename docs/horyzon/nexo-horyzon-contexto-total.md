# Project-Nexo — Dossiê de Contexto Total & Governança Multi-Agente para o Planejamento do Nexo Horyzon 1.0.0

**Projeto:** Nexo Device Care (`Samuklvm/Project-Nexo`, licença `GPL-3.0-only`)  
**Criador / Mantenedor:** Samuel (`Samuklvm`)  
**Data de consolidação deste dossiê:** 15 de dezembro de 2026  
**Finalidade deste arquivo:** Transferir **100% do estado real do código, das decisões técnicas, filosóficas, visuais, de segurança, de governança multi-agente e do roadmap fechado até aqui** para o **Antigravity**, servindo como documento fundador dentro da nova pasta **`docs/horyzon/`** para iniciar a formulação arquitetural do **Nexo Horyzon 1.0.0** sem perder nenhum detalhe, sem reabrir decisões já consolidadas e sem contaminar a execução atual da linha `v6.1`.

---

## ⚠️ AÇÃO URGENTE DO CRIADOR (PRAZO FIXO: 23/12/2026 — FALTAM 8 DIAS)

Antes de qualquer nova frente em nuvem, permanece um prazo crítico inadiável:
1. **Google Cloud (`project-nexo-device-care` — EXCLUSÃO DEFINITIVA EM 23/12/2026):** Projeto encerrado em 23/11/2026 com exclusão permanente em **23/12/2026**. Confirmar no Google Cloud Console (*Resources pending deletion*) se o OAuth ativo do app ou a cota futura do Google Drive (`drive.appdata`) ainda dependem dele — em caso positivo, restaurar imediatamente (`gcloud projects undelete project-nexo-device-care`).
2. **Conta Gratuita Individual na Microsoft Store:** Registrar em `storedeveloper.microsoft.com` (taxa US$ 0) para habilitar assinatura digital gratuita da Microsoft em pacotes MSIX e publicação via `msstore CLI`.
3. **Segredos no GitHub (`Samuklvm/Project-Nexo`):** Fork de `microsoft/winget-pkgs` em `Samuklvm/winget-pkgs` + **PAT clássico** (`WINGET_TOKEN` com escopos `public_repo` e `workflow`, pois tokens *fine-grained* não funcionam no `winget-releaser`) + `SITE_DISPATCH_TOKEN` para `repository_dispatch` automático no repositório do site (`Samuklvm/site-project-nexo`).

---

## 1. Modelo Operacional Multi-Agente & Governança de Repositório (Decisões Recentes)

O desenvolvimento do Project-Nexo passa a operar sob uma **divisão clara de responsabilidades entre três agentes/ferramentas**, usando o Git (`docs/`) como única fonte oficial de verdade:

### 1.1 Divisão Oficial de Papéis (O Trio do Project-Nexo)

| Agente / Ferramenta | Papel Oficial no Projeto | Escopo Permitido | O Que NÃO Deve Fazer |
| :--- | :--- | :--- | :--- |
| **Claude Code** | **Engenheiro Principal de Execução / Codificação** | Implementar a linha `v6.1` (`v0.11.17` → `v0.11.27`, 694 itens / 55 PRs atômicos) e, posteriormente, os PRs aprovados do Horyzon; manter viva a árvore de memórias (incluindo o design original da **Vila**), `.claudeignore` e hooks `.claude/settings.json`. | Não desviar do roteiro `v6.1` nem antecipar itens de `docs/horyzon/` durante `v0.11.17`–`v0.11.26`. |
| **Gemini + Deep Research** | **Laboratório de Pesquisa Técnica Profunda & Auditoria** | Pesquisar documentação oficial (Microsoft Learn, kernel.org, SDKs IHV, papers científicos 2024–2026), validar restrições reais (Win11 24H2–26H2, VBS/HVCI, Linux 6.8–6.12+, anti-cheats, quotas US$ 0), auditar planos e estruturar especificações exaustivas. | Não substituir o Git como fonte de verdade. |
| **Antigravity** *(com APIs do Gemini e Claude conectadas)* | **Arquiteto de Formulação do Horyzon 1.0.0 & Manutenção Pontual** | Coordenar e formular, em conjunto com o Gemini, toda a arquitetura, marcos, UX e contratos do **Nexo Horyzon 1.0.0** dentro de `docs/horyzon/`; realizar correções mínimas/pontuais no código quando solicitado pelo Samuel. | **Nunca** alterar/reabrir o plano congelado da `v6.1` (`docs/plano-mestre-cerebro-v6-1-definitivo.md` e `docs/roteiro-prs-55-fatias-v6-1.md`), nunca misturar código do Horyzon nos PRs da `v6.1` e nunca deixar correções pontuais sem commit limpo no Git. |

### 1.2 As 4 Regras de Ouro de Sincronização Entre Agentes

1. **`docs/` no Git é a Única Fonte da Verdade:** Nenhuma decisão tomada no Antigravity ou no Gemini passa a valer para o Claude Code até estar salva, estruturada e commitada dentro de `docs/`. Nunca depender da memória interna isolada de uma IDE.
2. **Parede Rígida Entre Presente (`v6.1`) e Futuro (`Horyzon 1.0.0`):**
   * **Presente (Congelado para Execução do Claude Code):** `docs/plano-mestre-cerebro-v6-1-definitivo.md` (284 KB, 694 itens) e `docs/roteiro-prs-55-fatias-v6-1.md` (55 PRs atômicos, começando na `PR 17.1`).
   * **Futuro (Espaço de Formulação do Antigravity + Gemini):** Pasta dedicada **`docs/horyzon/`**, contendo seu próprio `README.md` (documentando finalidade, regras, status e protocolo de uso) e os arquivos de arquitetura/pesquisa do **Nexo Horyzon 1.0.0** (incluindo este dossiê e o `horizonte-v7-definitivo.md`).
3. **Commit Obrigatório Antes de Trocar de Agente:** Toda vez que o Antigravity fizer uma correção mínima/pontual no código ou atualizar documentos em `docs/horyzon/`, as alterações devem ser commitadas de forma atômica no Git **antes** de o Claude Code abrir a sessão seguinte — evitando conflitos e sobrescritas acidentais.
4. **Guardrails no Nível do Repositório (Agnósticos à IDE):** Como `.claudeignore` e `.claude/settings.json` só executam automaticamente no Claude Code, todas as travas críticas existem no repositório (`scripts/check-size.cjs`, `tests/i18n-parity.test.cjs`, `tests/security-static.test.cjs`, CI e Git hooks) para obrigar **qualquer agente** a respeitar o teto modular (`150–350` linhas, máximo `450`), as 5 Fronteiras Rígidas e os 10 idiomas.

---

## 2. Estado Real Verificado da Base de Código Atual (`v0.11.16`)

### 2.1 Stack, Estrutura e Números Reais Auditados
* **Repositório:** `Samuklvm/Project-Nexo` (`v0.11.16`, `GPL-3.0-only`), **1.256 testes automatizados** (`node --test`).
* **Runtime Desktop:** Electron `45.2.3`, `electron-builder 26.18.1`, `electron-updater 6.8.11`, `@anthropic-ai/sdk ^1.18.0`, SQLite nativo `node:sqlite` (`DatabaseSync`), coletor nativo Windows em **.NET 10** (`sensor-host/Nexo.SensorHost.csproj` self-contained `win-x64` com `LibreHardwareMonitorLib 0.9.6` + driver assinado `PawnIO 2.2.0`), PresentMon (MIT, opt-in) e backend Cloudflare Workers + D1 (`server/`).
* **Alvos de Distribuição:** Windows (`Nexo-Setup-${version}.exe` NSIS per-machine + instalador visual `installer-launcher/`) e Linux (`AppImage` + `.deb`).
* **Site oficial separado:** `Samuklvm/site-project-nexo` (hospedado na Vercel, 10 idiomas).

### 2.2 Gargalos Reais e Dívidas Técnicas Auditadas na `v0.11.16`
* **Monólitos na Thread Principal:** `main.cjs` (**3.978 linhas**, **207 canais IPC**, **0 uso de `utilityProcess`**), `src/cortex/cortex.cjs` (**2.805 linhas** rodando na thread principal junto com `node:sqlite`), `src/view-cortex.js` (**1.709 linhas**), `src/drivers.js` (**870 linhas**), `src/i18n.js` (**942 linhas / 151 KB** misturando os 10 idiomas no mesmo arquivo), `server/src/panel.js` (**585 linhas**) e `index.html` com **80 `<script>` síncronos** (apenas ~119 atributos `data-i18n`, 43 views/módulos ainda com strings hardcoded em PT-BR). `docs/ARQUITETURA.md` está congelado na `v0.4.0`.
* **Privilégio & Startup:** App Electron inteiro roda elevado como Administrador via Agendador de Tarefas (PR #29/#31), o que **quebra Drag & Drop do Windows Explorer por UIPI**, quebra `second-instance`, trava o boot até 16 s em `net session`/`whoami` (entrando em loop de UAC quando `LanmanServer` está parado) e checa só a tarefa `Abrir` ignorando `Bandeja`.
* **Subsistemas Desconectados no Cortex:** `QUEUE_KINDS = ['lentidao', 'sessao']` ignora `'incidente'` da Caixa-Preta; `Imunidade` nunca abre investigações; `CUSUM` e `surpresa` de `src/cortex/raciocinio.js` têm **0 ocorrências** em `cortex.cjs`; `src/cortex/mind.js` (22 L) é stub morto (`available: () => false`); `lembrancas.js` trava em 6 reflexões/dia; testes ficam mecânicos (`0-0`, `"não consegui classificar"`); `emUso` não tem garantia durável pós-reboot; `commandOf()` usa regex frágil em vez de Tool Use.
* **Bugs de Produção Auditados nos PRs #6–#35:** `electron/probe.cjs:94,121-124` (emite `0` falso em erro GPU e reemite `$sys` obsoleto com timestamp novo), `installer/repair.ps1:41-44` (deixa `NexoSensors` parado em erro), `src/store.js:349` (`hardwareLimit` fixo em `false`), `electron/ia.cjs:143` (NullPointer em `groq.key` mid-stream), `electron/conversa.cjs:136` (salva resposta `truncated` como completa), `src/view-conversa.js:131` (some inteira offline), `src/view-sessions.js:304` (fura modo silencioso), `src/feats-2.js:23` (oculta restaurações `failed`), `server/src/contagem.js` + `oauth.js` + `cruzar.js` + `mcp.js` + `vigias.js` (falta de batch atômico D1, DoS de escrita por IP bloqueado, replay OAuth 60 s, contagens cumulativas infladas), `.github/workflows/release.yml:89` (race condition na publicação).
* **Drivers & Sync Limitados:** Drivers restritos a 4 OEMs (Dell, HP, Lenovo, ASUS) com verificação assimétrica de assinatura (ausente em Lenovo XML / ASUS JSON) e massa de cartões *"Confira no site"*, trava silenciosa de 24 h do `SRSetRestorePointW` e rollback travando no código `259` (`ERROR_NO_MORE_ITEMS`) do `pnputil`. Sync atual envia apenas 4 chaves de `localStorage` (< 1 MB) sem sincronizar `memoria.db` nem contas logadas (Steam/IAs).
* **Armadilhas de Runtime 2025–2026:** Electron 46 remove `safeStorage` síncrono e `clipboard` no renderer; Electron V8 Memory Cage proíbe `napi_create_external_arraybuffer`; Node 24 Windows (`nodejs/node#66465`) corrompe `zstd`/`gzip` intermitentemente; Cloudflare WAF (`CVE-2026-111497`) inspeciona `Content-Encoding: br` em POST; **Cloudflare D1 Free impõe hard-fail desde 01/09/2026** em 5M leituras / 100K escritas por dia.

---

## 3. Filosofia Central, Identidade & As 5 Fronteiras Rígidas Invioláveis

### 3.1 Filosofia Central *Around-the-Apps* (Decisão Consolidada)
> **O Nexo JAMAIS altera configurações internas, bancos internos, flags ou executáveis de aplicativos de terceiros** (navegadores, Discord, OBS, editores, jogos etc.) para eliminar riscos de quebra ou efeitos indesejados para o usuário.
> O Nexo atua como um **organismo autônomo que conhece cada KB da máquina e otimiza incessantemente tudo AO REDOR dos aplicativos** — sistema operacional, kernel, silício, termodinâmica, armazenamento, drivers, energia e rede — descobrindo desde otimizações clássicas até métodos inéditos/desconhecidos para aquele hardware específico, sempre com prova estatística, fail-closed e reversibilidade total.

### 3.2 Identidade Visual & Preservação da Vila
* **Dualidade Visual Estrita (`@layer` + `@scope`):**
  * **`data-ui-mode="studio"` (Modo Studio Pro Puro):** **0% elementos de jogo**, precisão informacional estilo Linear / Raycast / CapCut PC, paleta perceptual `oklch()`, bordas especulares de `1px`, tipografia **`IBM Plex Sans Variable` + `JetBrains Mono` (`tabular-nums`)**, sem *AI slop*.
  * **`data-ui-mode="scenic"` (Modo Cenográfico — *Silksong / Santuário de Seda*):** Utiliza os sprites oficiais autorizados pela **Team Cherry** (já presentes no repositório), com `Cinzel` / `Cormorant Garamond`, indexador semântico por **canal alfa bruto (`sharp`, `alpha > 4`, bloqueando `isAtlas: true`)**, compositor 2D atmosférico e respeito estrito aos Git Trailers `Nexo-Visual-Edit: human-manual` / `refs/notes/nexo-visual`.
  * **Sala Conversa:** Tela principal do Cortex; coluna de conversa limpa na tipografia Studio Pro sobre o cenário vivo *O Campo do Sonho* (`sonho.js`) modulando vagalumes pelo vetor afetivo PAD.
* **A Vila (Estilo *Stardew Valley*) — Preservação 100% Integral:** O mundo vivo dentro do Nexo onde todos os Nexos vivem deve manter **100% intacto tudo o que já foi decidido anteriormente entre Samuel, Claude e ChatGPT na memória do projeto** — nunca simplificar nem substituir por interface fria.

### 3.3 As 5 Fronteiras Rígidas Invioláveis (Cravadas em Código)
1. **BIOS/UEFI e BCD:** Nunca alterar `bcdedit` sob BitLocker/Secure Boot (`boot-guard.cjs`, checando perfil PCR `7,11` vs `0,2,4,11`) nem flashear BIOS/UEFI ou gravar voltagens de CPU no firmware automaticamente.
2. **Defesas do SO e Anti-Cheats:** Nunca desativar Microsoft Defender, VBS, HVCI, Secure Boot, Smart App Control (proibido até sugerir desligar em release notes), Windows Update, `DoSvc` ou interferir/injetar/abrir handles em anti-cheats (`vgk.sys`, `vgc.exe`, EAC, BattlEye, FACEIT, Ricochet).
3. **Dados Pessoais & Encerramento Forçado:** Nunca indexar nomes/conteúdo de arquivos pessoais, nunca apagar caches de shader saudáveis por rotina e nunca forçar fechamento de aplicativos ou `wsl --shutdown` com trabalho aberto (`bForceAppsClosed=FALSE`, zero `SHUTDOWN_FORCE_OTHERS`).
4. **Custo Financeiro US$ 0:** Nunca acionar API paga sem opt-in explícito e teto configurado (todo pensamento 24/7, descoberta e repouso usa apenas modelos grátis/locais); backend e nuvem dimensionados estritamente em **US$ 0,00/mês**.
5. **Redes Corporativas & Falha Física:** Nunca sobrescrever DNS de Active Directory, proxy corporativo ou políticas GPO/Intune (`MmpcEnrollmentFlag = 0x2`); diante de falha física (PSU, RAM, VRM, SSD em fim de vida), reverter tweaks de software e emitir laudo conclusivo para garantia.

### 3.4 Disciplina de Engenharia & Internacionalização
* **Anti-Monólito Obrigatório:** Todo módulo novo ou refatorado deve ter **150–350 linhas (teto absoluto: 450 linhas)**, 1 responsabilidade coesa, travado por `scripts/check-size.cjs`.
* **i18n de 10 Idiomas Zero-Waste (`pt-BR, en, es, fr, de, it, ja, ko, zh-CN, ru`):** `locales/pt-BR.json` como fonte única de verdade; 9 idiomas isolados no `.claudeignore` (~90% economia de tokens); tradução incremental por diff via `scripts/i18n-sync.mjs` + glossário do site + API grátis; troca instantânea em `#ui-language` sem mistura de línguas propagando para Tray/Cortex/IA; `Intl.PluralRules`; gate `tests/i18n-parity.test.cjs`.

---

## 4. Arquitetura Já Fechada na Linha `v6.1` (`v0.11.17` → `v0.11.27` — CONGELADA PARA O CLAUDE CODE)

> **Documentos oficiais já prontos para a pasta `docs/`:**  
> * `docs/plano-mestre-cerebro-v6-1-definitivo.md` (**284 KB, 694 itens numerados**)  
> * `docs/roteiro-prs-55-fatias-v6-1.md` (**55 PRs atômicos: `PR 17.1` → `PR 27.4`**)

O **Nexo Horyzon 1.0.0** assume que toda esta fundação da `v6.1` estará entregue e estável ao final da `v0.11.26`:

| Versão (`v6.1`) | Itens / PRs | Pilares Estruturais Já Especificados (Não Reinventar no Horyzon) |
| :---: | :---: | :--- |
| **`v0.11.17`** | 84 / 6 PRs | `check-size.cjs`, quebra dos monólitos, saneamento total PRs #6–#35, `state-persist.cjs` (mantém `emUso` pós-reboot), i18n modular 10 idiomas, Sync E2EE 2.0 (Google Drive `drive.appdata` + OneDrive `approot` + LAN P2P + CRDT/HLC anti-eco + `.nexoseed`), Cofre E2EE de Contas, `endpoints.json` ECDSA, Conversa-First + Jarvis + Biblioteca Global de Testes, OpenRouter OAuth PKCE 1-clique (A1), `quota-guard` (A3-p1), Roteador Bandit em ms, Detecção 2.0 + Multi-Launcher/Vanguard (A10), Admin 2.0 e Release Zero-Touch Site+WinGet (A18). |
| **`v0.11.18`** | 72 / 6 PRs | `utilityProcess` + `MessageChannelMain` + Motor RAGE Zero-GC (`SharedArrayBuffer` SoA 1,25 MiB, `pgStreamer`, `AssetStream`, `LTTB`, `16,67 ms`), Schema SQLite Canônico (9 tabelas + triggers + CJK) + Auto-Cura 3 Estágios `backup()`/`VACUUM INTO` (A14), `safeStorage` assíncrono (Electron 46), **UI sem Admin (restaura Drag & Drop/UIPI) + Broker `Nexo.PrivilegeHost` (Sessão 0 Named Pipe SDDL/HMAC) / `nexo-helper` Polkit (A5)**, Snapshots 2 Camadas (`< 400 ms`), `power-shield.cjs`, Watchdog `child-process-gone` + `electron_wer.dll` (A15-p1), Telemetria v2 (`SetWinEventHook` S1 + Win32 PDH + MMF Seqlock 320 B no V8 Memory Cage + CBOR `/v1/ingest` 524× menor + Plano 2 CDN Pages), **Barramento MCP Interno (207 IPCs, 12 meta-tools, Session Tainting)**, **Cortex Caixa de Vidro v1 (8 estados)**, **`CUPED + mSPRT / E-Values`** (A13-p1), Autodescoberta IA local (A2-p1) e BYOK sem paywall + Patreon. |
| **`v0.11.19`** | 66 / 5 PRs | **Pensamento 24/7 quantitativo** (144 ciclos LLM/dia ≈ 194 RPD = 12,5% do pool grátis + 86.400 amostras locais/dia, anéis 450 KB), **Memória Híbrida CoALA** (`FTS5` + `sqlite-vec` ONNX `256d int8`, RRF `k=60`, sem `float16`), Rollup SQLite `-94,8%`, RLM 4 Camadas (`nexo-context-repl`), BoN-MAV (4 verificadores), Golden Replay Suite, 4 servidores MCP + RAG-MCP + `SKILL.md` + `LLGuidance`, Motor Offline Combinatório, **Oráculo de Reinício Seguro 6 portões + 5 marcadores (A6)**, `Deferred-to-Next-Boot`, Active Hours 18 h, **Guardião Anti-Drift (A7)**, **Boot Optimizer `StartupApproved\Run` (A12)**, E-Values retomáveis, Perfis por Jogo e Upstash Redis Free. |
| **`v0.11.20`** | 68 / 5 PRs | Caixa-Preta Kernel Forense (ETW em RAM + `TraceEvent` DPC/ISR por `.sys` + PresentMon 2.x GPU Busy + bug NVIDIA App, WCT, USB 8 kHz, Linux Wayland toplevel / PSI / eBPF / `sched_ext`), Loops Causais Fechados + **PCMCI+/LPCMCI** + **2-Wasserstein ($W_2^2$)** + Shift Function, **Escudo Anti-Alucinação em 9 Camadas** (Grounding `ev:*`, 2-Stage Livre→Schema, **MARCH** assimétrico, 4 Lentes Adversariais, CoVe + Live OS Tools, **Firewall PPMF** + Recibos Merkle, Brier + Platt Scaling, Oráculo Físico, Contratos), **VRAM Planner GGUF + evicção `keep_alive: 0` (A2-p2)**, **Soft CPU Sets Intel P/E + AMD X3D + `PowerSetActiveOverlayScheme` (A9-p1)**, NVML/ADLX/IGCL failsafe, Standby List condicional, `PowrProf.dll` e IETF RPM. |
| **`v0.11.21`** | 74 / 6 PRs | **Arquitetura Definitiva de Drivers ("Zero-Confira no site"):** Cascata 7 Camadas, `Nexo.DriverHost.exe` (`CfgMgr32`/WUA COM), PnP Rank `0xSSGGTHHH` + DCH, NVIDIA modular (sem editar `.inf`), 5 Portões Zero-Trust + LOLDrivers SHA-256/Authentihash, fix 24 h `SRSetRestorePointW`, `DiInstallDriverW(DIIRFLAG_FORCE_INF)`, Mesh R2+D1 Ed25519, Linux `fwupd`/DKMS/taint 20-bit e bancada Studio-Pro 3 zonas; **Imunidade Efetora 6 Frentes (A8)** (DISM→SFC sem `/ResetBase`, áudio Win/PipeWire `node.name`, BT Anti-HFP, USB 43, shader `MoveFileExW`, monitor 60 Hz/HDR 24H2); Olhos Produtivos; Enciclopédia 5 Camadas; **Rede Autônoma (A11)**; Linux GameMode/`zram` (A9-p2); MS Store `msstore CLI` + SignPath + GPG (A4-p2). |
| **`v0.11.22`** | 56 / 5 PRs | Laboratório 2.0 (Fatorial $2^{k-p}$, fANOVA, TreeSHAP, guarda Linux `systemd-boot`/GRUB, `transacts`/`decides`, Loop Pós-Adoção 72 h), Cognição de Alma (EFE $G(\pi)$, Sonhos, Cicatrizes, Transmigração), Gêmeo Digital + Simulador "E Se?", Triagem Forense Event ID 41 (4 variantes)/TDR/WHEA, **Blockmaps + Boot-Canary Watchdog (`N→N-1` em 2 falhas, A15-p2)**, **Portão Canary Bayesiano Beta-Binomial (A16-p2)**, **Fingerprinting (A17-p1)** e Federação Turso/Neon. |
| **`v0.11.23`** | 59 / 5 PRs | A Forja em 3 Níveis (FSM Dry-Run, QuickJS-WASI 16 MiB/20 ms + AST Gate + Voyager + Torneios Fantasmas + Mutation Testing & **Modo Irrestrito `.exe`/daemons sob Job Objects `CREATE_SUSPENDED` / `cgroups v2` + Guarda Anti-Cheat `< 500 ms` + Kill Switch `Ctrl+Alt+Shift+K`**), Epic Lore BLAKE3/Merkle, PACE Thompson Sampling, **Modo Jarvis Nativo** (UIA `CacheRequest` + WASAPI + AT-SPI2/EIS/PipeWire + Lock-Screen Guard), verbos MCP auto-cura e quarentena na Biblioteca Global. |
| **`v0.11.24`** | 51 / 4 PRs | Overlay Externo Anti-Cheat Safe, WGC Cross-GPU, `display-capture` Electron 45+ + redação anti-PII, Forense Vídeo ↔ Caixa-Preta (`mpdecimate`+`dHash`+`DTW`), Ensaio de Cena, Auditor OCR (`Windows.Media.Ocr`), Modo Cooperar `< 16,6 ms` + Ensino CapCut (0 `SendInput` sob anti-cheat) e Pipeline Authenticode reutilizável. |
| **`v0.11.25`** | 57 / 5 PRs | 6 Visualizações Científicas Poéticas, Casa Viva Mud Map, Modulação PAD em `sonho.js`, UI Dual Sem AI Slop (Hooks `.claude/settings.json` `exit 2` + Playwright **APCA-W3**, `IBM Plex Sans Variable` + `JetBrains Mono`, indexador alfa bruto `sharp`, Git Trailers `Nexo-Visual-Edit`) e **Auto-Issue deduplicada + Rotina Noturna Auto-PR Draft (A17-p2)**. |
| **`v0.11.26`** | 57 / 4 PRs | **A Vila (*Stardew Valley* — 100% preservada)** em Cloudflare Durable Objects Free (WS Hibernation 20:1), Conselho de Irmãos, Arena Federada $\epsilon$-LDP (Laplace/RAPPOR + Empirical Bayes $k \ge 20$), Autópsia Coletiva, Vacinação Preventiva de Drivers, Sharding `50K+ DAU` a US$ 0, Auto-Evolução (`esbuild`, Horvitz, L1–L10), **12 Cenários de Chaos Testing** e Quality Gates SonarQube A / CodeQL / CodeAnt. |
| **`v0.11.27`** *(Opcional)* | 50 / 4 PRs | **Nexo Arquivos (`nexo-fs-core` Rust + Tauri v2, WebView2 destruído na bandeja ~7 MB) + Mesa Viva (DeskBox GPL-3.0, `Progman`/`WorkerW` 24H2–26H2)** — 100% opcional fora do `Nexo-Setup.exe`, reutilizando Broker A5 (Drag & Drop sem UIPI). |

---

## 5. Os 12 Pilares Já Pesquisados do Horizonte `v7.0+` (Base Técnica do Horyzon 1.0.0)

Já foi conduzida pesquisa profunda de engenharia de sistemas (documentada integralmente em `horizonte-v7-definitivo.md` / `.pdf`) validando APIs, IOCTLs, armadilhas de 2025–2026, **36 módulos locais + 1 rota Worker (`<= 340 L`)**, **12 verbos tipados de broker**, **9 novas tabelas SQLite WAL**, **US$ 0,00/mês com 0% de escritas extras no D1** e **10 cenários de Chaos Testing**:

* **P1 — Mapa Vivo de Disco & WSL2/Docker:** `FSCTL_READ_USN_JOURNAL` (V2 NTFS 64-bit / V3 ReFS 128-bit) no `Nexo.PrivilegeHost` + Linux `fanotify` (`FAN_CLASS_NOTIF`, filtrando `f_fsid != 0` contra FUSE no kernel 6.8+); compactação universal de `.vhdx` via **`CompactVirtualDisk` (`virtdisk.dll`, funciona em Win11 Home e Pro)** com 5 portões fail-closed (`HcsEnumerateComputeSystems` vazio, flags sparse/compress/encrypt = 0 evitando bugs `WSL#4103/#12103`, lock exclusivo `dwShareMode=0`, `>= 20%` livres). Zero indexação de arquivos pessoais.
* **P2 — Silício, Curva V/F & Auditoria EDID:** GPU V/F via NVAPI (`0x23F1B133`/`0x64B43A6A`/`0x0733E009` sondado em leitura + Dead-Man's Switch volátil só em RAM), ADLX v2.0 (`IADLXManualGraphicsTuning2`), IGCL desktop pós-waiver (circuit breaker contra bugs Arc B580) e Linux `amdgpu` (`power1_cap` / `pp_od_clk_voltage`); validador de CPU *Curve Optimizer* estilo CoreCycler (sentinela WAL `synchronous=FULL` + WHEA 18/19 + `AMDFamily17` PawnIO / Linux `rasdaemon`+EDAC, zero flash BIOS, zero boot-loop); parser EDID raw + HDMI Forum VSDB + **`GET_ADVANCED_COLOR_INFO_2` (tipo 15, SDK 26100+)** no processo de sessão de usuário (RGB Limitado 16–235 vs Completo, 8-bit vs 10-bit, conflitos ACM/MHC2 24H2–26H2).
* **P3 — Motor Nativo de Curvas de Ventoinha PWM & *SleepStudy* (`DRIPS`):** SuperIO via PawnIO `LpcIO.bin` + mutex `Global\Access_ISABUS.HTP.Method` com SDDL explícito + recuo read-only diante de Armoury Crate/iCUE/FanControl/MSI Center; detecção `EC_LOCKED_READONLY` em notebooks; piso `30%` RTX 50; curva embarcada no chip (`vfctl` style) + **heartbeat de 5 s em `Nexo.PrivilegeHost`** + Trava de Bomba AIO (`>= 50%`, proibido 0 RPM) + Override `Tj_max - 8 °C` / `NaN`; calibração acústica local opcional (`AudioWorklet` FFT); parser `powercfg /sleepstudy` (S0ix DRIPS) + Linux `s2idle`/`pmc_core`/`amd_pmc`.
* **P4 — Rede Além da Placa (MTR Salto-a-Salto, Espectro Wi-Fi & OpenWrt `/ubus`):** MTR nativo sem elevação (`IcmpSendEcho2Ex` com `IP_OPTION_INFORMATION32` em `_WIN64` / Linux `SOCK_DGRAM` ICMP) separando estatisticamente Wi-Fi L2 vs Roteador Salto 1 vs ISP; radar Wi-Fi (`WlanGetNetworkBssList` + IE 11 QBSS Load em sessão de usuário pedindo consentimento Localização Precisa no 24H2+ / Linux `nl80211`, zero `WlanScan` em jogo); OpenWrt `/ubus` opt-in com `uci apply` + rollback automático de 30 s.
* **P5 — Segurança de Integridade & Carga Fantasma:** Auditoria 100% passiva (zero hooks/AMSI, zero conflito Defender): WMI `root\subscription`, tarefas ocultas sem `SD` (técnica Tarrask), IFEO + `SilentProcessExit` (`0x200`), serviços/Shell validados em 2 passos (`WinVerifyTrust` + `CryptCATAdmin*`) e persistência Linux; detector de carga fantasma medindo ociosidade em sessão de usuário (`GetLastInputInfo` / Wayland `ext-idle-notify-v1` v2), separando manutenção legítima assinada de bloatware/mineradores.
* **P6 — Autonomia Antecipatória & Sandbox Real (MicroVM / Snapshot CoW):** Cadeias de Markov de ordem variável ($k=1,2$) locais ($P \ge 0,78$, suporte `>= 8`, auto-calibração 14 d); Sandbox Real para Forja Nível 3 usando **`wsb.exe` CLI 24H2+** no Win11 Pro/Ent/Edu (`-r System`, pasta RO/RW, `wsb stop` em `finally`), fallback `CONFINED_NO_MICROVM` no Win11 Home e **Btrfs/ZFS `systemd-nspawn --ephemeral` / `bwrap`+OverlayFS** no Linux.
* **P7 — Motor de Introspecção do SO:** Enumeração real de `powrprof.dll` GUIDs (`ValueMin`/`Max`/`Step`), `MSFT_NetAdapterAdvancedPropertySettingData` (watchdog 8 s → `.Reset()`, proibido em uso ativo) e Linux `sysfs`/`sysctl` graváveis (`0200`) → Portão Semântico 3 Camadas → busca contínua **GP Matérn-5/2 + Sep-CMA-ES** acoplada ao juiz `CUPED + mSPRT`.
* **P8 — Visão de Microarquitetura do Silício (PMU):** Linux `perf_event_open` (`CAP_PERFMON`, contagem pura `< 0,05%` CPU, Intel `cpu_core`/`cpu_atom`, AMD `amd_l3`); Windows ETW PMC em **3 níveis VBS-safe** (`TIER_FULL_PMC` → `TIER_ARCH_ONLY` → `TIER_FALLBACK_ETW`, `< 0,3%` CPU, nunca acoplar a PID anti-cheat), traduzindo `IPC < 0,80` + `MPKI_L3 > 10` em isolamento de poluidores L3 e diagnóstico de RAM.
* **P9 — Envelopamento Dinâmico *ao Redor* dos Apps (I/O, Memória & Banda):** Windows `ProcessMemoryPriority`, `EcoQoS`, `ProcessIoPriority` (`IoPriorityHintVeryLow`) + Linux `ioprio_set` + `cgroups v2` (`io.weight=10`, `memory.low`/`high`) sob **Lista Sagrada Imutável** (SO/PPL/Defender/Áudio/Anti-cheat/Foco) e **lease de 15 s** validando `create_time_100ns`; pacing de banda no Windows em 3 camadas nativas sem driver WFP de terceiros (`ActiveStore` egress separando UDP/TCP em Pro+, BITS/LEDBAT universal, SQM OpenWrt para ingress) e no Linux via eBPF `BPF_PROG_TYPE_CGROUP_SKB` com `bpf_link` auto-detach.
* **P10 — Física Profunda (PSU ATX 3.1, $\Delta T$, pSLC NVMe & *C-States*/ASPM):** PSU Rail Droop sob **ATX 3.0/3.1 (`-7%` = `11,16 V`)** com calibração 3 estágios (`[11,55–12,45 V]` idle + droop relativo invariante à escala `> 4,0%` + corroboração GPU/Event 41); $\Delta T$ só intra-grupo homogêneo (`Intel_P`/`Intel_E`/`AMD_CCD0`/`CCD1`) + CUSUM; pSLC NVMe via `IOCTL_STORAGE_QUERY_PROPERTY` + `ReTrim` ocioso (1×/24h); jitter de despertar `C6`/`C10` + correlação `WHEA 17` BDF (sem `idle=poll` nem `pcie_aspm=force`).
* **P11 — Otimização Multi-Objetivo em Fronteira de Pareto (MOBO 4D):** Motor híbrido em JS `Float64Array` puro (zero Python): inicialização nos vértices ideal/nadir + alternância **ParEGO (`~34 ms`)** e **MC-NEHVI 4D (`~176 ms`)** nos 4 objetivos (*Fluidez × Temperatura × Ruído × Consumo*) + slider Studio Pro travado apenas em pontos não-dominados provados.
* **P12 — Auto-Higiene Científica & Arena v2 (Transfer Learning US$ 0):** Decaimento de 90 d / drift com re-validação silenciosa ABBA (`CUPED + mSPRT`, máx. 1/48 h) podando otimizações obsoletas; embeddings físicos 16D com **Piecewise Mechanism** (Wang et al. 2019 — até `4,71×` menos variância que Laplace) + atlas Brotli `~180 KB` no **Cloudflare R2 CDN** (0 escritas D1, circuit breaker 50% via Upstash) + filtro **Kish $N_{\text{eff}} \ge 20$**.

---

## 6. As 6 Novas Frentes de Excelência de Produto & Plataforma (Candidatas ao Nexo Horyzon 1.0.0)

Além dos 12 pilares da `v7.0+`, foram identificadas **6 frentes transversais** ainda ausentes nos planos anteriores — que representam o salto final de engenharia, leveza, UX e confiança para o **Nexo Horyzon 1.0.0**:

1. **Shell Ultraleve — *Electron-on-Demand* vs. Migração Principal para Rust + Tauri v2:** Avaliar e projetar o caminho para encerrar 100% do Chromium na bandeja (`~8–15 MB` de RAM residente com reidratação `< 500 ms`) ou unificar o shell principal em **Rust + Tauri v2** (alinhado ao `v0.11.27`), cortando instalador e RAM ociosa em **10×–30×**.
2. **Psicologia de Produto, Primeiros 30 Segundos (*Aha! Moment*) & Revelação Progressiva:** Entregar 2–3 descobertas reais imediatas na primeira abertura (< 30 s, antes de pedir login/API) e estruturar **3 Camadas de Profundidade** sobre o mesmo cérebro (*Modo Essencial* humano sem siglas / *Modo Entusiasta* / *Modo Forense-Engenheiro*).
3. **Acabamento "Critérios Mínimos" Nível Apple/Linear + Modo Portátil:** Navegação 100% teclado + WAI-ARIA real, nitidez em DPI fracionário (`125%`–`225%`), *skeleton screens* e UI otimista em rede instável/VPN, micro-sons opcionais desativáveis, **Modo Portátil** (execução sem instalar a partir de pendrive) e desinstalador cirúrgico com preservação opcional de `.nexoseed`.
4. **Jarvis por Voz 100% Local + Companion Mobile E2EE:** Push-to-Talk com STT/TTS local ultraleve (`whisper.cpp`/Moonshine + Piper/Kokoro em CPU/NPU fora de jogos) + **Companion Mobile** (PWA / app leve E2EE a US$ 0) para acompanhar renders/temperaturas, receber alertas críticos, falar com o Cortex e visitar **A Vila** pelo celular.
5. **SDK Aberto para Comunidade & Galeria Validada:** Documentar SDK oficial permitindo a criadores e artistas construir **Biomas/Temas** (validados pelo indexador alfa bruto + APCA-W3), **Visualizações de Telemetria** e **Packs de Diagnóstico** confinados no sandbox QuickJS-WASI com assinatura BLAKE3.
6. **Confiança Nível Bancário em Open-Source (Supply Chain & HIL):** Geração automática de **SBOM (CycloneDX/SPDX)**, atestações **SLSA Provenance**, builds reprodutíveis e matriz de testes **Hardware-in-the-Loop (HIL)** em imagens limpas de Windows 10, Windows 11 Home/Pro (24H2–26H2), Ubuntu, Fedora e Arch (X11 + Wayland).

---

## 7. Estrutura Sugerida para a Nova Pasta `docs/horyzon/` no Repositório

Ao iniciar sua atuação, o **Antigravity** deve criar a pasta **`docs/horyzon/`** isolada do plano ativo da `v6.1`, contendo inicialmente:

```text
docs/
  plano-mestre-cerebro-v6-1-definitivo.md   ← [CONGELADO] Execução ativa do Claude Code (v0.11.17 → v0.11.27)
  roteiro-prs-55-fatias-v6-1.md             ← [CONGELADO] 55 PRs atômicos do Claude Code (PR 17.1 → PR 27.4)
  horyzon/                                  ← [NOVO — CRIAR AGORA PELO ANTIGRAVITY]
    README.md                               ← Guia oficial da pasta: finalidade, regras, governança do trio e status
    nexo-horyzon-contexto-total.md          ← Este dossiê fundador (contexto completo do projeto)
    horizonte-v7-definitivo.md              ← Base técnica já pesquisada dos 12 Pilares (P1–P12)
    (futuros arquivos formulados em conjunto Antigravity + Gemini Deep Research:)
    01-arquitetura-shell-e-runtime.md       ← Decisão Electron-on-Demand vs Rust + Tauri v2
    02-experiencia-produto-e-camadas.md     ← Aha! Moment 30s, 3 Camadas, Modo Portátil, Voz Local, Mobile E2EE
    03-sdk-comunitario-e-supply-chain.md    ← SDK QuickJS-WASI, SBOM/SLSA, matriz HIL
    04-roadmap-horyzon-1-0-0.md             ← Marcos unificados (alpha → GA), Chaos Tests e fatias de PR futuras
```
