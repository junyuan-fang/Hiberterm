// Manages node-pty processes. Each terminal tab in the renderer maps to one
// pty here, keyed by a renderer-chosen id. Builds the right launch arguments
// to inject Hiberterm's shell integration per shell family.

const path = require('path');
const os = require('os');

let pty;
try {
  pty = require('node-pty');
} catch (err) {
  // Surface a clear message later; renderer will show a friendly error.
  pty = null;
  console.error('[pty] node-pty failed to load:', err.message);
}

const INTEGRATION_DIR = path.join(__dirname, 'shell-integration');
const PS_SCRIPT = path.join(INTEGRATION_DIR, 'powershell.ps1');
const BASH_SCRIPT = path.join(INTEGRATION_DIR, 'bash.sh');

class PtyManager {
  constructor() {
    /** @type {Map<string, {proc: any, shell: object}>} */
    this.sessions = new Map();
    this.onData = () => {};
    this.onExit = () => {};
  }

  available() {
    return !!pty;
  }

  // Build args + env that inject shell integration without clobbering the
  // user's normal shell behavior.
  _launchSpec(shell) {
    const baseArgs = Array.isArray(shell.args) ? [...shell.args] : [];
    switch (shell.family) {
      case 'powershell':
        return {
          args: ['-NoLogo', '-NoExit', '-ExecutionPolicy', 'Bypass', '-Command', `. '${PS_SCRIPT}'`],
        };
      case 'bash':
      case 'busybox': {
        // busybox: path is busybox.exe and args already start with "sh"; for
        // real bash we inject our rcfile.
        if (shell.family === 'busybox') {
          return { args: baseArgs };
        }
        return { args: ['--rcfile', BASH_SCRIPT, '-i'] };
      }
      case 'wsl':
        // Keep WSL simple & robust; integration path translation is out of scope.
        return { args: baseArgs };
      case 'cmd':
      default:
        return { args: baseArgs };
    }
  }

  spawn({ id, shell, cwd, cols, rows, env }) {
    if (!pty) throw new Error('node-pty is not available. Run "npm run rebuild".');
    if (this.sessions.has(id)) {
      this.kill(id);
    }

    const spec = this._launchSpec(shell);
    const workingDir = cwd && cwd.length ? cwd : os.homedir();

    const proc = pty.spawn(shell.path, spec.args, {
      name: 'xterm-256color',
      cols: cols || 80,
      rows: rows || 24,
      cwd: workingDir,
      env: { ...process.env, TERM: 'xterm-256color', HIBERTERM: '1', ...(env || {}) },
      useConpty: true,
    });

    proc.onData((data) => this.onData(id, data));
    proc.onExit(({ exitCode, signal }) => {
      this.sessions.delete(id);
      this.onExit(id, exitCode, signal);
    });

    this.sessions.set(id, { proc, shell });
    return { pid: proc.pid };
  }

  write(id, data) {
    const s = this.sessions.get(id);
    if (s) s.proc.write(data);
  }

  resize(id, cols, rows) {
    const s = this.sessions.get(id);
    if (s) {
      try {
        s.proc.resize(Math.max(1, cols), Math.max(1, rows));
      } catch { /* pty may have exited */ }
    }
  }

  kill(id) {
    const s = this.sessions.get(id);
    if (s) {
      try {
        s.proc.kill();
      } catch { /* ignore */ }
      this.sessions.delete(id);
    }
  }

  killAll() {
    for (const id of [...this.sessions.keys()]) this.kill(id);
  }
}

module.exports = { PtyManager };
