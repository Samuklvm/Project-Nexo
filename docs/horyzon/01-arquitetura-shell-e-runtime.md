# 01 — Arquitetura de Shell, Runtime Zero-Perturbação & Modo Portátil (`ADR-001`)

**Status:** 🟡 Formulado — Aguardando aprovação dos 7 PoCs em hardware real (execução somente pós-`v0.11.26`)  
**Base de Evidência:** [`pesquisa/DR-A-shell-runtime-zero-overhead.md`](./pesquisa/DR-A-shell-runtime-zero-overhead.md)  
**Escopo:** Runtime desktop, topologia de processos, IPC binário Zero-GC, Overlay/WGC, orçamento `C6`/`C10` e Modo Portátil Zero-Trace.  
**Invariantes Preservados:** Filosofia *Around-the-Apps*, 5 Fronteiras Rígidas, Dualidade `studio`/`scenic`, **A Vila** 100% intacta, custo `US$ 0,00/mês`, módulos `150–350 L` (teto `450 L`).

---

## 1. Decisão Arquitetural (`ADR-001`): `nexo-daemon` Rust + `Electron-on-Demand`

- **Decisão:** **GO** para **Arquitetura Híbrida de 5 Processos** com plano de controle residente em **Rust (`nexo-daemon`, `7–12 MB` RAM, `< 0,1%` CPU)** e interface visual em **Electron 45/46 sob demanda (`nexo-ui`, `0 MB` quando fechada na bandeja)**.
- **Alternativa Rejeitada (neste ciclo):** **NO-GO** para **Rust + Tauri v2 como shell gráfico único** (`5,34/10` vs. `8,42/10`), vetado por:
  1. Bugs bloqueantes de `webkit2gtk-4.1`/GTK3 em Linux NVIDIA + Wayland + transparência (`tauri#9394`, `#14924`), ausência de `wp-fractional-scale-v1`, fallback silencioso de WebGL2 (`"Apple GPU"`) e defeitos de áudio PipeWire/GStreamer (WebKit `#325696`, `buzz#4358`);
  2. Falha estrutural do WebView2 Fixed Version (`400+ MB` extraídos) em pendrives FAT32/exFAT no Win10 limpo por ausência de ACLs NTFS para o AppContainer (`WebView2Feedback#4132`);
  3. Ausência de memória compartilhada Rust ↔ WebView (`tauri#4177`) e overhead `eval + fetch` em `Channel<Raw>` >= 1 KiB.
- **Intercambiabilidade Preservada & Alinhamento `v0.11.27`:**
  - `nexo-daemon`, `nexo-embed` e `nexo-fs-core` (`v0.11.27`) compartilham um único **Cargo Workspace**.
  - Como `nexo-daemon` detém o SQLite (escritor único), MMF Seqlock, Overlay DirectComposition/WGC e contratos IPC, o shell visual `nexo-ui` permanece **100% substituível** no futuro (ex.: se Tauri v3 adotar Chromium/QtWebEngine ou `wry` concluir GTK4 + WebKitGTK 6.0 estável).

---

## 2. Topologia dos 5 Processos & Contratos de IPC

```text
[Nexo.PrivilegeHost / nexo-helper]  (SYSTEM / root — apenas verbos tipados allowlisted; ausente no Portátil)
          ▲ Named Pipe (SDDL + Logon SID + HMAC) / Unix Socket (SO_PEERCRED + Polkit)
          ▼
[nexo-daemon (Rust)]                (Medium Integrity / não-root — 24/7 na bandeja: 7–12 MB, EcoQoS/SCHED_IDLE)
  │  ├─ Escritor único SQLite, Hot-Loop Sensores/CUSUM, Watchdogs, Heartbeat PWM 5 s, Leases P9 15 s
  │  ├─ Overlay DirectComposition (WS_EX_NOREDIRECTIONBITMAP) + WGC Cross-GPU (windows-rs)
  │  └─ Janela Skeleton Win32/Direct2D (< 15 ms) + Servidor E2EE LAN (Companion Mobile)
  │
  ├── MMF Seqlock (320 B + Anel Delta 64 KiB) + Pipe/Socket ──► [nexo-ui (Electron-on-Demand)]
  │                                                              (0 MB fechado; destruído após 30 s minimizado)
  │                                                              (utilityProcess → MessagePort Main World → SAB SoA 1,25 MiB)
  │
  ├── Stdio JSON-RPC/NDJSON + SQLite query_only=ON ───────────► [cortex-worker (Headless ASAR)]
  │                                                              (0 MB ocioso; acorda só sob evento raro; runAsNode=FALSE!)
  │
  └── Stdin/Stdout binário ───────────────────────────────────► [nexo-embed (Rust ort int8 256d)]
                                                                 (0 MB ocioso; acorda em lote >= 16 textos ou busca)
```

