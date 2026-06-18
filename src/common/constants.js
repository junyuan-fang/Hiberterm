// Shared constants between main and renderer processes.
// CommonJS so it can be required from main and bundled into the renderer.

const IPC = {
  // renderer -> main
  PTY_SPAWN: 'pty:spawn',
  PTY_INPUT: 'pty:input',
  PTY_RESIZE: 'pty:resize',
  PTY_KILL: 'pty:kill',
  SESSION_UPDATE: 'session:update', // renderer tells main about cwd / lastCommand / title
  SESSION_LIST: 'session:list', // ask for persisted sessions to restore
  SESSION_SAVE_LAYOUT: 'session:saveLayout',
  SHELLS_LIST: 'shells:list',
  SETTINGS_GET: 'settings:get',
  SETTINGS_SET: 'settings:set',
  VSCODE_OPEN: 'vscode:open',
  OPEN_EXTERNAL: 'shell:openExternal',
  CLAUDE_PROBE: 'claude:probe', // does this cwd have resumable claude sessions?

  // main -> renderer
  PTY_DATA: 'pty:data',
  PTY_EXIT: 'pty:exit',
  RESTORE_SESSIONS: 'session:restore',
  WINDOW_FOCUS: 'window:focus',
  MENU_ACTION: 'menu:action',
};

// Custom OSC code Hiberterm's shell-integration scripts emit so the terminal
// always knows the live cwd, the command being run, and command boundaries.
// Format: ESC ] 633 ; <type> ; <payload> BEL   (we piggyback on VS Code's 633 protocol)
const OSC_HIBERTERM = 633;

module.exports = { IPC, OSC_HIBERTERM };
