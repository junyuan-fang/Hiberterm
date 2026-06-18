# Hiberterm architecture

Hiberterm is an Electron app split into the standard three contexts, plus a set
of shell-integration scripts. The design goal everywhere is: **the terminal
always knows enough about its own state to be perfectly recreated later.**

```
┌──────────────────────────────────────────────────────────────────┐
│  Main process (Node)            src/main/                          │
│  ───────────────────                                               │
│  main.js        window, tray, single-instance, lifecycle, IPC hub  │
│  pty-manager.js  node-pty (ConPTY) processes, 1 per tab            │
│  shells.js       detect pwsh / cmd / Git Bash / WSL / busybox      │
│  session-store   sessions.json  (tabs: shell, cwd, lastCommand)    │
│  store.js        atomic JSON persistence                           │
│  claude.js       detect resumable Claude sessions for a cwd        │
│  autolaunch.js   login item (auto-start on reboot)                 │
│  vscode.js       resolve & launch the `code` CLI                   │
└───────────────▲───────────────────────────────┬───────────────────┘
                │ ipcMain (invoke/handle, send)  │ webContents.send
                │                                 ▼
┌───────────────┴───────────────────────────────────────────────────┐
│  Preload (bundled, sandbox-safe)    src/preload/preload.js         │
│  Exposes a narrow `window.hiber` API via contextBridge.            │
└───────────────▲───────────────────────────────────────────────────┘
                │ window.hiber.*
                ▼
┌──────────────────────────────────────────────────────────────────┐
│  Renderer (browser)              src/renderer/                     │
│  app.js        tab controller, restore logic, persistence trigger  │
│  terminal.js   xterm.js wrapper + addons + OSC 633 parser          │
│  palette.js    command palette       settings.js  settings panel   │
│  themes.js     color schemes          styles.css   chrome styling  │
└──────────────────────────────────────────────────────────────────┘
                ▲
                │ OSC 633 escape sequences on every prompt
                │
┌───────────────┴───────────────────────────────────────────────────┐
│  Shell integration   src/main/shell-integration/                   │
│  powershell.ps1 / bash.sh  →  report cwd + last command            │
└────────────────────────────────────────────────────────────────────┘
```

## The state-tracking mechanism

A terminal emulator normally has no idea what the shell's current directory is —
the shell is a black box behind a byte stream. Hiberterm solves this the same
way the VS Code terminal does: it **injects a shell-integration snippet** that
prints an [OSC](https://en.wikipedia.org/wiki/ANSI_escape_code#OSC_(Operating_System_Command))
escape sequence on every prompt.

- PowerShell: `powershell.ps1` wraps the `prompt` function.
- bash (Git Bash / WSL / busybox): `bash.sh` hooks `PROMPT_COMMAND`.

Both emit, using OSC code **633** (the protocol VS Code uses, so it's battle-tested):

```
ESC ] 633 ; P ; Cwd=<absolute path>  BEL      ← current directory
ESC ] 633 ; E ; <command line>        BEL      ← the command just run
```

`terminal.js` registers an OSC 633 handler on the xterm parser, parses these,
and calls back into `app.js`, which updates the tab's model and schedules a
debounced save. The escape sequences are invisible (zero-width) in the terminal.

The injection is non-destructive: the bash rcfile sources the user's
`/etc/profile` and `~/.bashrc` first; the PowerShell snippet preserves any
existing `prompt` function.

## Persistence

`store.js` is a tiny atomic JSON store (write-to-temp + rename). Two stores live
under `app.getPath('userData')` (`%APPDATA%\hiberterm`):

- `settings.json` — user preferences (auto-launch, theme, font, behavior).
- `sessions.json` — the saved layout: an ordered list of tabs, each
  `{ id, shellId, cwd, title, lastCommand }`, plus the active tab id.

The renderer is the source of truth for layout. Any change (new tab, close, cwd
change, command, activation) calls `_saveLayout()`, which is debounced 300 ms and
pushes the whole list to the main process via `session:saveLayout`.

## Restore-on-launch

1. `main.js` boots, detects shells, applies the persisted auto-launch setting.
2. The renderer asks for the saved sessions (`session:list`).
3. For each saved tab, the renderer recreates a `Term`, spawns its shell in the
   saved `cwd`, and — if auto-resume is on and the tab's `lastCommand` was a
   `claude` invocation — writes `claude --continue` into the pty after the
   prompt appears.
4. The previously-active tab is re-activated.

If restore is disabled or there's nothing saved, a single default tab opens.

## Claude detection

Claude Code stores per-project transcripts at
`~/.claude/projects/<slug>/<session>.jsonl`. The slug is the absolute working
directory with `\`, `/`, `:`, and `.` replaced by `-`. `claude.js#probeClaude(cwd)`
encodes the cwd, checks for that directory (with a case-insensitive fallback
scan), and reports whether any `*.jsonl` sessions exist. This drives both the
`✦ Claude` badge and the auto-resume decision.

## Auto-launch

`autolaunch.js` uses Electron's `app.setLoginItemSettings({ openAtLogin })`,
which writes the `HKCU\…\Run` registry entry. We pass `--autostart` so the app
can tell it was launched at login and honor the "start in tray vs. open window"
preference. The preference is re-applied on every boot so it survives updates.

## Native module build (node-pty)

node-pty contains C++ that must be compiled against Electron's ABI. Two Windows
wrinkles are handled for you:

1. **Electron headers** are downloaded by `electron-rebuild` from
   `artifacts.electronjs.org`. If that's briefly unreachable, re-run
   `npm run rebuild` — headers are cached after the first success.
2. **Spectre-mitigated libraries.** node-pty (and its bundled winpty) request
   `SpectreMitigation: Spectre`, an optional VS component most machines lack
   (causing MSBuild error `MSB8040`). `scripts/patch-node-pty.js` flips that off
   for a portable build; it runs automatically in `postinstall` and `rebuild`.

## Why Electron + xterm + node-pty

It is exactly the VS Code terminal stack, which means: a proven ConPTY
integration, a renderer that already handles every ANSI edge case and ships a
WebGL backend, and the broadest possible compatibility with the TUI programs
people actually run (including `claude`). "Lowest-level" here means using ConPTY
directly via node-pty rather than reimplementing a pseudo-console.
