'use strict';

const { contextBridge, ipcRenderer } = require('electron');
const { IPC } = require('../common/constants');

// A narrow, safe surface for the renderer. No Node globals leak through.
contextBridge.exposeInMainWorld('hiber', {
  // --- PTY ---
  spawn: (opts) => ipcRenderer.invoke(IPC.PTY_SPAWN, opts),
  input: (id, data) => ipcRenderer.send(IPC.PTY_INPUT, { id, data }),
  resize: (id, cols, rows) => ipcRenderer.send(IPC.PTY_RESIZE, { id, cols, rows }),
  kill: (id) => ipcRenderer.send(IPC.PTY_KILL, { id }),
  onData: (cb) => {
    const h = (_e, payload) => cb(payload);
    ipcRenderer.on(IPC.PTY_DATA, h);
    return () => ipcRenderer.removeListener(IPC.PTY_DATA, h);
  },
  onExit: (cb) => {
    const h = (_e, payload) => cb(payload);
    ipcRenderer.on(IPC.PTY_EXIT, h);
    return () => ipcRenderer.removeListener(IPC.PTY_EXIT, h);
  },

  // --- Shells / sessions / settings ---
  listShells: () => ipcRenderer.invoke(IPC.SHELLS_LIST),
  saveLayout: (layout) => ipcRenderer.send(IPC.SESSION_SAVE_LAYOUT, layout),
  listSessions: () => ipcRenderer.invoke(IPC.SESSION_LIST),
  getSettings: () => ipcRenderer.invoke(IPC.SETTINGS_GET),
  setSettings: (partial) => ipcRenderer.invoke(IPC.SETTINGS_SET, partial),

  // --- Integrations ---
  openInVSCode: (p) => ipcRenderer.invoke(IPC.VSCODE_OPEN, p),
  probeClaude: (cwd) => ipcRenderer.invoke(IPC.CLAUDE_PROBE, cwd),
  openExternal: (url) => ipcRenderer.send(IPC.OPEN_EXTERNAL, url),

  // --- Window ---
  minimize: () => ipcRenderer.send('window:minimize'),
  toggleMaximize: () => ipcRenderer.send('window:toggleMaximize'),
  closeWindow: () => ipcRenderer.send('window:close'),
  isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  appInfo: () => ipcRenderer.invoke('app:info'),
  onWindowFocus: (cb) => {
    const h = (_e, focused) => cb(focused);
    ipcRenderer.on(IPC.WINDOW_FOCUS, h);
    return () => ipcRenderer.removeListener(IPC.WINDOW_FOCUS, h);
  },
});
