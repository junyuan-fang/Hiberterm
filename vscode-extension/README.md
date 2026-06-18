# Hiberterm for VS Code

The companion VS Code extension for [Hiberterm](https://github.com/), the Windows
terminal app built for **zero-friction session resume after a reboot**.

This extension brings the same "resume where you left off" magic *inside* VS Code:
it remembers your integrated terminals per workspace and lets you instantly resume
a Claude Code session in the current folder.

## Features

### 1. Remember & restore workspace terminals
The extension keeps a per-workspace snapshot of your open integrated terminals
(their name and, where detectable, their working directory). On startup it can
recreate them automatically or after a prompt.

- Snapshots are kept fresh automatically as terminals open and close.
- Commands: **Hiberterm: Save Current Terminals** and
  **Hiberterm: Restore Workspace Terminals**.

> Note: VS Code does not expose a terminal's live working directory. The
> extension uses `terminal.creationOptions.cwd` when available and falls back to
> the workspace folder.

### 2. Resume Claude here
**Hiberterm: Resume Claude Here** opens an integrated terminal in the current
workspace folder and runs:

- `claude --continue` when that folder has resumable Claude Code sessions, or
- `claude` otherwise.

Resumability is detected by checking `~/.claude/projects/<slug>/` for any
`*.jsonl` transcript, where `<slug>` is the absolute folder path with each of
`\`, `/`, `:`, and `.` replaced by `-` (e.g. `E:\code\Hiberterm` ->
`E--code-Hiberterm`).

### 3. Auto-resume on open (setting-gated)
Enable `hiberterm.autoResumeClaude` to automatically open a terminal and run
`claude --continue` on activation whenever the workspace folder has resumable
sessions.

### 4. Open in Hiberterm
**Hiberterm: Open in Hiberterm Desktop App** launches the Hiberterm desktop app
by spawning `hiberterm` from your PATH (best-effort; shows a friendly message if
it is not installed).

### 5. Status bar
When the active workspace folder has resumable Claude sessions, a status bar item
`✦ Claude` appears. Click it to run **Resume Claude Here**.

## Commands

| Command | ID |
| --- | --- |
| Resume Claude Here | `hiberterm.resumeClaude` |
| Restore Workspace Terminals | `hiberterm.restoreTerminals` |
| Save Current Terminals | `hiberterm.saveTerminals` |
| Open in Hiberterm Desktop App | `hiberterm.openInHiberterm` |

## Settings

| Setting | Type | Default | Description |
| --- | --- | --- | --- |
| `hiberterm.autoResumeClaude` | boolean | `false` | Auto-run `claude --continue` on activation when the folder has resumable sessions. |
| `hiberterm.autoRestoreTerminals` | boolean | `false` | Automatically recreate saved workspace terminals on activation. |
| `hiberterm.promptToRestoreTerminals` | boolean | `true` | Prompt to restore saved terminals on activation (when auto-restore is off). |
| `hiberterm.claudeCommand` | string | `claude` | The command used to launch Claude Code. |

## Install

### From a packaged VSIX
```sh
npm install -g @vscode/vsce   # if you don't have vsce
vsce package                  # produces hiberterm-vscode-0.1.0.vsix
code --install-extension hiberterm-vscode-0.1.0.vsix
```

### Run from source (F5 debug)
1. Open this folder (`vscode-extension`) in VS Code.
2. Press `F5` to launch an Extension Development Host.
3. Open a folder that has a Claude Code session and try the commands.

No `npm install` is required — the extension has no runtime dependencies and
uses only the `vscode` API plus Node built-ins.

## License

MIT — see [LICENSE](./LICENSE).