### 2.1 Segurança Obrigatória do `cortex-worker` (Zero LOLBin)
- **PROIBIDO** usar `ELECTRON_RUN_AS_NODE=1` ou reativar `electronFuses.runAsNode`.
- `package.json` deve manter/endurecer as fuses:
  - `runAsNode: false`
  - `enableNodeOptionsEnvironmentVariable: false`
  - `enableNodeCliInspectArguments: false`
  - `onlyLoadAppFromAsar: true`
  - `enableEmbeddedAsarIntegrityValidation: true`
- **Execução segura:** quando um evento raro exige raciocínio LLM/MCP/QuickJS-WASI (fora de quando a UI já está aberta), `nexo-daemon` dispara o próprio executável assinado em modo restrito interno (`nexo-ui --nexo-cortex-worker --disable-gpu`, que aceita **exclusivamente** o entrypoint validado dentro do `app.asar`, sem `BrowserWindow`, lê SQLite com `PRAGMA query_only=ON`, devolve mutações pela fila única do `nexo-daemon` e encerra com `exit(0)`).
- Todo monitoramento periódico de 10 min sem evento (amostragem, CUSUM, rollups) roda **100% dentro do `nexo-daemon` em Rust** (duty cycle JS `< 0,01%`, RAM média 24 h `~11 MB`).

### 2.2 Motor RAGE Zero-GC (`60–240 fps`, Sem Violação do V8 Memory Cage)
1. `nexo-daemon` atualiza o MMF Seqlock (`320 B` estado instantâneo + anel delta `64 KiB`).
2. Na abertura de `nexo-ui`, o `utilityProcess` lê o snapshot inicial único de `1,25 MiB` e transfere um `MessagePort` diretamente ao **main world** do renderer (evitando cópia dupla do `contextBridge` e sem `napi_create_external_arraybuffer`).
3. Em regime contínuo, trafegam apenas **deltas de `4–16 KiB/quadro`** (`~0,2–0,9 MiB/s` vs. `75–300 MiB/s`), escritos diretamente no `SharedArrayBuffer` SoA pré-alocado e lidos pelos Web Workers em `O(1)`.

### 2.3 Reidratação Zero Flash Branco & Mitigação de Cold Start sob Defender
- **Janela de graça:** manter `nexo-ui` oculto por **30 s** após minimizar; passado esse tempo, destruir 100% do processo Electron (`0 MB`).
- **Skeleton nativo (`< 15 ms`):** ao reabrir pela bandeja/hotkey, `nexo-daemon` exibe imediatamente uma janela skeleton Win32/Direct2D (ou superfície nativa Linux) com geometria e paleta `studio`/`scenic` enquanto `nexo-ui` (empacotado em bundle único sem os 80 `<script>` síncronos) inicializa sob:
  1. `DwmSetWindowAttribute(hwnd, DWMWA_CLOAK, &TRUE, sizeof(BOOL))`
  2. `DWMWA_USE_IMMERSIVE_DARK_MODE = TRUE`, `DWMWA_CAPTION_COLOR`, `DWMWA_BORDER_COLOR`, `backgroundColor` opaco
  3. Desbloqueio `DWMWA_CLOAK = FALSE` somente após `ready-to-show` + primeiro `requestAnimationFrame`
- **Legitimidade:** assinatura Authenticode / SignPath / MSIX obrigatória (nunca pedir exclusão no Microsoft Defender).

---

## 3. Overlay Externo MPO-Safe & Captura WGC Cross-GPU (`windows-rs`)

