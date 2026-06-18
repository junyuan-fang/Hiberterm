// Auto-launch on Windows login. Uses Electron's login-item API (writes the
// HKCU\...\Run registry key under the hood). We pass --hidden so the app can
// start minimized to tray, then pop the window per the user's setting.

const { app } = require('electron');

function setAutoLaunch(enabled) {
  if (process.platform !== 'win32' && process.platform !== 'darwin') return;
  app.setLoginItemSettings({
    openAtLogin: !!enabled,
    args: ['--autostart'],
  });
}

function isAutoLaunchEnabled() {
  try {
    return app.getLoginItemSettings({ args: ['--autostart'] }).openAtLogin;
  } catch {
    return false;
  }
}

function wasLaunchedAtStartup() {
  // True when Windows started us at login, or we passed the flag ourselves.
  const settings = (() => {
    try {
      return app.getLoginItemSettings({ args: ['--autostart'] });
    } catch {
      return {};
    }
  })();
  return (
    process.argv.includes('--autostart') ||
    !!settings.wasOpenedAtLogin ||
    !!settings.wasOpenedAsHidden
  );
}

module.exports = { setAutoLaunch, isAutoLaunchEnabled, wasLaunchedAtStartup };
