# Nexo Horyzon 1.0.0 — Espaço de Formulação Arquitetural (`docs/horyzon/`)

> [!CAUTION]
> **PAREDE RÍGIDA — PRESENTE (`v6.1`) vs. FUTURO (`Horyzon 1.0.0`)**
>
> **Atenção, Claude Code (e qualquer agente de execução):**
> Todo o conteúdo desta pasta (`docs/horyzon/`) pertence exclusivamente à **próxima geração do Project-Nexo (pós-`v0.11.26`)**.
>
> Durante toda a execução da linha congelada **`v6.1` (`v0.11.17` → `v0.11.26`, `PR 17.1` → `PR 27.4`)**:
> - **PROIBIDO** antecipar, implementar, importar ou misturar qualquer funcionalidade, contrato IPC, tabela SQLite, verbo de broker ou tela descrita nesta pasta nos PRs da `v6.1`.
> - **PROIBIDO** reabrir ou alterar o plano congelado da `v6.1` (`docs/plano-mestre-cerebro-v6-1-definitivo.md` e `docs/roteiro-prs-55-fatias-v6-1.md`) com base em discussões daqui.
> - **Recomendação de isolamento:** enquanto a linha `v6.1` estiver em execução, mantenha `docs/horyzon/` listado no `.claudeignore` para economizar contexto/tokens e evitar vazamento de escopo. O consumo pelo **Claude Code** só é liberado após o fechamento/tag da `v0.11.26` e aprovação formal do criador (**Samuel / `Samuklvm`**).

---

## 1. Para que serve esta pasta

`docs/horyzon/` é o diretório oficial e isolado no Git dedicado à **pesquisa, formulação arquitetural, desenho de produto, especificação de contratos técnicos e planejamento de marcos** do **Nexo Horyzon 1.0.0** — a evolução definitiva do **Nexo Device Care** (`GPL-3.0-only`).

O Nexo Horyzon 1.0.0 **parte do pressuposto de que toda a fundação da linha `v6.1` (`v0.11.17` → `v0.11.26`) já estará concluída e estável** (694 itens / 55 PRs, incluindo broker `Nexo.PrivilegeHost` sem UI elevada, `utilityProcess` + RAGE Zero-GC, SQLite canônico + CoALA, Escudo Anti-Alucinação em 9 camadas, Drivers 7 camadas, Forja em 3 níveis, UI Dual `studio`/`scenic` sem AI slop e **A Vila** em Durable Objects Free).

Aqui unificamos, sem reinventar a `v6.1`, duas grandes frentes:
1. **Os 12 Pilares do Horizonte `v7.0+` (P1–P12):** engenharia profunda de SO, silício, termodinâmica, rede, segurança passiva, microarquitetura PMU, envelopamento dinâmico *around-the-apps*, física profunda, MOBO 4D (Pareto) e Arena v2 a US$ 0.
2. **As 6 Frentes de Excelência de Produto & Plataforma:** Shell ultraleve (*Electron-on-Demand* vs. Rust + Tauri v2, alinhado ao `v0.11.27`), *Aha! Moment* < 30 s + 3 Camadas de Profundidade, acabamento nível Apple/Linear + Modo Portátil, Jarvis por Voz 100% Local + Companion Mobile E2EE, SDK comunitário QuickJS-WASI e Supply Chain/HIL (SBOM, SLSA, builds reprodutíveis).

---

## 2. Modelo Operacional do Trio (Uso no Dia a Dia)

O Git (`docs/`) é a **única fonte oficial de verdade**. Nenhuma decisão tomada em sessões isoladas de chat ou IDE vale para os demais agentes enquanto não estiver consolidada e commitada aqui.