- **Overlay no `nexo-daemon` (`~18–28 MB` com Electron 100% fechado):**
  - Estilo obrigatório: `WS_EX_NOREDIRECTIONBITMAP | WS_EX_TRANSPARENT | WS_EX_NOACTIVATE | WS_EX_TOPMOST | WS_EX_TOOLWINDOW` (jamais `WS_EX_LAYERED` no caminho quente).
  - Swapchain via `IDCompositionDevice::CreateSwapChainForComposition` ou `IPresentationFactory`/`IPresentationManager` (Win11 `>= 22000.194`) com superfície D3D11 `displayable` para alocação em plano **MPO** preservando **Hardware Composed: Independent Flip**.
  - **Vigilância anti-degradação:** combinar `IDXGIOutput2::SupportsOverlays` + `IDXGIOutput3::CheckOverlaySupport` + ETW passivo (`Microsoft-Windows-Dwm-Core` / `DXGKRNL` no broker); se os pipes MPO se esgotarem e o jogo cair para `Composed: Flip`, auto-ocultar ou alertar.
  - **Invariantes Anti-Cheat:** **PROIBIDO** `WDA_EXCLUDEFROMCAPTURE`, **PROIBIDO** loop agressivo de `SetWindowPos(HWND_TOPMOST)` e **PROIBIDO** `OpenProcess` em processos de jogos ou anti-cheats.
- **Captura WGC Cross-GPU:**
  - Resolver `HMONITOR` via `IDXGIOutput::GetDesc().Monitor` e instanciar `ID3D11Device` no **adaptador LUID proprietário da saída** (previne crash NVIDIA branch 600 em `nvpresent64.dll`).
  - Usar `Direct3D11CaptureFramePool::CreateFreeThreaded`, consentimento `GraphicsCaptureAccessKind::Borderless` para `IsBorderRequired = false`, leitura CPU direta via `Map()` (`< 1,2 ms`) e **watchdog independente de `FrameArrived`** (contornando interrupção em tela estática na Build `26100+`).

---

## 4. Engenharia "Zero Perturbação" (Orçamento C6/C10 & Timer Resolution)

| Sistema | Contrato Obrigatório do `nexo-daemon` | Proibições Absolutas |
| :--- | :--- | :--- |
| **Windows 10/11 (`24H2–26H2`)** | Chamada **única** `SetProcessInformation(ProcessPowerThrottling)` com bitwise OR `EXECUTION_SPEED (0x1) \| IGNORE_TIMER_RESOLUTION (0x4)` (fallback para `0x1` apenas se erro `87` no Win10; não chamar `GetProcessInformation`). Parear com `BELOW_NORMAL_PRIORITY_CLASS` (`IDLE` em jogos) + `MEMORY_PRIORITY_VERY_LOW`. Usar `SetWaitableTimerEx` (`TolerableDelay` `500–2000 ms` / `15–30 s`) e `SetCoalescableTimer`. | Proibido chamadas separadas de `SetProcessInformation`, proibido `timeBeginPeriod`, proibido `CREATE_WAITABLE_TIMER_HIGH_RESOLUTION` em loops contínuos. |
| **Linux (`6.8–6.12+`)** | `prctl(PR_SET_TIMERSLACK, 250_000_000)` em toda thread de fundo (`TimerSlackNSec=250ms`); usar `epoll_wait` sob timer slack (drenar `read()` 8 B se usar `timerfd` com `EPOLLET`); cgroup v2 de usuário `cpu.idle = 1` (**sem** escrever `cpu.weight` após ativar `cpu.idle`) + `ioprio_set(IOPRIO_CLASS_IDLE)`. `io_uring` opcional apenas com `DEFER_TASKRUN` e fallback `EPERM` → `epoll`. | Proibido `IORING_SETUP_SQPOLL`, `IORING_SETUP_IOPOLL`, políticas real-time (`SCHED_FIFO`/`SCHED_RR`) e timer slack padrão de `50 µs`. |

---

## 5. Modo Portátil Zero-Trace, SQLite em Mídia Removível & Fronteira Sem-Admin

