'use strict';

/**
 * Hiberterm companion VS Code extension.
 *
 * Brings Hiberterm's "resume after reboot" magic inside VS Code:
 *   1. Remembers & restores integrated terminals per workspace.
 *   2. Resumes Claude Code (`claude --continue`) in the current workspace folder.
 *   3. Optionally auto-resumes Claude on activation (setting-gated).
 *   4. Opens the Hiberterm desktop app (best-effort).
 *   5. Shows a status bar item when the workspace has resumable Claude sessions.
 *
 * Plain CommonJS JavaScript, no external dependencies. Uses only the `vscode`
 * API and Node built-ins.
 */

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const os = require('os');
const cp = require('child_process');

/**
 * Key under which the per-workspace terminal list is persisted in
 * workspaceState. We store an array of { name, cwd } records.
 */
const TERMINALS_STATE_KEY = 'hiberterm.savedTerminals';

/** Module-level handle to the status bar item so deactivate() can dispose it. */
let statusBarItem;

/**
 * Compute the Claude Code project slug for an absolute folder path.
 *
 * Claude Code stores per-project transcripts under
 * `~/.claude/projects/<slug>/*.jsonl`, where `<slug>` is the absolute cwd with
 * each of `\`, `/`, `:`, and `.` replaced by `-`.
 *
 * Example: `E:\code\Hiberterm` -> `E--code-Hiberterm`.
 *
 * @param {string} folderPath Absolute path of the workspace folder.
 * @returns {string} The slug used as the project directory name.
 */
function claudeSlug(folderPath) {
  // Match the Hiberterm desktop app encoding EXACTLY: /[\\/:.]/g -> '-'.
  return folderPath.replace(/[\\/:.]/g, '-');
}

/**
 * Determine whether a given folder has resumable Claude Code sessions.
 *
 * We look for `~/.claude/projects/<slug>/` and check whether it contains at
 * least one `*.jsonl` transcript file.
 *
 * @param {string} folderPath Absolute path of the workspace folder.
 * @returns {boolean} True if at least one transcript exists.
 */
function hasResumableClaude(folderPath) {
  if (!folderPath) {
    return false;
  }
  try {
    const slug = claudeSlug(folderPath);
    const projectDir = path.join(os.homedir(), '.claude', 'projects', slug);
    if (!fs.existsSync(projectDir)) {
      return false;
    }
    const stat = fs.statSync(projectDir);
    if (!stat.isDirectory()) {
      return false;
    }
    const entries = fs.readdirSync(projectDir);
    return entries.some((name) => name.toLowerCase().endsWith('.jsonl'));
  } catch (err) {
    // Be conservative: any filesystem error means "no resumable session".
    return false;
  }
}

/**
 * Return the absolute path of the primary workspace folder, or undefined when
 * no folder is open.
 *
 * @returns {string|undefined}
 */
function getPrimaryWorkspaceFolder() {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    return undefined;
  }
  // Use the scheme-less filesystem path of the first folder.
  return folders[0].uri.fsPath;
}

/**
 * Best-effort extraction of a terminal's cwd. VS Code does not expose the live
 * cwd of a terminal, but `creationOptions.cwd` is available for terminals
 * created with an explicit cwd. cwd may be a string or a vscode.Uri.
 *
 * @param {vscode.Terminal} terminal
 * @returns {string|undefined}
 */
function getTerminalCwd(terminal) {
  try {
    const opts = terminal.creationOptions;
    if (opts && typeof opts === 'object' && 'cwd' in opts && opts.cwd) {
      const cwd = opts.cwd;
      if (typeof cwd === 'string') {
        return cwd;
      }
      // vscode.Uri has an fsPath property.
      if (cwd.fsPath) {
        return cwd.fsPath;
      }
    }
  } catch (err) {
    // Ignore and fall through.
  }
  return undefined;
}

