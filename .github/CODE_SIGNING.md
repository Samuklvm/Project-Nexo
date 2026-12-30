# Assinatura de código · Code signing

*[English below](#english)*

## Português

### Situação hoje

O Nexo **ainda não é assinado digitalmente**. A assinatura gratuita para código aberto foi pedida à
[SignPath Foundation](https://signpath.org); o plano B é um certificado Open Source da Certum. Enquanto isso, o Windows
pode mostrar "O Windows protegeu o computador" (SmartScreen) ou bloquear o instalador pelo **Controle Inteligente de
Aplicativos**.

**O Nexo nunca vai pedir para você desligar o Controle Inteligente de Aplicativos, o Microsoft Defender, o VBS/HVCI
ou o Secure Boot.** Eles protegem o PC inteiro, não só o Nexo. Se o Controle Inteligente bloquear o instalador, espere
a versão assinada (ou a da Microsoft Store, em preparo). No Linux, o Nexo já funciona sem nada disso.

### Como conferir o que você baixou

- Baixe só da [página oficial de releases](https://github.com/Samuklvm/Project-Nexo/releases).
- Cada release traz o arquivo `SHA256SUMS.txt`. No PowerShell: `Get-FileHash .\Nexo-Setup-<versão>.exe -Algorithm SHA256`;
  no Linux: `sha256sum -c SHA256SUMS.txt --ignore-missing`. O valor precisa bater com o da lista.
- A partir da release em que aparecer `SHA256SUMS.txt.asc`, a lista também vem assinada com a chave GPG do projeto. No
  Linux: `gpg --import nexo-release-key.asc` e depois `gpg --verify SHA256SUMS.txt.asc SHA256SUMS.txt`. A impressão
  digital da chave será publicada aqui antes da primeira release assinada; confira se é a mesma.
- Todo o código é aberto e cada release é montada pelo GitHub Actions a partir da tag (`.github/workflows/release.yml`).

### O que será assinado

`Nexo Device Care.exe`, `Nexo.SensorHost.exe` (serviço de sensores, de `sensor-host/`), `Nexo.PrivilegeHost.exe`
(serviço de ajustes, de `privilege-host/`), `nexo_shm.node` (de `native/shm/`), o instalador e o desinstalador NSIS e o
instalador visual (`Nexo-Instalador-*.exe`, de `installer-launcher/`). O que é de terceiros (como `ffmpeg.dll`, que vem
com o Electron, e o PresentMon) não é do projeto e não é reassinado.

Um instalador pronto não abre para assinar o que está dentro, então são três pedidos por release, cada um aprovado à
mão: primeiro os programas, depois o instalador remontado com eles, por fim o instalador visual remontado com o
instalador. Um arquivo só é aceito de volta se for, byte a byte, o que foi enviado mais a assinatura
(`scripts/assinar-windows.cjs`).

### Microsoft Store (MSIX)

`npm run dist:msix` gera o pacote MSIX com a identidade do Partner Center (`MSIX_IDENTITY_NAME` e `MSIX_PUBLISHER`;
ver `scripts/msix-config.cjs`; manifesto e ícones em `installer/msix`). A própria Store assina o pacote. No MSIX, o
serviço de sensores, o de ajustes e as tarefas elevadas não são instalados: o app usa as leituras sem elevação. Quem
atualiza e desinstala é a Store, e iniciar com o Windows é ligado nas Configurações do Windows.

O pacote pede o recurso restrito `unvirtualizedResources`. Motivo, para a certificação: o Nexo muda ajustes do Windows
na conta da pessoa (`HKEY_CURRENT_USER`), só quando ela pede; com o Registro virtualizado, a mudança ficaria presa no
pacote e o Windows nunca a veria.

### Para quem publica

Tudo aqui é opcional: sem a chave, a parte dela não roda e a release sai igual.

| Parte | O que criar no GitHub (Settings) |
| --- | --- |
| Microsoft Store | variáveis do repositório `STORE_APP_ID`, `MSIX_IDENTITY_NAME` e `MSIX_PUBLISHER`; no ambiente `microsoft-store`, os segredos `STORE_TENANT_ID`, `STORE_CLIENT_ID` e `STORE_CLIENT_SECRET` |
| GPG | segredos `GPG_PRIVATE_KEY` (a chave em texto, `gpg --armor --export-secret-keys`) e `GPG_PASSPHRASE` |
| SignPath | variáveis `SIGNPATH_ORGANIZATION_ID`, `SIGNPATH_PROJECT_SLUG` e `SIGNPATH_POLICY_SLUG`; segredo `SIGNPATH_API_TOKEN` |

O primeiro envio à Store é feito à mão no Partner Center (classificação etária, textos e imagens). Depois, cada release
manda o pacote sozinha (`scripts/loja.cjs`); para aprovar cada envio à mão, ligue "Required reviewers" no ambiente
`microsoft-store`. O workflow `assinaturas.yml` prova o pacote e as assinaturas num Windows e num Ubuntu de verdade.

SignPath: crie a variável `SIGNPATH_ORGANIZATION_ID` só quando o projeto estiver aprovado e pronto lá, porque com ela
nenhuma release do Windows sai sem assinatura. Cada um dos três pedidos espera até 1 h 40 min pela aprovação; se o prazo
passar, nada é publicado e basta rodar de novo. A configuração de artefato do projeto na SignPath é a de
[`signpath-artifact-configuration.xml`](signpath-artifact-configuration.xml), uma só para os três pedidos.

### Política de assinatura (vale quando a SignPath aprovar)

Assinatura de código gratuita fornecida pela [SignPath.io](https://about.signpath.io), certificado da
[SignPath Foundation](https://signpath.org). Equipe: autor, revisor e aprovador: [Samuklvm](https://github.com/Samuklvm).
Cada release assinada é aprovada à mão por ele. Privacidade: [PRIVACIDADE.md](../PRIVACIDADE.md); o programa só envia
dados ao servidor do Nexo conforme descrito lá, e tudo que envia dados pode ser desligado.

## English

### Status today

Nexo is **not digitally signed yet**. Free open-source signing was requested from the
[SignPath Foundation](https://signpath.org); plan B is a Certum Open Source certificate. Until then, Windows may show
"Windows protected your PC" (SmartScreen) or block the installer through **Smart App Control**.

**Nexo will never ask you to turn off Smart App Control, Microsoft Defender, VBS/HVCI or Secure Boot.** They protect
your whole PC, not just Nexo. If Smart App Control blocks the installer, please wait for the signed version (or the
Microsoft Store version, in preparation). On Linux, Nexo already works without any of this.

### How to check what you downloaded

- Download only from the [official releases page](https://github.com/Samuklvm/Project-Nexo/releases).
- Every release includes `SHA256SUMS.txt`. In PowerShell: `Get-FileHash .\Nexo-Setup-<version>.exe -Algorithm SHA256`;
  on Linux: `sha256sum -c SHA256SUMS.txt --ignore-missing`. The value must match the list.
- From the first release that includes `SHA256SUMS.txt.asc`, the list is also signed with the project's GPG key. On
  Linux: `gpg --import nexo-release-key.asc`, then `gpg --verify SHA256SUMS.txt.asc SHA256SUMS.txt`. The key's
  fingerprint will be published here before the first signed release; check that it is the same.
- All the code is open and every release is built by GitHub Actions from its tag (`.github/workflows/release.yml`).

### What will be signed

`Nexo Device Care.exe`, `Nexo.SensorHost.exe` (sensor service, from `sensor-host/`), `Nexo.PrivilegeHost.exe` (tweak
service, from `privilege-host/`), `nexo_shm.node` (from `native/shm/`), the NSIS installer and uninstaller, and the
visual installer (`Nexo-Instalador-*.exe`, from `installer-launcher/`). Third-party files (such as `ffmpeg.dll`, which
ships with Electron, and PresentMon) are not the project's own and are not re-signed.

A finished installer cannot be opened to sign what is inside, so there are three requests per release, each approved by
hand: first the programs, then the installer rebuilt with them, and last the visual installer rebuilt with the
installer. A file is only accepted back if it is, byte for byte, what was sent plus the signature
(`scripts/assinar-windows.cjs`).

### Microsoft Store (MSIX)

`npm run dist:msix` builds the MSIX package with the Partner Center identity (`MSIX_IDENTITY_NAME` and
`MSIX_PUBLISHER`; see `scripts/msix-config.cjs`; manifest and icons in `installer/msix`). The Store signs the package
itself. In the MSIX build the sensor service, the tweak service and the elevated tasks are not installed: the app uses
the readings that need no elevation. The Store updates and uninstalls it, and starting with Windows is turned on in
Windows Settings.

The package asks for the restricted capability `unvirtualizedResources`. Reason, for certification: Nexo changes Windows
settings in the user's account (`HKEY_CURRENT_USER`), only when the user asks; with a virtualized Registry the change
would stay inside the package and Windows would never see it.

### For the publisher

Everything here is optional: without its key, that part does not run and the release ships the same.

| Part | What to create on GitHub (Settings) |
| --- | --- |
| Microsoft Store | repository variables `STORE_APP_ID`, `MSIX_IDENTITY_NAME` and `MSIX_PUBLISHER`; in the `microsoft-store` environment, the secrets `STORE_TENANT_ID`, `STORE_CLIENT_ID` and `STORE_CLIENT_SECRET` |
| GPG | secrets `GPG_PRIVATE_KEY` (the key as text, `gpg --armor --export-secret-keys`) and `GPG_PASSPHRASE` |
| SignPath | variables `SIGNPATH_ORGANIZATION_ID`, `SIGNPATH_PROJECT_SLUG` and `SIGNPATH_POLICY_SLUG`; secret `SIGNPATH_API_TOKEN` |

The first Store submission is made by hand in Partner Center (age rating, texts and images). After that, every release
sends the package on its own (`scripts/loja.cjs`); to approve each submission by hand, turn on "Required reviewers" in
the `microsoft-store` environment. The `assinaturas.yml` workflow proves the package and the signatures on real
Windows and Ubuntu machines.

SignPath: create the `SIGNPATH_ORGANIZATION_ID` variable only once the project is approved and ready there, because with
it no Windows release ships unsigned. Each of the three requests waits up to 1 h 40 min for approval; if time runs out,
nothing is published and it can simply be run again. The project's artifact configuration at SignPath is the one in
[`signpath-artifact-configuration.xml`](signpath-artifact-configuration.xml), one for all three requests.

### Code signing policy (applies once SignPath approves)

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by
[SignPath Foundation](https://signpath.org). Team: author, reviewer and approver: [Samuklvm](https://github.com/Samuklvm).
Every signed release is approved by hand. Privacy: [PRIVACIDADE.md](../PRIVACIDADE.md) (in Portuguese); the program only
sends data to the Nexo server as described there, and everything that sends data can be turned off.