### 5.1 Detecção de Mídia & Perfis SQLite (`SQLite >= 3.51.3` obrigatório)
Ativado por sentinela `nexo.portable` ao lado do binário (`./data/` relativo, zero escrita no Registro/`%AppData%`). A detecção automática de mídia removível **nunca** confia apenas em `GetDriveTypeW()`: combina `GetDriveTypeW == DRIVE_REMOVABLE` **OU** `GetVolumeInformationW ∈ {FAT32, exFAT}` **OU** `IOCTL_STORAGE_QUERY_PROPERTY(BusTypeUsb)` (Windows), e `statfs(MSDOS_SUPER_MAGIC)` / mount exFAT / `/sys/block/<dev>/removable == 1` / barramento USB (Linux).

| Parâmetro | Perfil A — Pendrive FAT32/exFAT | Perfil B — SSD USB NTFS/ext4 | Perfil C — Disco Interno Fixo |
| :--- | :--- | :--- | :--- |
| `journal_mode` | **`DELETE`** (zero `-shm`/`-wal`) | `WAL` (após `locking_mode=EXCLUSIVE`) | `WAL` |
| `synchronous` | **`EXTRA` (3)** | `FULL` (2) | `NORMAL` (1) ou `FULL` (2) |
| `locking_mode` | `NORMAL` | **`EXCLUSIVE`** (antes do 1º acesso) | `NORMAL` (escritor único + `query_only`) |
| `temp_store` / `mmap_size` | `MEMORY` / **`0`** | `MEMORY` / **`0`** | `MEMORY` / `256 MiB` |
| Ejeção & Escrita | Coalescência em RAM (flush `60–300 s`), `WM_DEVICECHANGE(DBT_DEVICEQUERYREMOVE)`, backup só via Online Backup API / `VACUUM INTO`. | `wal_autocheckpoint=100`, `TRUNCATE` em idle, `WM_DEVICECHANGE`. | `wal_autocheckpoint=1000`, `busy_timeout=5000`, auto-cura 3 estágios. |

