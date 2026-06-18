// Headless smoke test: boots Electron's main process (no window), spawns a real
// pty via node-pty, runs a command, and verifies we get output back.
// Run with:  npx electron scripts/smoke-pty.js

const { app } = require('electron');

app.disableHardwareAcceleration();

app.whenReady().then(async () => {
  let pty;
  try {
    pty = require('node-pty');
  } catch (err) {
    console.error('SMOKE FAIL: node-pty did not load:', err.message);
    app.exit(1);
    return;
  }

  const shell = process.env.SystemRoot
    ? `${process.env.SystemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`
    : 'powershell.exe';

  const proc = pty.spawn(shell, ['-NoLogo', '-NoProfile', '-Command', 'Write-Output HIBERTERM_OK; exit'], {
    name: 'xterm-256color',
    cols: 80,
    rows: 24,
    cwd: process.cwd(),
    env: process.env,
    useConpty: true,
  });

  let buf = '';
  const timeout = setTimeout(() => {
    console.error('SMOKE FAIL: timed out waiting for pty output');
    try { proc.kill(); } catch {}
    app.exit(2);
  }, 12000);

  proc.onData((d) => { buf += d; });
  proc.onExit(({ exitCode }) => {
    clearTimeout(timeout);
    if (buf.includes('HIBERTERM_OK')) {
      console.log('SMOKE PASS: pty spawned, ConPTY works, output received. exitCode=' + exitCode);
      app.exit(0);
    } else {
      console.error('SMOKE FAIL: did not see expected marker. Got:\n' + JSON.stringify(buf.slice(0, 300)));
      app.exit(3);
    }
  });
});
