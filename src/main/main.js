'use strict';

const { app, BrowserWindow, ipcMain, Tray, Menu, shell, nativeImage } = require('electron');
const path = require('path');

const { IPC } = require('../common/constants');
const { PtyManager } = require('./pty-manager');
const { JsonStore } = require('./store');
const { detectShells, defaultShellId } = require('./shells');
const { setAutoLaunch, isAutoLaunchEnabled, wasLaunchedAtStartup } = require('./autolaunch');
const { openInVSCode, resolveCodeCli } = require('./vscode');
const { probeClaude } = require('./claude');

const isDev = process.argv.includes('--dev');

// ---------------------------------------------------------------------------
// GPU / remote-session handling.
// A GUI process launched in a non-interactive session can't reach the real
// D3D11 device (it belongs to the physically-logged-in desktop session), so
// ANGLE fails to create a swap chain (HRESULT 0x887A0022 =
// DXGI_ERROR_DEVICE_REMOVED) and the GPU process crash-loops — even on a box
// with a real GPU. This happens over an SSH session (OpenSSH sets
// SSH_CONNECTION/SSH_CLIENT) and over Remote Desktop (SESSIONNAME = "RDP-..").
// In those cases — or with an explicit --disable-gpu flag — fall back to
// software rendering, which is plenty for a terminal.
// ---------------------------------------------------------------------------
const isSshSession = !!(process.env.SSH_CONNECTION || process.env.SSH_CLIENT);
const isRdpSession =
  process.platform === 'win32' && /^RDP-/i.test(process.env.SESSIONNAME || '');
const forceSoftware =
  process.argv.includes('--disable-gpu') || isSshSession || isRdpSession;
if (forceSoftware) {
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('disable-gpu');
  app.commandLine.appendSwitch('disable-gpu-compositing');
}

// ---------------------------------------------------------------------------
// Single instance — second launch focuses the existing window instead.
// ---------------------------------------------------------------------------
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

let mainWindow = null;
let tray = null;
let isQuitting = false;

const ptyManager = new PtyManager();

let shells = [];
let settingsStore = null;
let sessionStore = null;

const SETTINGS_DEFAULTS = {
  autoLaunch: true, // honor "auto-popup after restart" out of the box
  startupBehavior: 'window', // 'window' | 'tray'
  minimizeToTray: true,
  restoreSessions: true,
  confirmCloseRunning: true,
  theme: 'hiber-dark',
  fontFamily: 'Cascadia Code, Consolas, "Courier New", monospace',
  fontSize: 14,
  defaultShellId: null,
  claudeAutoResume: true,
  copyOnSelect: false,
};

function userDataFile(name) {
  return path.join(app.getPath('userData'), name);
}

function initStores() {
  settingsStore = new JsonStore(userDataFile('settings.json'), SETTINGS_DEFAULTS);
  sessionStore = new JsonStore(userDataFile('sessions.json'), { tabs: [], activeId: null });
}