/**
 * Snapshot the currently open integrated terminals into an array of
 * { name, cwd } records, falling back to the workspace folder for cwd when it
 * cannot be detected.
 *
 * @returns {Array<{name: string, cwd: (string|undefined)}>}
 */
function snapshotTerminals() {
  const fallbackCwd = getPrimaryWorkspaceFolder();
  const records = [];
  for (const terminal of vscode.window.terminals) {
    const cwd = getTerminalCwd(terminal) || fallbackCwd;
    records.push({ name: terminal.name || 'terminal', cwd });
  }
  return records;
}

/**
 * Persist the current terminal snapshot to workspaceState.
 *
 * @param {vscode.ExtensionContext} context
 * @returns {Promise<number>} number of terminals saved
 */
async function saveTerminals(context) {
  const records = snapshotTerminals();
  await context.workspaceState.update(TERMINALS_STATE_KEY, records);
  return records.length;
}

/**
 * Recreate terminals from the persisted snapshot.
 *
 * @param {vscode.ExtensionContext} context
 * @returns {number} number of terminals restored
 */
function restoreTerminals(context) {
  const records = context.workspaceState.get(TERMINALS_STATE_KEY, []);
  if (!Array.isArray(records) || records.length === 0) {
    return 0;
  }
  let restored = 0;
  for (const record of records) {
    if (!record || typeof record !== 'object') {
      continue;
    }
    const options = { name: record.name || 'terminal' };
    if (record.cwd && typeof record.cwd === 'string' && fs.existsSync(record.cwd)) {
      options.cwd = record.cwd;
    }
    // Create the terminal but do not steal focus / show it eagerly.
    vscode.window.createTerminal(options);
    restored += 1;
  }
  return restored;
}

/**
 * Open a terminal in the given folder and run the Claude command, choosing
 * `claude --continue` when the folder has resumable sessions and plain
 * `claude` otherwise.
 *
 * @param {string|undefined} folderPath
 */
function resumeClaude(folderPath) {
  const config = vscode.workspace.getConfiguration('hiberterm');
  const claudeCommand = config.get('claudeCommand', 'claude') || 'claude';

  const options = { name: 'Claude' };
  if (folderPath && typeof folderPath === 'string' && fs.existsSync(folderPath)) {
    options.cwd = folderPath;
  }

  const terminal = vscode.window.createTerminal(options);
  terminal.show();

  const resumable = hasResumableClaude(folderPath);
  const command = resumable ? `${claudeCommand} --continue` : claudeCommand;
  terminal.sendText(command, true);
}

/**
 * Launch the Hiberterm desktop app, if installed, by spawning `hiberterm`
 * from PATH. Best-effort: report a friendly message on failure.
 */
function openInHiberterm() {
  let child;
  try {
    // Detached so the desktop app keeps running independently of VS Code.
    child = cp.spawn('hiberterm', [], {
      detached: true,
      stdio: 'ignore',
      shell: process.platform === 'win32',
    });
  } catch (err) {
    vscode.window.showWarningMessage(
      'Hiberterm desktop app could not be launched. Make sure "hiberterm" is installed and available on your PATH.'
    );
    return;
  }

  // spawn() reports launch failures asynchronously via the 'error' event
  // (e.g. ENOENT when the executable is not on PATH).
  child.once('error', () => {
    vscode.window.showWarningMessage(
      'Hiberterm desktop app could not be launched. Make sure "hiberterm" is installed and available on your PATH.'
    );
  });

  if (child && typeof child.unref === 'function') {
    child.unref();
  }
}

/**
 * Update the status bar item to reflect Claude resumability for the active
 * workspace folder.
 */
function updateStatusBar() {
  if (!statusBarItem) {
    return;
  }
  const folder = getPrimaryWorkspaceFolder();
  if (folder && hasResumableClaude(folder)) {
    statusBarItem.text = '$(debug-restart) ✦ Claude';
    statusBarItem.tooltip = 'Resume Claude Code in this workspace (claude --continue)';
    statusBarItem.show();
  } else {
    statusBarItem.hide();
  }
}

