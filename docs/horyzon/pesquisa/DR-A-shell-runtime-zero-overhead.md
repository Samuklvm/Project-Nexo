# DR-A — Relatório Consolidado & Auditoria Crítica (Shell, Runtime Zero-Perturbação & Modo Portátil)

**Origem:** Gemini Deep Research (`Arquitetura_Nexo_Horyzon_1.0.0.pdf`, 51 págs., 221 referências verificadas)  
**Data:** 15/12/2026  
**Auditado por:** Antigravity (Arquiteto de Formulação)  
**Alimenta:** [`../01-arquitetura-shell-e-runtime.md`](../01-arquitetura-shell-e-runtime.md)

---

## 1. Veredito Executivo do Deep Research

- **NO-GO — Shell Unificado Rust + Tauri v2 (`5,34/10`, 1 veto bloqueante):**
  - **Veto Linux (`2,5/10`, peso 20%):** `wry`/`tao` permanece acoplado a GTK3 + `webkit2gtk-4.1` em 2026 (`tauri-apps/wry#1474` parado). Em NVIDIA + Wayland (`tauri#9394`, `tauri#14924`), o renderizador DMABUF gera `Error 71` / falhas de buffer GBM e quebra transparência sob todos os workarounds (`WEBKIT_DISABLE_DMABUF_RENDERER=1` destrói transparência e derruba fluidez em AMD 4K — `Strata#5417`; `__NV_DISABLE_EXPLICIT_SYNC=1` causa *Ghost Pages*).
  - **Paridade Visual & A Vila (`5,0/10`):** GTK3 não implementa `wp-fractional-scale-v1` (borra bordas `1px` do modo `studio` e quebra layout no KDE Plasma em 125%–225% DPI). WebKitGTK faz fallback silencioso de WebGL2 para software mascarado como `"Apple GPU"` (`WEBGL_debug_renderer_info`), ocultando perda de aceleração em **A Vila**.
  - **Áudio (`4,0/10`):** WebKitGTK + GStreamer/PipeWire sofre com silêncio em `MediaStreamAudioDestinationNode` (WebKit `#325696`), segfaults em enumeração PipeWire (`block/buzz#4358`) e falha em custom URI scheme (`block/buzz#2562`).
  - **Transporte RAGE 60–240 fps (`4,5/10`):** Tauri recusa memória compartilhada entre Rust e WebView (`tauri#4177`). `Vec<u8>` via JSON projeta ~27 ms/quadro e 2,45 GiB de pico; `Channel<Raw>` >= 1 KiB (`MAX_RAW_DIRECT_EXECUTE_THRESHOLD` em `crates/tauri/src/ipc/channel.rs`) faz round-trip `webview.eval` + `fetch` (~2,88 ms/quadro = 69% de um frame 240 fps) e gera `4,39–17,58 GiB/min` de alocação no GC.
  - **Modo Portátil Win10 Limpo (`4,0/10`):** WebView2 Fixed Version (~210 MB pacote / 400+ MB extraído) exige ACLs NTFS (`*S-1-15-2-1/2`) desde v120 para o sandbox AppContainer (`WebView2Feedback#4132`), quebrando em pendrives **FAT32/exFAT** sem `--no-sandbox` (inseguro).
- **GO — Arquitetura Híbrida `nexo-daemon` (Rust `7–12 MB`) + `Electron-on-Demand` (UI destruída na bandeja) (`8,42/10`, 0 vetos):**
  - Neutraliza o passivo residente do Electron mantendo `<= 12 MB` de RAM e `< 0,1%` CPU na bandeja, com paridade visual total (`@scope`, `@layer`, `oklch()`, WebGL2 de **A Vila**, `AudioWorklet` FFT, Electron `38.2+` Wayland/Ozone nativo com escala fracionária e Electron `41+` CSD).
  - Mantém o **shell visual intercambiável** (caso Tauri v3 adote Chromium/QtWebEngine ou `wry` conclua GTK4 + WebKitGTK 6.0 estável), pois `nexo-daemon` detém SQLite, MMF, Overlay DirectComposition/WGC e contratos IPC.

