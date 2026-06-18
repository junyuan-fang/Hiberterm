// VS Code integration helpers (host side).
// Opens a folder in VS Code using the `code` CLI shim, resolved robustly so it
// works whether or not `code` is on PATH.

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

function resolveCodeCli() {
  // 1) On PATH
  const onPath = process.env.PATH || '';
  for (const dir of onPath.split(path.delimiter)) {
    for (const name of ['code.cmd', 'code.exe', 'code']) {
      const p = path.join(dir, name);
      try {
        if (fs.existsSync(p)) return p;
      } catch { /* ignore */ }
    }
  }
  // 2) Common install locations
  const localApp = process.env.LOCALAPPDATA || '';
  const candidates = [
    path.join(localApp, 'Programs', 'Microsoft VS Code', 'bin', 'code.cmd'),
    path.join(process.env.ProgramFiles || '', 'Microsoft VS Code', 'bin', 'code.cmd'),
  ];
  return candidates.find((p) => {
    try {
      return fs.existsSync(p);
    } catch {
      return false;
    }
  }) || null;
}

// Open a folder (and optionally a specific file) in VS Code.
function openInVSCode(targetPath) {
  const cli = resolveCodeCli();
  if (!cli) return { ok: false, error: 'VS Code CLI (code) not found.' };
  try {
    const child = spawn(cli, [targetPath], {
      detached: true,
      stdio: 'ignore',
      shell: cli.endsWith('.cmd'),
      windowsHide: true,
    });
    child.unref();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

module.exports = { openInVSCode, resolveCodeCli };