| Papel | Responsável | Como atua nesta pasta (`docs/horyzon/`) | Limites estritos |
| :--- | :--- | :--- | :--- |
| **Criador / Mantenedor** | **Samuel (`Samuklvm`)** | Define prioridades, aprova decisões arquiteturais (ADRs), sincroniza relatórios do Gemini, executa commits/merges e autoriza a virada pós-`v0.11.26`. | Mantém a parede rígida entre `v6.1` e Horyzon ao alternar agentes. |
| **Arquiteto de Formulação** | **Antigravity** *(APIs Gemini + Claude)* | Cria, estrutura e evolui as especificações numeradas (`01`–`04`), consolida os achados do Gemini Deep Research, mantém o mapa de status e lista perguntas técnicas pendentes. | **Nunca** edita documentos congelados da `v6.1`; correções mínimas/pontuais no código só quando pedidas explicitamente e em commit separado. |
| **Laboratório de Pesquisa Profunda** | **Gemini + Deep Research** | Valida APIs reais, IOCTLs, restrições Win11 `24H2–26H2` / Linux `6.8–6.12+`, VBS/HVCI, anti-cheats, benchmarks teóricos, quotas US$ 0 e supply chain. Abastece esta pasta com dossiês técnicos verificados. | Não substitui o Git como fonte de verdade; cada dossiê deve ser arquivado ou incorporado em `docs/horyzon/`. |
| **Engenheiro de Execução** | **Claude Code** | **Somente leitura futura (bloqueado durante `v6.1`).** Passa a consumir os contratos aprovados desta pasta apenas após conclusão da `v0.11.26` e autorização formal do Samuel. | **Zero** antecipação de itens do Horyzon durante `PR 17.1` → `PR 27.4`. Preserva memórias (**A Vila**), `.claudeignore` e `.claude/settings.json`. |

### Ciclo de Vida de Cada Especificação

```text
[1. Rascunho]          → Antigravity estrutura o problema, trade-offs e perguntas em aberto
[2. Pesquisa Profunda] → Gemini Deep Research valida APIs/SO/limites reais e devolve evidências
[3. Consolidação]      → Antigravity incorpora evidências, fecha contratos e atualiza o documento
[4. Aprovação]         → Samuel revisa e marca como Aprovado no mapa abaixo
[5. Execução]          → Claude Code implementa em PRs atômicos (somente pós-v0.11.26)
```

---

## 3. Invariantes Inegociáveis do Nexo Horyzon 1.0.0

Toda proposta escrita em `docs/horyzon/` deve obedecer integralmente às regras já consolidadas no dossiê fundador (`nexo-horyzon-contexto-total.md`):

1. **Filosofia *Around-the-Apps*:** Jamais alterar configurações internas, bancos internos, flags ou executáveis de aplicativos de terceiros. Toda otimização atua no SO, kernel, silício, termodinâmica, armazenamento, drivers, energia e rede ao redor dos apps — com prova estatística, *fail-closed* e reversibilidade total.
2. **As 5 Fronteiras Rígidas:**
   - **BIOS/UEFI e BCD:** zero edição de `bcdedit` sob BitLocker/Secure Boot (`boot-guard.cjs`) e zero flash automático de BIOS/UEFI ou gravação permanente de voltagens.
   - **Defesas do SO e Anti-Cheats:** nunca desativar Defender, VBS, HVCI, Secure Boot, Smart App Control, Windows Update ou `DoSvc`; nunca injetar, abrir handles ou interferir em anti-cheats (`vgk.sys`, `vgc.exe`, EAC, BattlEye, FACEIT, Ricochet).
   - **Dados Pessoais & Fechamento Forçado:** zero indexação de nomes/conteúdo de arquivos pessoais, zero remoção rotineira de caches de shader saudáveis e zero fechamento forçado de apps (`bForceAppsClosed=FALSE`).
   - **Custo de Nuvem US$ 0,00/mês:** 0% de escritas extras no Cloudflare D1; todo ciclo 24/7 usa modelos grátis/locais; APIs pagas apenas por opt-in explícito com teto.
   - **Redes Corporativas & Falha Física:** nunca sobrescrever DNS de Active Directory, proxy corporativo ou políticas GPO/Intune; diante de falha física (PSU, RAM, VRM, SSD), reverter tweaks de software e emitir laudo para garantia.
3. **Identidade Visual & Preservação da Vila:**
   - Dualidade estrita: `data-ui-mode="studio"` ( precisão Linear/Raycast, `oklch()`, `IBM Plex Sans Variable` + `JetBrains Mono`) vs. `data-ui-mode="scenic"` (indexador alfa bruto `sharp`, zero *AI slop*).
   - **A Vila (estilo *Stardew Valley*)** preservada 100% integralmente conforme a árvore de memórias mantida entre Samuel, Claude e ChatGPT.
4. **Modularidade & i18n:**
   - Módulos novos/refatorados com `150–350` linhas (teto absoluto `450` linhas via `scripts/check-size.cjs`).
   - Paridade nos **10 idiomas** (`pt-BR, en, es, fr, de, it, ja, ko, zh-CN, ru`) com `locales/pt-BR.json` como fonte única (`tests/i18n-parity.test.cjs`).