/**
 * Extension entry point.
 *
 * @param {vscode.ExtensionContext} context
 */
function activate(context) {
  // ---- Status bar item ----
  statusBarItem = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right,
    100
  );
  statusBarItem.command = 'hiberterm.resumeClaude';
  context.subscriptions.push(statusBarItem);
  updateStatusBar();

  // ---- Commands ----
  context.subscriptions.push(
    vscode.commands.registerCommand('hiberterm.resumeClaude', () => {
      const folder = getPrimaryWorkspaceFolder();
      if (!folder) {
        vscode.window.showWarningMessage(
          'Hiberterm: no workspace folder is open. Open a folder to resume Claude there.'
        );
        return;
      }
      resumeClaude(folder);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('hiberterm.saveTerminals', async () => {
      const count = await saveTerminals(context);
      vscode.window.showInformationMessage(
        `Hiberterm: saved ${count} terminal${count === 1 ? '' : 's'} for this workspace.`
      );
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('hiberterm.restoreTerminals', () => {
      const count = restoreTerminals(context);
      if (count === 0) {
        vscode.window.showInformationMessage(
          'Hiberterm: no saved terminals to restore for this workspace.'
        );
      } else {
        vscode.window.showInformationMessage(
          `Hiberterm: restored ${count} terminal${count === 1 ? '' : 's'}.`
        );
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('hiberterm.openInHiberterm', () => {
      openInHiberterm();
    })
  );

  // ---- Keep saved terminal snapshot fresh ----
  // Persist whenever terminals open or close so a crash/reboot does not lose
  // the latest layout.
  context.subscriptions.push(
    vscode.window.onDidOpenTerminal(() => {
      // Fire-and-forget; errors here must never break the extension.
      saveTerminals(context).catch(() => {});
    })
  );
  context.subscriptions.push(
    vscode.window.onDidCloseTerminal(() => {
      saveTerminals(context).catch(() => {});
    })
  );

  // Refresh the status bar when the set of workspace folders changes.
  context.subscriptions.push(
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      updateStatusBar();
    })
  );

  // ---- Activation-time behaviour ----
  const config = vscode.workspace.getConfiguration('hiberterm');
  const autoResumeClaude = config.get('autoResumeClaude', false);
  const autoRestoreTerminals = config.get('autoRestoreTerminals', false);
  const promptToRestoreTerminals = config.get('promptToRestoreTerminals', true);
  const folder = getPrimaryWorkspaceFolder();

  // Restore terminals (auto or prompt). Guard with a flag so we never both
  // auto-restore and prompt.
  const savedTerminals = context.workspaceState.get(TERMINALS_STATE_KEY, []);
  const hasSaved = Array.isArray(savedTerminals) && savedTerminals.length > 0;

  if (hasSaved) {
    if (autoRestoreTerminals) {
      restoreTerminals(context);
    } else if (promptToRestoreTerminals) {
      const count = savedTerminals.length;
      vscode.window
        .showInformationMessage(
          `Hiberterm: restore ${count} saved terminal${count === 1 ? '' : 's'} for this workspace?`,
          'Restore',
          'Dismiss'
        )
        .then((choice) => {
          if (choice === 'Restore') {
            restoreTerminals(context);
          }
        });
    }
  }

  // Auto-resume Claude (setting-gated).
  if (autoResumeClaude && folder && hasResumableClaude(folder)) {
    resumeClaude(folder);
  }
}

/**
 * Extension teardown. Subscriptions registered on the context are disposed
 * automatically; we additionally dispose the status bar item defensively.
 */
function deactivate() {
  if (statusBarItem) {
    statusBarItem.dispose();
    statusBarItem = undefined;
  }
}

module.exports = {
  activate,
  deactivate,
  // Exported for potential testing / reuse.
  hasResumableClaude,
  claudeSlug,
};
