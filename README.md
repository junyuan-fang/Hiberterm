<div align="center">

<img src="assets/banner.svg" alt="Hiberterm — the terminal that survives a reboot" width="100%">

# Hiberterm

**A Windows terminal that hibernates and brings your work back after a reboot — including your Claude sessions.**

![platform](https://img.shields.io/badge/platform-Windows%2010%20%2F%2011-0078D6?logo=windows&logoColor=white)
![Electron](https://img.shields.io/badge/Electron-33-47848F?logo=electron&logoColor=white)
![xterm.js](https://img.shields.io/badge/xterm.js-5.5-1d1d1d)
![node-pty](https://img.shields.io/badge/node--pty-ConPTY-3c873a?logo=node.js&logoColor=white)
![license](https://img.shields.io/badge/license-MIT-blue)

</div>

You restart Windows. Hiberterm reopens automatically, restores every terminal tab *in the folder it was in*, and the tabs that were running Claude Code pick up right where you left off with `claude --continue`. No reopening VS Code one window at a time, no `cd`-ing back into ten project folders, no hunting for which session to resume.

Built on the same engine as the VS Code terminal — **ConPTY + [node-pty](https://github.com/microsoft/node-pty) + [xterm.js](https://xtermjs.org/)** — so it's a real terminal: full ANSI/256-color, runs `vim`, `htop`, `claude`, TUIs, the works.

---

## The loop

```mermaid
flowchart LR
    A([💤 You reboot Windows]) --> B[🚀 Hiberterm auto-launches<br/>on login]
    B --> C[📂 Every tab reopens<br/>in its saved folder]
    C --> D{Was this tab<br/>running claude?}
    D -- yes --> E[✦ claude --continue<br/>auto-resumes]
    D -- no --> F[$ shell ready<br/>right where you left it]
    E --> G([✅ Back to work in seconds])
    F --> G
    style A fill:#1e293b,stroke:#7c9cff,color:#e2e8f0
    style G fill:#134e4a,stroke:#5eead4,color:#e2e8f0
    style E fill:#2e1065,stroke:#a78bfa,color:#e2e8f0
```

## Why

> "主打一个解决重启之后 VSCode 或者 terminal 还需要一个一个打开去 resume 代码或者 claude 的烦恼。"

That's the whole point. Reboots shouldn't cost you 15 minutes of clicking and re-`cd`-ing.

## Features

- 🔁 **Session hibernation & restore.** Every tab's shell, working directory, and last command are saved continuously. On launch, all tabs reopen in place.
- 🚀 **Auto-launch on login.** Starts with Windows (toggleable). Pops the window open, or starts quietly in the tray — your choice.
- ✦ **Claude auto-resume.** Tabs that were running `claude` automatically run `claude --continue` in the right folder when restored. A `✦ Claude` badge appears whenever the current folder has a resumable session.
- 🐧 **Linux commands on Windows.** Auto-detects PowerShell, PowerShell 7, cmd, **Git Bash**, and **WSL** distros. Optional bundled **BusyBox** guarantees `ls`/`cat`/`grep`/`sed`/… even with none of the above.
- 🧩 **VS Code integration.** One click opens the current tab's folder in VS Code. A companion **VS Code extension** (in [`vscode-extension/`](vscode-extension/)) brings the same restore-and-resume-Claude magic *inside* VS Code.
- 🎨 **Made for the experience.** Custom frameless window, tabs, GPU-accelerated rendering (WebGL), command palette (`Ctrl+Shift+P`), live settings, three themes, ligature-friendly fonts.
- 🪟 **System tray.** Close to tray, quick "start on login" toggle, one-click open.

## Quick start

> Requirements: **Windows 10/11**, **Node 18+**, and the **"Desktop development with C++"** workload from Visual Studio Build Tools (needed once to compile node-pty). Git Bash and/or WSL are auto-detected if installed.

```powershell
cd E:\code\Hiberterm
npm install          # installs deps, patches node-pty, compiles it for Electron
npm start            # builds the renderer bundle and launches Hiberterm
```

If `npm install` prints a node-pty rebuild error (usually a flaky network while downloading Electron headers), just run:

```powershell
npm run rebuild
```

Optional — guarantee Linux commands without Git Bash/WSL:

```powershell
npm run fetch:busybox
```

### Verify your setup

```powershell
npm run smoke        # spawns a real pty under Electron and checks ConPTY works
```

You should see `SMOKE PASS`.

## Keyboard shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl+Shift+T` | New tab |
| `Ctrl+Shift+W` | Close tab |
| `Ctrl+Shift+P` | Command palette |
| `Ctrl+,` | Settings |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Next / previous tab |
| `Ctrl+1…9` | Jump to tab |
| `Ctrl+=` / `Ctrl+-` | Font size |
| `Ctrl+Shift+V` | Paste |

The toolbar `✦ Claude` and `VS Code` buttons act on the active tab's folder.

## How restore works (the short version)

```mermaid
sequenceDiagram
    participant Shell as Shell (pwsh/bash)
    participant Term as xterm renderer
    participant Main as Main process
    participant Disk as sessions.json

    Note over Shell,Disk: While you work
    Shell->>Term: OSC 633 ; Cwd=… / E=last command
    Term->>Main: tab state (cwd, lastCommand)
    Main->>Disk: debounced atomic write

    Note over Shell,Disk: After a reboot
    Main->>Disk: read saved tabs
    Disk-->>Main: [{ shell, cwd, lastCommand }, …]
    loop each saved tab
        Main->>Shell: spawn saved shell in saved cwd
        alt lastCommand was `claude` && auto-resume on
            Main->>Shell: type `claude --continue`
        end
    end
```

Hiberterm injects a tiny **shell-integration** snippet (PowerShell & bash) that emits an OSC escape sequence on every prompt, reporting the live working directory and the last command. The renderer captures these, and the main process writes them to `%APPDATA%\hiberterm\sessions.json` (debounced). On startup it reads that file back and recreates each tab — spawning the saved shell in the saved directory, and, when the last command was a `claude` invocation and auto-resume is on, running `claude --continue`.

Claude resumability is detected by looking for `~/.claude/projects/<slug>/*.jsonl`, where `<slug>` is the absolute path with `\ / : .` replaced by `-` (e.g. `E:\code\Hiberterm` → `E--code-Hiberterm`).

See [`ARCHITECTURE.md`](ARCHITECTURE.md) for the full design.

## Packaging a Windows installer

```powershell
npm run dist         # electron-builder -> dist\Hiberterm Setup <version>.exe (NSIS)
```

## Project layout

```
src/
  main/        Electron main process — windows, tray, IPC, persistence
    pty-manager.js        node-pty spawning + shell-integration injection
    shells.js             shell detection (pwsh / cmd / Git Bash / WSL / busybox)
    session-store.js …    persistence (store.js), claude.js, autolaunch.js, vscode.js
    shell-integration/    powershell.ps1, bash.sh  (OSC cwd/command reporting)
  preload/     contextBridge API (bundled, sandbox-safe)
  renderer/    xterm UI — app.js, terminal.js, tabs, palette, settings, themes
  common/      shared constants
vscode-extension/   companion VS Code extension
scripts/            patch-node-pty, smoke test, busybox fetcher
assets/             icons
```

## License

MIT
