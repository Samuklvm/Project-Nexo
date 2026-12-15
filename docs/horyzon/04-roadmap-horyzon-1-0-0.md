# 04 — Roadmap Unificado, Evolução dos 12 Pilares (`ADR-004`), PoCs & Chaos Matrix

**Status:** 🟡 Em Consolidação (`4/5` relatórios auditados: `DR-A` ✅, `DR-B` ✅, `DR-C` ✅, `DR-D` ✅ · aguardando apenas `DR-E` para fechamento final de fatias de PR)  
**Bases Consolidadas:** [`01-arquitetura-shell-e-runtime.md`](./01-arquitetura-shell-e-runtime.md) (`ADR-001`) · [`02-experiencia-produto-e-camadas.md`](./02-experiencia-produto-e-camadas.md) (`ADR-002`/`003`/`005`/`006`) · [`pesquisa/DR-B-fisica-topologia-termodinamica.md`](./pesquisa/DR-B-fisica-topologia-termodinamica.md) · [`pesquisa/DR-C-cognicao-e-experiencia.md`](./pesquisa/DR-C-cognicao-e-experiencia.md)  
**Alvos Primários de SO (atualizado dez/2026):** Windows 11 **`25H2` e `26H2`** (compatibilidade `24H2` Enterprise/LTSC e Windows 10 no Modo Portátil) + Linux kernel **`6.8–6.12+`** (Ubuntu, Fedora, Arch — X11 e Wayland).

---

## 1. `ADR-004` — Expansão Científica dos 12 Pilares (`DR-B`): Cortes de Escopo & Novos Contratos