---

## 2. Achados Técnicos Verificados (2025–2026)

### 2.1 Transporte Zero-GC & Reidratação
- **Electron V8 Memory Cage (`electron#35801`, `#45034`):** proíbe `napi_create_external_arraybuffer` mapeado direto em MMF no renderer. Solução: `utilityProcess` lê MMF Seqlock do `nexo-daemon` e envia snapshot único de `1,25 MiB` na abertura + deltas de `4–16 KiB` via `MessageChannelMain` direto ao **main world** (evitando cópia dupla do `contextBridge`) gravando no `SharedArrayBuffer` SoA pré-alocado.
- **Zero Flash Branco + Cold Start sob Defender:** Wolinski mediu medianas em SSD de 309–377 ms (Tauri) vs. 321–326 ms (Electron), mas ambos sobem para **1,5–2,8 s** em HDD ou sob inspeção síncrona do Defender Real-Time Protection (proibido desativar). Mitigação legítima: janela skeleton nativa Win32/Direct2D no `nexo-daemon` (`< 15 ms`), `DWMWA_CLOAK = TRUE` até o primeiro `rAF`, bundle único sem `require()` em cascata e assinatura Authenticode/SignPath.

### 2.2 Overlay DirectComposition + WGC Cross-GPU em `windows-rs`
- **Overlay MPO-Safe:** `WS_EX_LAYERED` força o jogo para `Composed: Flip` quando falta plano MPO; `WS_EX_NOREDIRECTIONBITMAP` + `IDCompositionDevice::CreateSwapChainForComposition` (ou `IPresentationFactory`/`IPresentationManager` Win11 Build `>= 22000.194`) com superfície D3D11 `displayable` preserva **Hardware Composed: Independent Flip**.
- **Anti-Cheat:** **proibição absoluta** de `SetWindowDisplayAffinity(..., WDA_EXCLUDEFROMCAPTURE)` e loops de `SetWindowPos(HWND_TOPMOST)` (assinaturas heurísticas de overlays maliciosos), além de zero `OpenProcess` em jogos.
- **WGC 24H2–26H2:** instanciar `ID3D11Device` no LUID proprietário do `HMONITOR` (mitigando crash NVIDIA branch 600 em `nvpresent64.dll`), usar `Direct3D11CaptureFramePool::CreateFreeThreaded`, pedir `GraphicsCaptureAccessKind::Borderless` para remover borda amarela, e **não usar `FrameArrived` como relógio de watchdog** (Build `26100+` interrompe `FrameArrived` em tela estática — `Windows.UI.Composition-Win32-Samples#142`).

### 2.3 Engenharia "Zero Perturbação" (C6/C10 & Timer Resolution)
- **Windows:** chamada única com bitwise OR `PROCESS_POWER_THROTTLING_EXECUTION_SPEED (0x1) | PROCESS_POWER_THROTTLING_IGNORE_TIMER_RESOLUTION (0x4)` (chamadas separadas limpam a flag anterior; erro `87` no Win10 cai para `0x1` apenas; evitar `GetProcessInformation`). Parear com `BELOW_NORMAL_PRIORITY_CLASS` (ou `IDLE` em jogos) + `MEMORY_PRIORITY_VERY_LOW`. Proibir `timeBeginPeriod` e `CREATE_WAITABLE_TIMER_HIGH_RESOLUTION`; usar `SetWaitableTimerEx(..., TolerableDelay)` (`500–2000 ms` / `15–30 s`) e `SetCoalescableTimer`. Tokio não chama `timeBeginPeriod` (`tokio#5021`); Chromium/WebView2 chama `timeBeginPeriod(1)` na tomada (`base/time/time_win.cc`), reforçando a morte total da UI na bandeja.
- **Linux 6.8–6.12+:** `prctl(PR_SET_TIMERSLACK, 250_000_000)` (250 ms; padrão herdado do PID 1 é 50 µs e quebra C6); preferir `epoll_wait` sob timer slack (drenar `read()` de 8 B se usar `timerfd` com `EPOLLET`); **proibir `IORING_SETUP_SQPOLL` e `IORING_SETUP_IOPOLL`** (`liburing#345`: 90–97% de 1 núcleo); usar `io_uring` só com `DEFER_TASKRUN` e fallback `EPERM` para `epoll`; cgroup v2 `cpu.idle = 1` (não escrever `cpu.weight` quando `cpu.idle == 1` → `EINVAL`) + `ioprio_set(IOPRIO_CLASS_IDLE)`.