### 5.2 Fronteira Sem-Admin dos 12 Pilares (Alimenta *Aha! Moment* `< 30 s` e Modo Portátil)
- **100% Sem-Admin (Medium Integrity / usuário padrão):**
  - **P1:** auditoria `.vhdx` em `%LOCALAPPDATA%` / `HKCU\...\Lxss` e edição opt-in de `.wslconfig` (`wsl --shutdown` **nunca** automático — Fronteira #3; compactação real usa `CompactVirtualDisk` no Broker; **proibido** tocar em `C:\Windows\Installer`).
  - **P2:** EDID via `QueryDisplayConfig + SetupDiOpenDevRegKey(..., KEY_READ)` / `/sys/class/drm/card*-*/edid`; `GET_ADVANCED_COLOR_INFO_2` (tipo `15`, build `>= 26100`, `activeColorMode == 2`, vigiando bug ACM pós-wake); WHEA 18/19 (`System` log).
  - **P3:** leitura RPM/Temp (`hwmon`/NVML); alternativa sem-admin ao SleepStudy via `EvtQuery` (`Microsoft-Windows-Kernel-Power` IDs `506/507/566/105/42/41`) + `CallNtPowerInformation` / Linux `/sys/power/`.
  - **P4:** MTR (`IcmpSendEcho2Ex` / `SOCK_DGRAM + IPPROTO_ICMP`), OpenWrt `/ubus` opt-in; Radar Wi-Fi `WlanGetNetworkBssList` exige consentimento explícito (`AppCapability("wiFiControl")` → `WiFiAdapter::RequestAccessAsync()` somente após clique do usuário).
  - **P5:** Carga fantasma (`GetLastInputInfo` / Wayland idle), `HKCU\StartupApproved\Run` (12 bytes), tarefas do usuário, Authenticode, `systemd --user`.
  - **P6, P7, P9, P10, P11, P12:** Markov/evicção `keep_alive: 0`; leitura `powrprof`/`/sys`; `ProcessMemoryPriority`/`EcoQoS`/`ioprio_set` em processos do mesmo usuário (P9 de rede mantém as **3 camadas nativas sem driver WFP de terceiros**); NVMe SMART via `IOCTL_STORAGE_QUERY_PROPERTY(dwDesiredAccess = 0)` em `stornvme.sys` + `WHEA 17` + Linux `udisks2 >= 2.10`; motor MOBO 4D e Auto-Higiene sobre alavancas disponíveis.
- **Degradação explícita sem UAC (exige Broker instalado):** `FSCTL_READ_USN_JOURNAL`/`fanotify` global, `CompactVirtualDisk` (`virtdisk.dll`), escrita V/F GPU, controle PWM SuperIO/PawnIO, `powercfg /sleepstudy` completo, WMI `root\subscription`/IFEO, `wsb.exe`/Btrfs-ZFS, PMU kernel (`SeSystemProfilePrivilege`), P9 em outros usuários / Linux `BPF_PROG_TYPE_CGROUP_SKB`, SuperIO PSU/MSR/ReTrim.

---

## 6. Os 7 PoCs Mínimos (1 Dia Cada) — Portão Obrigatório Antes de Congelar

Nenhum PR de implementação do Horyzon será aberto antes de validar estes 7 PoCs em hardware real (Win10/11 `24H2+` + Linux Wayland/NVIDIA):

1. **PoC 1 — Reidratação + Zero Flash + Skeleton (`Dia 1`):** `nexo-daemon` Rust + `nexo-ui` bundle único sob `DWMWA_CLOAK` + morte após 30 s. **Gate:** bandeja `<= 12 MB`; reidratação NVMe `<= 450 ms`; skeleton `< 15 ms`; `0` frames brancos a 120 fps; Drag & Drop UIPI intacto.
2. **PoC 2 — Motor RAGE Delta MessagePort 240 Hz (`Dia 2`):** MMF Seqlock → `utilityProcess` → `MessagePort` (*main world*) → `SharedArrayBuffer` SoA com **A Vila** a 240 Hz (Win + Linux Wayland 150% DPI NVIDIA). **Gate:** `p99 IPC < 0,5 ms`; `0` pausas major GC em 15 min; nitidez sem blur a 150% DPI.
3. **PoC 3 — Overlay DirectComposition + WGC 24H2 (`Dia 3`):** `WS_EX_NOREDIRECTIONBITMAP` + DComp `displayable` + WGC `CreateFreeThreaded` em laptop híbrido e desktop 24H2 auditado por PresentMon 2.x. **Gate:** jogo mantém `Hardware Composed: Independent Flip`; WGC não trava em tela estática na build `26100+`; `Map() < 1,2 ms`; `0` handles no processo do jogo.
4. **PoC 4 — Zero Perturbação `C6`/`C10` (`Dia 4`):** `nexo-daemon` 10 min ocioso (Win11 com `GlobalTimerResolutionRequests=1` + Linux 6.12 `PR_SET_TIMERSLACK=250ms` + `cpu.idle=1`). **Gate:** `powercfg /energy` com `0` pedidos de timer; `NtQueryTimerResolution = 156.250`; CPU `< 0,05%`; delta `Pkg%pc10/C6 <= 0,5%`.
5. **PoC 5 — `cortex-worker` Seguro (`runAsNode: false`) + `nexo-embed` Rust `ort` (`Dia 5`):** testar `--nexo-cortex-worker` dentro do `app.asar` protegido por *ASAR Integrity Fuse* + `nexo-embed` int8 em lote de 32 memórias. **Gate:** ciclo `< 450 ms`; lote 32 embeddings `< 60 ms`; RAM retorna a `<= 12 MB` pós-`exit(0)`; paridade ranking `top-5 = 100%` contra `v0.11.26`; `ELECTRON_RUN_AS_NODE=1` confirmado **bloqueado**.
6. **PoC 6 — Tortura de Pendrive FAT32/exFAT (`Dia 6`):** 20 remoções físicas abruptas sem ejeção sob Perfil A + teste `WM_DEVICECHANGE` + detecção `BusTypeUsb` em SSD USB (`DRIVE_FIXED`). **Gate:** `PRAGMA integrity_check = ok` em 20/20 (ou recuperação automática via snapshot `VACUUM INTO`); `0` `SIGBUS`/`IN_PAGE_ERROR`.
7. **PoC 7 — Bateria Sem-Admin dos 12 Pilares (`Dia 7`):** binário único `asInvoker` em conta Standard User (Win11 24H2 + Linux). **Gate:** 100% das sondas sem privilégio retornam dados válidos; 100% das sondas privilegiadas degradam *fail-closed* sem disparar UAC.