### 1.1 Corte Rigoroso de Escopo (`9` no `1.0.0` · `2` no `1.1` · `2` Descartes Permanentes)
- **Incluídos no Nexo Horyzon `1.0.0` (acoplados aos 12 Pilares `P1–P12`, rodando no `nexo-daemon` Rust ou via 4 verbos `read-only` do Broker):**
  1. **1.1 — Queda Silenciosa DirectFlip/MPO + Atribuição Conservadora de Overlay** (acoplado a P2/Overlay `ADR-001`): ETW `DxgKrnl` + `Dwm-Core` (PresentMon 2.x) + gatilho Sessão 0 → Sessão 1 (`EnumWindows` / `DwmGetWindowAttribute` em `±250 ms`, janela cobrindo `>= 99%` viewport por `>= 3 s`); Linux `drmModeGetPlane` (`CAP_SYS_ADMIN`) + leitura passiva Gamescope `--stats-path`. Proibido alterar chaves de registro MPO.
  2. **2.1 — PCIe Link Downgrade Silencioso** (100% Zero-Admin): compara contra $\min(\text{EndpointMax}, \text{UpstreamRootPortMax})$ com **Gate Anti-ASPM** (`>= 3` amostras em `500 ms` sob `GPU Busy >= 35%` ou I/O NVMe sustentado) e respeito a `D3cold` (`power/runtime_status == suspended`) no Linux.
  3. **2.2 — RAM Mal Configurada (XMP/EXPO, Single-Channel, Flex Mode):** SMBIOS Type 17/20 (`GetSystemFirmwareTable('RSMB')` Zero-Admin no Win) + **leitura SPD estritamente *one-shot* no boot** (`topology.spd_oneshot`, zero polling SMBus), excluindo LPDDR soldada e tratando 4 DIMMs DDR5 como informacional.
  4. **2.3 — Resizable BAR / SAM Inativo (`0%` FP, 100% Zero-Admin):** `CM_Get_First_Log_Conf(ALLOC_LOG_CONF)` (`ResType_MemLarge >= 1 GiB`) + SDKs / Linux `resource*_resize`, excluindo iGPU/eGPU Thunderbolt, com aviso bloqueante Legacy/MBR → GPT (Fronteira #1) e proibição de tocar em BitLocker ou `resource*_resize`.
  5. **2.4 — Bifurcação M.2/PCIe Observada & Downgrade/Colisão USB:** downgrade USB `3.x → 2.0` determinístico (`0%` FP), colisão isócrona/periódica só sobre `bAlternateSetting` ativo e sugestão de troca de porta apenas com `>= 2` controladores físicos xHCI distintos.
  6. **3.1a — Saúde Real de Bateria (`SoH` + Decaimento + Proxy $R_{\text{int,eff}}$ — 100% Zero-Admin):** via `IOCTL_BATTERY_QUERY_INFORMATION`/`STATUS` (evitando WMI `Get-CimInstance` bugado) e `/sys/class/power_supply/BAT*`; mediana `>= 7 dias` filtrando limites OEM 60%/80%; $R_{\text{int,eff}} \approx |V\cdot\Delta V/\Delta P|$ em degraus $\Delta P > 15\text{ W}$ em `<= 2 s`.
  7. **3.2 — USB-PD Negotiation Downgrade:** leitura exata em Watts no Linux (`ucsi-source-psy-*` Zero-Admin); no Windows, inferência híbrida passiva (balanço energético Zero-Admin + `power.ucsi_etw_watch` oportunista), **proibido criar `TestInterfaceEnabled = 1`** no UCSI.
  8. **4.1 — Modelo Térmico RC de 2ª Ordem Online (ARX(2,2) RLS 6 parâmetros no `nexo-daemon` a `2 Hz`, `< 5 µs`):** reduz em ~62,6% o efeito serra das ventoinhas sob **Envelope Fail-Closed em 4 Camadas**:
     - **(a) Hardware-First:** $T_j \ge T_{j,\max} - 8\text{ }^\circ\text{C}$, ou $T_j \ge T_{j,\max} - 12\text{ }^\circ\text{C}$ com $dT_j/dt > 4\text{ }^\circ\text{C/s}$, ou predição 4 s atingindo $T_{j,\max} - 8\text{ }^\circ\text{C}$ → `100%` PWM imediato;
     - **(b) Portão de Divergência:** $|e_k| > 3,0\text{ }^\circ\text{C}$ ou RMSE móvel `> 2×` baseline convergido por `>= 3` passos → `100%` PWM + alerta forense de bomba AIO parada / pasta térmica / radiador obstruído;
     - **(c) Portão Sensor Morto / `NaN` / `P(t)` Ausente:** retorno imediato à curva embarcada no chip + heartbeat 5 s + trava bomba AIO `>= 50%` + piso RTX 50 `30%`;
     - **(d) Anti-Windup:** atualizar $P_{\text{cov}} \in \mathbb{R}^{6\times 6}$ apenas quando $|\Delta P| > 2\text{ W}$ ou $|e_k| > 0,4\text{ }^\circ\text{C}$, com $\operatorname{tr}(P_{\text{cov}}) \le 5000$ e $\lambda = 0,990$.
  9. **4.2 — Calibração Acústica Opt-In (`ECMA-418-1` PR+TNR Diferencial) & Zonas de Exclusão de RPM ("Notches"):** captura PCM bruta a 48 kHz (`WASAPI AUDCLNT_STREAMOPTIONS_RAW` / PipeWire raw / `AudioWorklet` sem AEC/NS/AGC, 100% RAM volátil), Welch PSD (`4× FFT 8192 pts` Hann 50%), **Critério Triplo** (`PR/TNR >= limiar` **E** `Delta_vs_BaseRPM >= +6 dB` em `100–2500 Hz` rejeitando *coil whine* `> 3 kHz` **E** reincidência `±5%` RPM em varredura ascendente + descendente), máx. `2` notches/canal (`<= 12%` duty, histerese `>= 3 °C`), **desativação automática de todos os notches se $T_j \ge T_{j,\max} - 12\text{ }^\circ\text{C}$**.
- **Adiados formalmente para o `Horyzon 1.1`:**
  - **1.2 — Grafo Temporal Unificado USB 8 kHz + DPC/ISR + XRUN + VRR/LFC** (efeito-observador em ETW `USBXHCI` 8 kHz + ausência de sinalização cross-vendor LFC + assimetria NVIDIA Linux `drm_vblank_event`; exigirá captura forense sob demanda `15–60 s` e HIL dedicado).
  - **3.3 — Controle OEM de Handhelds (Steam Deck, ROG Ally, Legion Go)** (`asus-armoury` apenas Linux `6.19`, `lenovo-wmi-other` pós-`6.12`, alto risco de corrida com Armoury Crate SE/Legion Space/`asusd`/`hhd`/SteamOS; no `1.0.0` mantém telemetria genérica segura via `3.1a` + ADLX/amdgpu).
- **Descartados Permanentemente (Proibidos no Projeto):**
  - **3.1b — Detecção indireta de inchaço físico (*swelling*) de bateria via tensão/temperatura:** cientificamente inválida sem sensores físicos de pressão/deslocamento e cria risco crítico de falso negativo contra fuga térmica/incêndio. Banir afirmações sobre "inchaço" da UI.
  - **ECMA-418-2 (Modelo Auditivo de Sottek) sem microfone calibrado em dB SPL:** substituído permanentemente por **ECMA-418-1 (PR+TNR)**.

### 1.2 Superfície Total de Broker do Horyzon `1.0.0` (`16` Verbos Tipados)
Aos **12 verbos** especificados na base dos 12 Pilares (`horizonte-v7-definitivo.md`) adicionam-se **apenas 4 verbos estritamente `read-only`**:
- `display.etw_mpo_stream` · `topology.usb_descriptors` · `topology.spd_oneshot` · `power.ucsi_etw_watch`

---

## 2. Mapa Vivo de Marcos (`Horyzon 1.0.0-pre` → `1.0.0-GA`)

| Marco | Escopo Consolidado Até Agora | Pendente de `DR-E` |
| :--- | :--- | :--- |
| **`1.0.0-pre`** *(Fundação)* | **ADR-001:** `nexo-daemon` Rust (`7–12 MB`, `C6/C10`, Overlay DComp/WGC) + `Electron-on-Demand` (`30 s`, skeleton `< 15 ms`, `runAsNode: false`) + `nexo-embed` Rust `ort` + Modo Portátil (`nexo.portable`, SQLite Perfil A `>= 3.51.3`) + Desinstalador cirúrgico. | SBOM poliglota, SLSA Level 3 no auto-updater, builds reprodutíveis e bootstrap HIL (`DR-E`). |
| **`1.0.0-alpha`** *(Percepção & UX)* | Pilares read-only (`P1–P5`, `P8`, `P10`) + **ADR-004 (read-only):** `1.1`, `2.1`, `2.2`, `2.3`, `2.4`, `3.1a`, `3.2`. **ADR-006:** Coreografia *Aha! Moment* `< 30 s` Zero-Admin + Estatuto Anti-Scareware em CI + 3 Camadas (`ClaimEnvelope`/`DepthSlot`) + DPI fracionário (`125%–225%`, Sharp-Bilinear na Vila) + `0 fps → 240 Hz` zero-dGPU wake + APCA-W3/Machado + Chartability + `Ctrl+K` fuzzy 10 idiomas + Som procedural Web Audio (`0 KB`). | — *(escopo fechado)* |
| **`1.0.0-beta.1`** *(Atuação & Pareto)* | Atuadores fail-closed (`P2–P4`, `P6`, `P7`, `P9`, `P11`, `P12`) + **ADR-004 (térmico/acústico):** RC-RLS 2ª ordem (`4.1`) + `ECMA-418-1` & Notches (`4.2`). **ADR-005:** Verificador Simbólico Determinístico no `nexo-daemon` Rust (`< 5 ms`, Petri 1-Safe + Horn-SAT + Rollback DAG/DCC + CTL `recoveryAuthToken` + Student-$t$ CVaR + e-processo Wang 2026) + Cirurgia Causal Online (GDRC + 2-Wasserstein + BOCPD Float64 + `causal_regimes` + PCMCI+ local). **ADR-006:** Slider de Pareto 4D (`MoSH-Sparse` + `PAVED`/`Active-MoSH`). | — *(escopo fechado)* |
| **`1.0.0-beta.2`** *(Ubiquidade & SDK)* | **ADR-002:** Jarvis por Voz Local (`nexo-speech-worker` Job Object `< 1 s`, `sherpa-onnx` 10/10 idiomas `< 500 ms`, Matriz 4 níveis anti-cheat safe). **ADR-003:** Companion Mobile PWA WebRTC (`host/prflx` LAN `1–3 ms` + `SignalRoomDO` `0` escritas D1/SQLite + TURN disjuntor `850 GB` + Web Push E2EE iOS `26.5` + Noise `XXpsk3`/`IKpsk2` + Conselho Pessoal Multi-PC + **A Vila** no celular). | SDK Comunitário `QuickJS-WASI` (`theme`/`viz`/`diagnostic`, BLAKE3 + Ed25519/TUF + Galeria R2) + Inspetor Interno de Rede/Disco + Bundle de Autópsia (`DR-E`). |
| **`1.0.0-rc` → `GA`** *(Blindagem)* | Execução dos **11 PoCs mínimos** (1 dia cada) + 9 Portões de CI (`DR-C`) + **28 cenários de Chaos Testing** (`12` v6.1 + `10` v7.0+ + `6` Horyzon) + Matriz HIL (`Win11 25H2/26H2`, `Win10`, `Ubuntu`, `Fedora`, `Arch` X11/Wayland) + 10 idiomas + `check-size.cjs <= 450 L`. | Especificação executável dos 6 novos Chaos Tests + arquitetura segura do runner HIL (`DR-E`). |

---

## 3. Registro de PoCs Obrigatórios (1 Dia Cada — `11` Definidos Até o Momento)

- **PoC 1–7:** definidos em [`01-arquitetura-shell-e-runtime.md`](./01-arquitetura-shell-e-runtime.md) (Reidratação/Skeleton, RAGE 240 Hz, Overlay DComp/WGC, Zero Perturbação `C6/C10`, `cortex-worker` com `runAsNode: false` + `ort`, Tortura FAT32/exFAT, Bateria Sem-Admin).
- **PoC 8–9 & PoC 11:** definidos em [`02-experiencia-produto-e-camadas.md`](./02-experiencia-produto-e-camadas.md) (`PoC 8`: Voz Local 10 idiomas + `MeloTTS-ko` + evicção `< 1 s`; `PoC 9`: PWA WebRTC `host/prflx` iOS real + `Noise_XXpsk3` + `webpushd 500 ms`; `PoC 11`: Verificador Simbólico Rust/JS `< 5 ms` com 3 bugs auditados corrigidos + BOCPD Float64 10k passos + DPI `{1.0..2.25}` + CDP `0 fps` + APCA-W3/Machado + fuzzy 10 idiomas `< 2 ms` + `AudioContext.suspend()`).
- **PoC 10 — Termodinâmica RC-RLS + Psicoacústica `ECMA-418-1` + Topologia Zero-Admin (`Dia 10`):** validar em desktop + notebook Win11 `25H2/26H2` e Linux `6.12`: (a) solver RC-RLS no `nexo-daemon` Rust (`< 10 µs/passo`, redução `>= 40%` no trabalho PWM mantendo margem $T_{j,\max} - 8\text{ }^\circ\text{C}$ e disparo da guarda de divergência em teste de resíduo injetado); (b) dupla varredura `ECMA-418-1` rejeitando tom artificial estacionário de `5,2 kHz` (*coil whine*) e identificando ressonância acoplada à RPM; (c) Zero-Admin de `2.1` (Gate Anti-ASPM + `D3cold`), `2.2` (SMBIOS + SPD *one-shot*), `2.3` (ReBAR) e `3.1a` (SoH/$R_{\text{int}}$) com `0` falsos positivos.
