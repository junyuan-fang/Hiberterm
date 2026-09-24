// Diagnostic: spawn PowerShell exactly like Hiberterm does (with shell
// integration) and dump the raw bytes it emits, so we can see mojibake or
// stray escape sequences. Run: npx electron scripts/capture-output.js
const { app } = require('electron');
const path = require('path');
app.disableHardwareAcceleration();

app.whenReady().then(() => {
  const pty = require('node-pty');
  const PS = `${process.env.SystemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`;
  const script = path.join(__dirname, '..', 'src', 'main', 'shell-integration', 'powershell.ps1');
  const proc = pty.spawn(PS, ['-NoLogo', '-NoExit', '-ExecutionPolicy', 'Bypass', '-Command', `. '${script}'`], {
    name: 'xterm-256color', cols: 80, rows: 24, cwd: process.env.USERPROFILE, env: process.env, useConpty: true,
  });
  let buf = '';
  proc.onData((d) => { buf += d; });
  // Type a command that prints non-ASCII to test encoding.
  setTimeout(() => proc.write('echo "中文测试 ✦ box: ┌─┐"\r'), 800);
  setTimeout(() => {
    const bytes = Buffer.from(buf, 'utf8');
    console.log('=== RAW (JSON-escaped) ===');
    console.log(JSON.stringify(buf));
    console.log('=== HEX of first 400 bytes ===');
    console.log(bytes.slice(0, 400).toString('hex').replace(/(..)/g, '$1 '));
    try { proc.kill(); } catch {}
    app.exit(0);
  }, 2500);
});