// ---------------------------------------------------------------------------
// Window
// ---------------------------------------------------------------------------
function createWindow(startHidden) {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 640,
    minHeight: 400,
    show: false,
    frame: false,
    backgroundColor: '#11131a',
    title: 'Hiberterm',
    icon: path.join(__dirname, '..', '..', 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.bundle.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    if (!startHidden) mainWindow.show();
    if (isDev) mainWindow.webContents.openDevTools({ mode: 'detach' });
  });

  mainWindow.webContents.on('did-finish-load', () => {
    mainWindow.webContents.send(IPC.WINDOW_FOCUS, true);
  });

  // Surface renderer console + load failures to the main stdout (useful in dev).
  if (isDev) {
    mainWindow.webContents.on('console-message', (_e, level, message, line, sourceId) => {
      console.log(`[renderer:${level}] ${message} (${sourceId}:${line})`);
    });
    mainWindow.webContents.on('did-fail-load', (_e, code, desc) => {
      console.log(`[renderer] did-fail-load ${code} ${desc}`);
    });
  }

  mainWindow.on('focus', () => mainWindow.webContents.send(IPC.WINDOW_FOCUS, true));
  mainWindow.on('blur', () => mainWindow.webContents.send(IPC.WINDOW_FOCUS, false));

  // Close = hide to tray (unless really quitting).
  mainWindow.on('close', (e) => {
    if (!isQuitting && settingsStore.get('minimizeToTray', true)) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  // Open external links in the browser, never inside the app.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

function showWindow() {
  if (!mainWindow) createWindow(false);
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

// ---------------------------------------------------------------------------
// Tray
// ---------------------------------------------------------------------------
function createTray() {
  const iconPath = path.join(__dirname, '..', '..', 'assets', 'tray.png');
  let image = nativeImage.createFromPath(iconPath);
  if (image.isEmpty()) {
    // Fallback 1x1 so the app still runs before assets are generated.
    image = nativeImage.createEmpty();
  }
  tray = new Tray(image);
  tray.setToolTip('Hiberterm');
  const menu = Menu.buildFromTemplate([
    { label: 'Open Hiberterm', click: showWindow },
    { type: 'separator' },
    {
      label: 'Start on login',
      type: 'checkbox',
      checked: isAutoLaunchEnabled(),
      click: (item) => {
        settingsStore.set('autoLaunch', item.checked);
        setAutoLaunch(item.checked);
      },
    },
    { type: 'separator' },
    {
      label: 'Quit Hiberterm',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
  tray.on('click', showWindow);
  tray.on('double-click', showWindow);
}

// ---------------------------------------------------------------------------
// IPC wiring
// ---------------------------------------------------------------------------
function wireIpc() {
  ptyManager.onData = (id, data) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC.PTY_DATA, { id, data });
    }
  };
  ptyManager.onExit = (id, exitCode, signal) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC.PTY_EXIT, { id, exitCode, signal });
    }
  };

  ipcMain.handle(IPC.SHELLS_LIST, () => ({
    shells,
    defaultId: settingsStore.get('defaultShellId') || defaultShellId(shells),
  }));

  ipcMain.handle(IPC.PTY_SPAWN, (_e, { id, shellId, cwd, cols, rows, env }) => {
    const shellDef = shells.find((s) => s.id === shellId) || shells.find((s) => s.id === defaultShellId(shells));
    if (!shellDef) return { ok: false, error: 'No shell available.' };
    if (!ptyManager.available()) {
      return { ok: false, error: 'node-pty failed to load. Run "npm run rebuild".' };
    }
    try {
      const { pid } = ptyManager.spawn({ id, shell: shellDef, cwd, cols, rows, env });
      return { ok: true, pid, shell: shellDef };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.on(IPC.PTY_INPUT, (_e, { id, data }) => ptyManager.write(id, data));
  ipcMain.on(IPC.PTY_RESIZE, (_e, { id, cols, rows }) => ptyManager.resize(id, cols, rows));
  ipcMain.on(IPC.PTY_KILL, (_e, { id }) => ptyManager.kill(id));

  // Layout persistence — renderer pushes the full tab list whenever it changes.
  ipcMain.on(IPC.SESSION_SAVE_LAYOUT, (_e, layout) => {
    sessionStore.replace({
      tabs: Array.isArray(layout.tabs) ? layout.tabs : [],
      activeId: layout.activeId || null,
      savedAt: Date.now(),
    });
  });

  ipcMain.handle(IPC.SESSION_LIST, () => ({
    tabs: sessionStore.get('tabs', []),
    activeId: sessionStore.get('activeId', null),
    restoreEnabled: settingsStore.get('restoreSessions', true),
    launchedAtStartup: wasLaunchedAtStartup(),
    claudeAutoResume: settingsStore.get('claudeAutoResume', true),
  }));

  ipcMain.handle(IPC.SETTINGS_GET, () => settingsStore.all());
  ipcMain.handle(IPC.SETTINGS_SET, (_e, partial) => {
    for (const [k, v] of Object.entries(partial || {})) settingsStore.set(k, v);
    if ('autoLaunch' in (partial || {})) setAutoLaunch(partial.autoLaunch);
    return settingsStore.all();
  });

  ipcMain.handle(IPC.VSCODE_OPEN, (_e, targetPath) => openInVSCode(targetPath));
  ipcMain.handle(IPC.CLAUDE_PROBE, (_e, cwd) => probeClaude(cwd));
  ipcMain.on(IPC.OPEN_EXTERNAL, (_e, url) => shell.openExternal(url));

  // Window controls (frameless custom title bar).
  ipcMain.on('window:minimize', () => mainWindow && mainWindow.minimize());
  ipcMain.on('window:toggleMaximize', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.on('window:close', () => mainWindow && mainWindow.close());
  ipcMain.handle('window:isMaximized', () => !!mainWindow && mainWindow.isMaximized());
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    codeCli: resolveCodeCli(),
    platform: process.platform,
  }));
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------
app.on('second-instance', () => showWindow());

app.whenReady().then(() => {
  initStores();
  shells = detectShells();

  // Apply persisted auto-launch preference so it survives reinstalls.
  setAutoLaunch(settingsStore.get('autoLaunch', true));

  wireIpc();

  const startHidden =
    wasLaunchedAtStartup() && settingsStore.get('startupBehavior', 'window') === 'tray';

  createWindow(startHidden);
  createTray();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(false);
    else showWindow();
  });
});

app.on('before-quit', () => {
  isQuitting = true;
  ptyManager.killAll();
});

app.on('window-all-closed', () => {
  // Keep running in tray on Windows; only quit explicitly.
  if (process.platform !== 'darwin' && isQuitting) app.quit();
});