### 2.4 Modo Portátil, SQLite em Mídia Removível & Mapa Sem-Admin
- **SQLite em FAT32/exFAT (`>= 3.51.3`):** WAL exige `-shm` via `mmap`, gerando `EXCEPTION_IN_PAGE_ERROR` / `SIGBUS` em ejeção súbita (e bug WAL-reset pré-3.51.3). Detectar mídia USB combinando `GetDriveTypeW`, `GetVolumeInformationW` e `IOCTL_STORAGE_QUERY_PROPERTY(BusTypeUsb)` (pois SSD USB reporta `DRIVE_FIXED`), e no Linux `statfs(MSDOS_SUPER_MAGIC)`, tabela de mounts e `/sys/block/<dev>/removable`. Forçar **Perfil A (FAT32/exFAT):** `journal_mode=DELETE`, `synchronous=EXTRA`, `mmap_size=0`, `temp_store=MEMORY`, coalescência em RAM (flush 60–300 s), `WM_DEVICECHANGE(DBT_DEVICEQUERYREMOVE)` e backup apenas via Online Backup API / `VACUUM INTO`.
- **Sondas 100% Sem-Admin confirmadas:** EDID via `QueryDisplayConfig + SetupDiOpenDevRegKey(..., KEY_READ)` (nunca varrer `Enum` diretamente) / `/sys/class/drm/card*-*/edid`; `GET_ADVANCED_COLOR_INFO_2` (tipo `15`, build `>= 26100`, checar `activeColorMode == 2` para HDR e vigiar bug ACM pós-screen-off); `IcmpSendEcho2Ex` / `SOCK_DGRAM + IPPROTO_ICMP`; `WlanGetNetworkBssList` via `AppCapability("wiFiControl")` + `WiFiAdapter::RequestAccessAsync()` (sob clique explícito, processo fora de `System32`); `HKCU\StartupApproved\Run` (12 bytes); NVMe health via `IOCTL_STORAGE_QUERY_PROPERTY` com `dwDesiredAccess = 0` em `stornvme.sys` / Linux `hwmon` + `udisks2 >= 2.10`; alternativa sem admin para SleepStudy via `EvtQuery` no canal `System` (`Microsoft-Windows-Kernel-Power` IDs `506/507/566/105/42/41`) + `CallNtPowerInformation`.

---

## 3. Auditoria Crítica do Antigravity (5 Correções Obrigatórias Antes de Congelar)

O relatório `DR-A` foi auditado contra o código real (`v0.11.16`) e as **5 Fronteiras Rígidas**. As 5 correções abaixo são **vinculantes** no contrato `01-arquitetura-shell-e-runtime.md`:

