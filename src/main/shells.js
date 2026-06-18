// Shell detection. Finds every usable shell on the machine and returns a
// normalized list the renderer can show in a picker. The "linux" profiles
// (Git Bash / WSL / busybox) are what give Windows users Linux commands.

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

function exists(p) {
  try {
    return !!p && fs.existsSync(p);
  } catch {
    return false;
  }
}

function firstExisting(candidates) {
  return candidates.find(exists) || null;
}

// Path to the busybox we bundle as a guaranteed-available Linux command set.
// (Downloaded into assets/bin by scripts/fetch-busybox.js; optional.)
function bundledBusybox() {
  const p = path.join(__dirname, '..', '..', 'assets', 'bin', 'busybox.exe');
  return exists(p) ? p : null;
}

function detectWslDistros() {
  try {
    // wsl -l -q prints distro names (UTF-16LE). Empty/err if WSL not set up.
    const out = execFileSync('wsl.exe', ['-l', '-q'], { timeout: 4000 })
      .toString('utf16le')
      .split(/\r?\n/)
      .map((s) => s.replace(/\0/g, '').trim())
      .filter(Boolean);
    return out;
  } catch {
    return [];
  }
}

function detectShells() {
  const shells = [];
  const sysRoot = process.env.SystemRoot || 'C:\\Windows';
  const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
  const localAppData = process.env.LOCALAPPDATA || '';

  // --- PowerShell (Windows PowerShell, always present) ---
  const winPwsh = firstExisting([
    path.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
  ]);
  if (winPwsh) {
    shells.push({
      id: 'powershell',
      label: 'Windows PowerShell',
      path: winPwsh,
      args: [],
      family: 'powershell',
      icon: 'pwsh',
    });
  }

  // --- PowerShell 7+ (pwsh) ---
  const pwsh7 = firstExisting([
    path.join(programFiles, 'PowerShell', '7', 'pwsh.exe'),
    path.join(programFiles, 'PowerShell', '7-preview', 'pwsh.exe'),
  ]);
  if (pwsh7) {
    shells.push({
      id: 'pwsh',
      label: 'PowerShell 7',
      path: pwsh7,
      args: [],
      family: 'powershell',
      icon: 'pwsh',
    });
  }

  // --- cmd.exe ---
  const cmd = firstExisting([path.join(sysRoot, 'System32', 'cmd.exe')]);
  if (cmd) {
    shells.push({
      id: 'cmd',
      label: 'Command Prompt',
      path: cmd,
      args: [],
      family: 'cmd',
      icon: 'cmd',
    });
  }

  // --- Git Bash (primary "Linux commands on Windows" profile) ---
  const gitBash = firstExisting([
    path.join(programFiles, 'Git', 'bin', 'bash.exe'),
    path.join(process.env['ProgramFiles(x86)'] || '', 'Git', 'bin', 'bash.exe'),
    path.join(localAppData, 'Programs', 'Git', 'bin', 'bash.exe'),
  ]);
  if (gitBash) {
    shells.push({
      id: 'git-bash',
      label: 'Git Bash (Linux commands)',
      path: gitBash,
      args: ['-i', '-l'],
      family: 'bash',
      icon: 'bash',
    });
  }

  // --- WSL distros ---
  for (const distro of detectWslDistros()) {
    shells.push({
      id: `wsl-${distro}`,
      label: `WSL: ${distro}`,
      path: path.join(sysRoot, 'System32', 'wsl.exe'),
      args: ['-d', distro],
      family: 'wsl',
      icon: 'linux',
      distro,
    });
  }

  // --- Bundled busybox fallback (guarantees ls/cat/grep/... offline) ---
  const busybox = bundledBusybox();
  if (busybox) {
    shells.push({
      id: 'busybox',
      label: 'BusyBox (bundled Linux commands)',
      path: busybox,
      args: ['sh', '-l'],
      family: 'busybox',
      icon: 'linux',
    });
  }

  return shells;
}

// Pick a sensible default: prefer PowerShell 7, then Windows PowerShell.
function defaultShellId(shells) {
  const order = ['pwsh', 'powershell', 'git-bash', 'cmd'];
  for (const id of order) {
    if (shells.some((s) => s.id === id)) return id;
  }
  return shells[0]?.id;
}

module.exports = { detectShells, defaultShellId, bundledBusybox };
