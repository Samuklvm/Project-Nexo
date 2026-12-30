<p align="center">
  <img src="docs/images/banner.png" alt="Nexo Device Care" width="100%">
</p>

<p align="center">
  <a href="README.md">Português</a> · <b>English</b>
</p>

<p align="center">
  <a href="https://github.com/Samuklvm/Project-Nexo/releases/latest"><img alt="Version" src="https://img.shields.io/github/v/release/Samuklvm/Project-Nexo?style=for-the-badge&label=version&color=4cc9f0&labelColor=0b1430"></a>
  <a href="https://github.com/Samuklvm/Project-Nexo/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/Samuklvm/Project-Nexo/total?style=for-the-badge&label=downloads&color=7b8cff&labelColor=0b1430"></a>
  <img alt="Windows and Linux" src="https://img.shields.io/badge/Windows%20%7C%20Linux-5eead4?style=for-the-badge&labelColor=0b1430">
  <img alt="Free" src="https://img.shields.io/badge/free-a3e635?style=for-the-badge&labelColor=0b1430">
</p>

<h3 align="center">Care for your PC under the stars.</h3>

<p align="center">
  Nexo Device Care is a free Brazilian project for Windows and Linux. Record a gaming session, see what limited frame delivery and use Cortex to investigate recurring slowdowns on your own PC.
</p>

<p align="center">
  <a href="https://github.com/Samuklvm/Project-Nexo/releases/latest"><b>Download Nexo</b></a> ·
  <a href="https://nexodevicecare.vercel.app/">Official website · nexodevicecare.vercel.app</a> ·
  <a href="#contribute">Test or contribute</a>
</p>

<p align="center">
  <img src="docs/images/0.11.11/home.webp" alt="Home dashboard showing a Nexo Index of 90 and live resource readings" width="92%"><br>
  <em>The system map shows CPU, memory, storage, GPU and temperature readings at a glance.</em>
</p>

<p align="center"><sub>Screenshots show the app in Portuguese.</sub></p>

---

## What's new in 0.11.21

**The mechanic on duty.** The Drivers screen is new: each part shows a single answer, with the manufacturers' official lists, and you can go back to the previous driver in one click. Nexo also repairs sound, a stuck USB device and Windows Update, warns you before a disk loses your files and turns on encrypted DNS. On Linux, the Drivers page and the complete Lab have arrived. The translation is still incomplete, and the app tells you how much is missing in your language.

| Version | What changed |
|---|---|
| 0.10.0 | A customizable night sky, accent colors and searchable feature cards with favorites. |
| 0.11.0–0.11.3 | Steam sign-in, network diagnostics and lighter animations. Session reports identify frame limits, and deep analysis connects hardware readings, recent system events and a short load test to a plan for the machine. |
| 0.11.4–0.11.6 | Driver tools gained manufacturer sources, installation with signature checks, sequential updates and driver backup and restore on Windows. |
| 0.11.7–0.11.9 | Cortex gained persistent local investigations, better handling of normal game load and dedicated rooms for investigations, analysis, sessions, the lab and health. |
| 0.11.10–0.11.12 | Optional OpenRouter support arrived first, followed by the Conversation room that uses it. Linux system-drive detection also improved for NVMe, LVM and encrypted drives. 0.11.12 fixes the long wait when the browser cannot open during Steam sign-in. |
| 0.11.13 | No daily test cap, new local measurements, responsive pop-ups, maximized startup, periodic update checks, sync after sign-in when enabled, and fixes for uninstall and installer dependencies. |
| 0.11.14 | Live answers in Conversation that resume from the same sentence, Groq as a second free AI, "No interruptions" mode, extreme mode on with the AI and keeping the winning combination, tweak discoveries from the internet and the right icon on the Windows taskbar. |
| 0.11.15 | Deep Lab with the Windows registry and restart tests, opening as administrator, more free and local AIs, reasoning without guessing and Immunity in the Health room. |
| 0.11.16 | Conversation that shows its reasoning and thinks on its own while the PC is idle, memory across conversations, Cortex that weighs the Change log tweaks and the stutter black box. |
| 0.11.17 | Conversation that controls the app and the PC, 10 languages, encrypted Sync 2.0, free AI router, Global Method Library and Riot, Battle.net and Lutris in the Library. |
| 0.11.18 | Reorganized interface, Biome Flowers background, Cortex Live Mind, Nexo without administrator, backup before every change, AI guide and cap, and more translated parts (translation still incomplete). |
| 0.11.19 | Cortex that thinks all day, Conversation that switches AIs, reads images and works with no AI, guardian against Windows Update, faster startup and a power plan per game. |
| 0.11.20 | A Black box that points at what froze the game, Nexo much lighter on RAM when hidden, the PC tidied up when a game opens, a full internet test and a Cortex that checks before it states. |
| 0.11.21 | A new Drivers screen with official lists and a way back to the previous driver, one-click repairs, disk, battery and SSD warnings, encrypted DNS, an Atlas with a certainty badge and the complete Lab on Linux. |