| # | Achado no Relatório `DR-A` | Conflito Detectado na Auditoria | Decisão Corretiva Vinculante |
| :-: | :--- | :--- | :--- |
| **1** | Rodar `cortex-worker` com `electron.exe` e `ELECTRON_RUN_AS_NODE=1` | **`package.json` já trava `electronFuses.runAsNode: false`!** Reativar `runAsNode` reabre vetor clássico de ataque LOLBin sobre binário assinado Authenticode. | **PROIBIDO reativar `runAsNode`.** Manter `runAsNode: false` + ativar `enableEmbeddedAsarIntegrityValidation: true` e `onlyLoadAppFromAsar: true`. Executar o worker raro via modo headless interno assinado no ASAR (`nexo-ui --nexo-cortex-worker`, sem GPU/janela) **e** migrar detecção determinística (CUSUM/rollups) para o `nexo-daemon` Rust (duty cycle JS `< 0,01%`). |
| **2** | Mencionar `limpeza C:\Windows\Installer` na coluna Broker de P1 | Apagar `C:\Windows\Installer` quebra desinstaladores MSI e reparos de software do sistema/usuário. | **VETO ABSOLUTO.** Proibido remover ou modificar `C:\Windows\Installer`. |
| **3** | Listar `wsl --shutdown` como operação sem-admin na tabela P1 | **Fronteira Rígida #3** proíbe encerrar apps ou `wsl --shutdown` com trabalho aberto. | `wsl --shutdown` **nunca** pode ser automático; permitido apenas sob clique explícito do usuário após aviso e verificação de sessões. Compactação `.vhdx` no modo instalado usa `CompactVirtualDisk` (`virtdisk.dll`) no `Nexo.PrivilegeHost` com os 5 portões fail-closed (Home + Pro). |
| **4** | Citar *"pacing de banda via WFP"* na tabela de P9 | Contrato consolidado de P9 proíbe driver WFP de terceiros no Windows. | Manter as **3 camadas nativas de P9** sem driver WFP de terceiros (`ActiveStore` egress UDP/TCP em Pro+, `BITS/LEDBAT` universal, `SQM OpenWrt` ingress) + Linux `BPF_PROG_TYPE_CGROUP_SKB` com `bpf_link`. |
| **5** | Relação com o módulo opcional `v0.11.27` (*Nexo Arquivos* em Tauri v2) | NO-GO para Tauri v2 como shell principal não deve desperdiçar o código Rust de `v0.11.27`. | Unificar `nexo-daemon`, `nexo-embed` e `nexo-fs-core` no mesmo **Cargo Workspace**; manter `nexo-ui` (Electron-on-Demand) atrás de contrato IPC limpo e intercambiável. |

---

## 4. Fontes-Chave Verificadas no Relatório Original
- Tauri Linux Graphics & Issues: `v2.tauri.app/develop/debug/linux-graphics/`, `tauri-apps/tauri#9394`, `#14924`, `tauri-apps/wry#1474`, `tauri-apps/tauri#4177`, `crates/tauri/src/ipc/channel.rs`
- WebKitGTK & PipeWire: `bugs.webkit.org/show_bug.cgi?id=325696`, `block/buzz#4358`, `block/buzz#2562`, `Niko1221/Strata#5417`, `qgis/qgis-js#60`
- IPC & Startup Benchmarks: Michał Woliński (`wolinski.com/blog/tauri-vs-electron-ipc-memory.html`), Mechanical Rock, `chauchakching/tauri-tick-bench`, `electron/electron#35801`, `#45034`
- WebView2, DWM, DirectComposition & WGC: `MicrosoftEdge/WebView2Feedback#4132`, `#1910`, `#5830`, `Windows.UI.Composition-Win32-Samples#142`, Microsoft Learn (`DWMWINDOWATTRIBUTE`, `comp_swapchain`, `Direct3D11CaptureFramePool.CreateFreeThreaded`, `wi-fi-access-location-changes`)
- Kernel Power & SQLite: `tokio-rs/tokio#5021`, `axboe/liburing#345`, `kubernetes/kubernetes#136025`, `sqlite.org/howtocorrupt.html`, `sqlite.org/wal.html`, `zenn.dev` (Win11 24H2 HDR API split), `mclark.co` (Node → Rust `ort` int8 embeddings)