---

## 4. Mapa de Arquivos de `docs/horyzon/`

> **Nota de Evolução Contínua (Documento Vivo):** nenhum arquivo desta pasta é definitivo enquanto a linha `v6.1` estiver em execução. Todo o plano — consolidado em [`00-plano-mestre-horyzon-vivo.md`](./00-plano-mestre-horyzon-vivo.md) — é atualizado continuamente entre Samuel, Antigravity e Gemini Deep Research até o congelamento pós-`v0.11.26`.
>
> **Nota sobre `horizonte-v7-definitivo.md`:** Na data de criação desta pasta (`v0.11.16`), `horizonte-v7-definitivo.md` ainda não foi commitado em `docs/`. Quando o arquivo for importado para o repositório, salve-o **diretamente em `docs/horyzon/horizonte-v7-definitivo.md`** (sem manter cópia duplicada na raiz de `docs/`) para preservar uma única fonte de verdade sem divergências.

| Arquivo | Papel no Planejamento | Responsável Principal | Status Atual |
| :--- | :--- | :--- | :--- |
| [`README.md`](./README.md) | Guia oficial de governança, parede rígida e mapa da pasta | Antigravity | ✅ Ativo |
| [`00-plano-mestre-horyzon-vivo.md`](./00-plano-mestre-horyzon-vivo.md) | **Plano Mestre Vivo (`rev. 0.1`):** visão unificada dos 8 ADRs, topologia de 5 processos, orçamento `US$ 0`, ajuste transversal P12 e **Backlog Onda 2 (`W2-1` → `W2-10`)** | Antigravity + Samuel | 🔄 Vivo (`rev. 0.1`) |
| [`nexo-horyzon-contexto-total.md`](./nexo-horyzon-contexto-total.md) | Dossiê fundador: estado real `v0.11.16`, resumo congelado `v6.1`, 12 Pilares e 6 Frentes | Samuel / Consolidado | ✅ Importado |
| `horizonte-v7-definitivo.md` | Base técnica detalhada dos 12 Pilares (`P1–P12`), 36 módulos, 12 verbos de broker, 9 tabelas WAL e 10 Chaos Tests | Gemini Deep Research | ⏳ Pendente de importação |
| [`01-arquitetura-shell-e-runtime.md`](./01-arquitetura-shell-e-runtime.md) | **ADR-001 (GO: `nexo-daemon` Rust + `Electron-on-Demand`, NO-GO: Tauri v2 único):** 5 processos, RAGE Zero-GC, Overlay DComp/WGC, C6/C10, Modo Portátil & 7 PoCs | Antigravity + Gemini | 🔄 Vivo (aguarda 7 PoCs) |
| [`02-experiencia-produto-e-camadas.md`](./02-experiencia-produto-e-camadas.md) | **ADR-005 (Verificador `< 5 ms` + Cirurgia Causal GDRC/BOCPD), ADR-006 (*Aha! Moment* `< 30 s`, Anti-Scareware, 3 Camadas, Pareto 4D, DPI/A11y/Fuzzy/Audio), ADR-002 (Voz Local) & ADR-003 (PWA WebRTC/Noise/Push E2EE)** | Antigravity + Gemini | 🔄 Vivo (aguarda PoCs 8, 9, 11) |
| [`03-sdk-comunitario-e-supply-chain.md`](./03-sdk-comunitario-e-supply-chain.md) | **ADR-007 (SDK `wasmtime 48 LTS` + `quickjs-ng`, Galeria Cloudflare Pages Free sem R2, TUF `tough`, `apca-w3` fora de banda) & ADR-008 (SBOM sem Trivy, SLSA L3 offline, Bit-for-Bit, Auto-Auditoria, HIL & Chaos `#23–#28`)** | Antigravity + Gemini | 🔄 Vivo (aguarda PoC 12) |
| [`04-roadmap-horyzon-1-0-0.md`](./04-roadmap-horyzon-1-0-0.md) | **ADR-004 (`DR-B`: 9 inclusões 1.0.0, 2 adiamentos 1.1, 2 descartes, 16 verbos broker, RC-RLS + ECMA-418-1)** + marcos `1.0.0-pre` → `GA`, **12 PoCs** e **28 Chaos Tests** | Antigravity + Samuel | 🔄 Vivo (aguarda 12 PoCs) |
| [`pesquisa/prompts-deep-research-horyzon.md`](./pesquisa/prompts-deep-research-horyzon.md) | Bateria de 5 Super-Prompts (`DR-A` a `DR-E`) executados no **Gemini Deep Research** | Antigravity + Gemini | ✅ Concluído (`5/5`) |
| [`pesquisa/DR-A-shell-runtime-zero-overhead.md`](./pesquisa/DR-A-shell-runtime-zero-overhead.md) | Relatório consolidado + Auditoria Crítica de `DR-A` (51 págs., 221 fontes, 5 correções vinculantes) | Gemini + Antigravity | ✅ Auditado |
| [`pesquisa/DR-B-fisica-topologia-termodinamica.md`](./pesquisa/DR-B-fisica-topologia-termodinamica.md) | Relatório consolidado + Auditoria Crítica de `DR-B` (44 págs., 172 fontes, 5 ajustes vinculantes) | Gemini + Antigravity | ✅ Auditado |
| [`pesquisa/DR-C-cognicao-e-experiencia.md`](./pesquisa/DR-C-cognicao-e-experiencia.md) | Relatório consolidado + Auditoria Crítica de `DR-C` (63 págs., 161 fontes, 5 correções vinculantes + 3 bugs corrigidos) | Gemini + Antigravity | ✅ Auditado |
| [`pesquisa/DR-D-voz-local-e-companion-e2ee.md`](./pesquisa/DR-D-voz-local-e-companion-e2ee.md) | Relatório consolidado + Auditoria Crítica de `DR-D` (42 págs., 197 fontes, 6 correções vinculantes) | Gemini + Antigravity | ✅ Auditado |
| [`pesquisa/DR-E-sdk-supply-chain-hil.md`](./pesquisa/DR-E-sdk-supply-chain-hil.md) | Relatório consolidado + Auditoria Crítica de `DR-E` (67 págs., 215 fontes, 6 correções vinculantes) | Gemini + Antigravity | ✅ Auditado |