[Version 0.11.21](https://github.com/Samuklvm/Project-Nexo/releases/tag/v0.11.21) · [Detailed notes](docs/releases/v0.11.21.md) · [Full version history](CHANGELOG.md#english)

## 📥 Installation

> [!NOTE]
> The Windows installers for 0.11.21 are unsigned. Windows may display a warning or block installation. Download from the official release linked above, where you can check the version and published files.

1. Download from the [latest release](https://github.com/Samuklvm/Project-Nexo/releases/latest):
   - **Windows:** `Nexo-Instalador-*.exe` (visual installer) or `Nexo-Setup-*.exe`.
   - **Linux:** `Nexo-*-x86_64.AppImage` (any distribution) or `Nexo-*-amd64.deb` (Debian, Ubuntu, Mint, Pop!_OS).
2. Open it and follow the installer. Updates arrive through the app itself, and you choose when to download them.


**Linux, recommended packages:** `power-profiles-daemon`, `mangohud`, `x11-utils`, `lm-sensors`. On GNOME, the tray icon needs the AppIndicator extension.

**Uninstalling** removes the program, its data, caches, shortcuts and the settings Nexo created. From the app (**Ajustes → Desinstalar o Nexo**, that is, Settings → Uninstall Nexo), it also clears the traces Windows keeps about it and shows anything it could not remove.

## Using Cortex for the first time

<p align="center">
  <img src="docs/images/0.11.11/cortex.webp" alt="Cortex overview with activity, local memory and rooms" width="92%"><br>
  <em>Cortex shows its current pace, how many days it remembers and how many tests it ran today.</em>
</p>

1. Start in **Observe only**, the default. Record a session while playing, then check its frame times and 1% low alongside CPU, GPU and memory readings.
2. Open **Investigations** to see whether a symptom has repeated, which explanations fit and what evidence is missing. The journal keeps the observations and the reasoning behind each conclusion on this PC.
3. To try changes, select **Ask before testing**, or allow low-risk tests while the PC is idle. The lab compares results against a baseline. Extreme mode is a separate opt-in.
4. To discuss a finding, connect your own OpenRouter account under **Settings → Connections**, then open **Conversation**. The room can explain a finding. System changes are handled separately by the testing tools.

## ✨ Why Nexo is different

| | |
|---|---|
| 📏 **Measures before it touches** | Every tweak can be measured before and after. If there is no real gain, Nexo tells you. |
| ↩️ **Reversible** | Every change goes into a Journal with the previous value and, when it can be undone, a **Revert** button. What cannot be undone (like emptying the Recycle Bin) warns you first. |
| 🔒 **Privacy controls** | The Cortex journal stays on this PC. Sync, telemetry and cloud AI are optional. Error reporting starts on and can be disabled in Settings. |
| 🧭 **Honest** | No “speed up your PC by 300%”. Nexo shows the evidence and the limits of every conclusion. |
| 🌌 **Beautiful and light** | A living sky with fireflies and shooting stars, seven accent colors and more than 30 features on every screen, without weighing down your PC. |

## 🎮 Built for gamers

<table>
  <tr>
    <td width="50%"><img src="docs/images/0.11.11/library.webp" alt="Game library"><br><em>DELTARUNE in the library, with options to play or record a session.</em></td>
    <td width="50%"><img src="docs/images/game.jpg" alt="Game page with achievements"></td>
  </tr>
  <tr>
    <td><b>Complete library.</b> Every installed game (Steam, Epic, GOG, Xbox/Game Pass, EA, Ubisoft, Battle.net, Riot, Rockstar and the ones you add), with official covers.</td>
    <td><b>A page for each game.</b> Description, screenshots, requirements, <b>your achievements</b> with global rarity, official news and updates, and the FPS of every session.</td>
  </tr>
</table>

- **Observation sessions:** record your PC while you play and get a report that says whether the limit was the graphics card, a single CPU core, memory, heat or a background program. Measures **FPS, 1% low and frame time** (PresentMon on Windows, MangoHud on Linux).
- **Automatic recording:** optionally, Nexo starts recording when a game opens and saves the report when it closes.
- **Sign in with Steam:** the official Steam login (Nexo never sees the password) brings your account's games, playtime and achievements, with no key needed and even without Steam installed.
- **Discord:** shows the game being measured on your profile, with the Nexo icon.

## ⚡ Optimization backed by evidence

<table>
  <tr>
    <td width="50%"><img src="docs/images/lab.jpg" alt="Extreme optimization (beta)"></td>
    <td width="50%"><img src="docs/images/atlas.jpg" alt="Options Atlas"></td>
  </tr>
  <tr>
    <td><b>Extreme optimization (beta).</b> A lab that tests <b>71 hidden settings</b> (processor, cores, idle states, SSD, PCI Express and Wi-Fi) and novel combinations <b>on your PC</b>, in a temporary power plan, with a restore point first and A/B measurement against noise. It only adopts what the measurement confirmed. Includes the <b>X-ray</b> (109 registry, service and power plan settings, with apply and revert) and the <b>reboot test</b>, which measures the PC restarting without and with the settings. 702 options in total.</td>
    <td><b>Options Atlas.</b> The performance levers worth knowing, including the myths you should <b>not</b> follow and what Nexo refuses to do.</td>
  </tr>
</table>

- **Slow internet? Network diagnosis:** for when the connection is fine but sites take long to open. It compares your network's DNS with Cloudflare's and Google's, tests IPv6, the proxy, the cable and a real site, and suggests the fix (like switching DNS), with undo from the Journal. A second test fills the connection and shows how much the ping rises, which is what stalls an online game when someone downloads a file.
- **Safe cleanup:** old temporary files, crash reports and the Recycle Bin, with a preview of what goes and how much space comes back.
- **Power plan, startup and maintenance:** switch power plans with a benchmark before and after, see programs that start with the system, optimize drives and check system files.
- **Deep analysis:** in at least 60 seconds, it understands the PC part by part (the chipset and what it allows, the processor generation, each memory stick's rated speed from its part number, the PCIe link of the graphics card and the SSD, the monitor's port and refresh rate), reads 30 days of events, shows what weighs behind the game (never blaming the game, the launchers or Nexo itself), runs a short load test and builds a plan for that PC.
- **Smart analysis:** compares the current moment with your routine and points to the likely cause **with the evidence**: slowdowns, the programs that get in the way most, a forecast of when your disk fills up and heat-related clock drops.


## Drivers

<p align="center">
  <img src="docs/images/0.11.11/drivers.webp" alt="Installed AMD graphics, network and audio drivers" width="92%"><br>
  <em>Check the installed version by device and open the manufacturer’s installer or support page.</em>
</p>

## 🐧 Windows and Linux

<table>
  <tr>
    <td width="50%"><img src="docs/images/linux.jpg" alt="Nexo running on Linux"></td>
    <td width="50%"><img src="docs/images/installer.jpg" alt="Nexo installer"></td>
  </tr>
</table>

The same screens on both systems. On Linux, Nexo uses `/proc` and kernel sensors, measures FPS through MangoHud, finds Steam (including Proton) and Heroic games and switches power-profiles-daemon profiles, all without root.

| | Windows | Linux |
|---|---|---|
| **Install** | Visual installer or `Nexo-Setup` | AppImage (any distribution) or `.deb` |
| **FPS** | PresentMon | MangoHud |
| **Power** | Windows power plans | power-profiles-daemon |
| **Library** | Steam, Epic, GOG, Xbox, EA, Ubisoft, Battle.net, Riot, Rockstar | Steam (native, Flatpak, Snap) and Heroic |

## 🔒 Privacy

<p align="center">
  <img src="docs/images/0.11.11/settings.webp" alt="Settings Sanctuary with presets and navigation to connections and privacy" width="92%"><br>
  <em>The Sanctuary groups visual and performance presets alongside account, connection and privacy controls.</em>
</p>

- Nexo has a server to **sync your account between PCs, collect errors and telemetry**. Sync and telemetry are optional and **off by default**. Telemetry is one anonymous summary per day (hardware, how heavy Nexo is, daily averages, what limited the PC, screens and features used and what failed in the app), with nothing personal; please leave it on so the app can improve on other machines.
- **Error reports start on** and can be turned off in Settings. They help problems get fixed: the error message and the app's last steps before it, without your user name, your folders or anything you typed. The email of the Google account signed in to Nexo goes along so the creator can tell you when it is fixed, and you can untick it in Settings (it is also removed from reports already sent).
- Sync uses your Google sign-in as the key, stores each PC encrypted and only brings data from another PC when you choose which PC and what.
- **Optional cloud AI.** When you ask a question, OpenRouter and the selected model provider receive the question, recent messages and a filtered PC summary. Preview the summary with **O que vai junto com a pergunta**. Conversation history is stored locally. Provider retention depends on the model and your OpenRouter settings. Paid models are off by default and have a configurable monthly cap.
- Additional connections include GitHub update checks, game stores and accounts you connect (Google, Steam and Discord).
- Nexo **never ends processes on its own** and does not read game memory.
- On Windows, the processor temperature needs a driver: with your permission, Nexo installs **PawnIO** (signed and open source, the same one LibreHardwareMonitor uses) and a service that only reads sensors. Both are removed when you uninstall.
- Your data can be exported or deleted in **Ajustes** (Settings).

Full inventory: [PRIVACY.md](PRIVACY.md) (the Portuguese [PRIVACIDADE.md](PRIVACIDADE.md) is the reference text).

## Contribute

- **Try a release on your PC.** A useful first test is to check whether Nexo identifies your CPU and GPU correctly. In an [issue](https://github.com/Samuklvm/Project-Nexo/issues), include the Nexo version, OS, expected hardware name and what actually appeared. Portuguese and English are welcome.
- **Report a performance problem.** Include the game, the steps that trigger the slowdown, and whether it happens with Nexo open or during a recorded session. Crop screenshots to the relevant readings.
- **Contribute code or docs.** Check existing issues for related work and follow the [development guide](docs/DEVELOPMENT.md) to run the app. In your pull request, describe what changed and which OS you tested on.

## 📄 License

Nexo Device Care is **free and open source software**, under the **GPL-3.0**. You may use, study, modify and redistribute Nexo. Anyone who distributes a modified version must publish its code under the same license, with a different name and icon. License text in [LICENSE](LICENSE); copyright and the terms for the name and icon in [NOTICE.md](NOTICE.md).

## 📚 More

- [What changed in each version](CHANGELOG.md) · [Release notes](docs/releases/)
- [For developers](docs/DEVELOPMENT.md): run, test, build installers and publish versions
- [Architecture](docs/ARQUITETURA.md) · [Game connections](docs/CONEXOES.md) · [Security](SECURITY.md)


<a href="https://peerpush.com/p/nexo-device-care-project-nexo"
  target="_blank"
  rel="noopener"
>
  <img
    src="https://peerpush.com/p/nexo-device-care-project-nexo/badge.png"
    alt="Nexo device care (Project nexo) on PeerPush"
    width="230"
    height="65"
    loading="lazy"
    style="width: 230px; height: auto;"
  />
</a>


<p align="center"><sub>Made in Brazil · Recommendations are heuristics and do not guarantee a performance gain on every PC.</sub></p>