### Fronteira Explícita com os Documentos da Raiz `docs/`

```text
docs/
  plano-mestre-cerebro-v6-1-definitivo.md   ← [CONGELADO] Execução ativa do Claude Code (v0.11.17 → v0.11.27)
  roteiro-prs-55-fatias-v6-1.md             ← [CONGELADO] 55 PRs atômicos do Claude Code (PR 17.1 → PR 27.4)
  horyzon/                                  ← [ISOLADO]   Formulação futura (Antigravity + Gemini)
```

---

## 5. Checklist de Governança & Commits Limpos Entre Agentes

Execute esta verificação **sempre** antes de encerrar uma sessão no Antigravity e alternar para o Claude Code (ou vice-versa):

- [ ] **Escopo estrito:** `git status` mostra apenas arquivos dentro de `docs/horyzon/` (nenhuma edição acidental em `docs/plano-mestre-*`, `docs/roteiro-prs-*`, `main.cjs`, `src/` ou `electron/`).
- [ ] **Separação de commits:** se o Samuel tiver solicitado uma correção mínima/pontual no código-fonte, ela está em um **commit separado** do commit de documentação em `docs/horyzon/`, com `npm test` (e guardrails `check-size.cjs`, `i18n-parity.test.cjs`, `security-static.test.cjs` quando disponíveis) passando 100%.
- [ ] **Commit atômico antes da troca:** não deixar alterações não commitadas (*working tree* sujo) ao alternar para o Claude Code. Padrão sugerido:
  - `docs(horyzon): <resumo objetivo da adição ou atualização>`
- [ ] **Tabela de status atualizada:** refletir neste `README.md` qualquer documento importado, promovido para pesquisa Gemini, validado ou aprovado.
- [ ] **Zero segredos:** nunca colar tokens, PATs, chaves OAuth ou senhas em arquivos de `docs/horyzon/`.

> [!IMPORTANT]
> **Lembrete de ações operacionais do criador (fora do Git — prazo crítico 23/12/2026):**
> Conforme registrado no topo de [`nexo-horyzon-contexto-total.md`](./nexo-horyzon-contexto-total.md), verificar até **23/12/2026** a restauração/dependência do projeto Google Cloud `project-nexo-device-care`, além do registro individual gratuito na Microsoft Store e configuração de `WINGET_TOKEN` / `SITE_DISPATCH_TOKEN` no GitHub.
