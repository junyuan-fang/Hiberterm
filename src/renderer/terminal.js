// Term: a thin wrapper around an xterm.js terminal for one tab.
// Owns the addons, parses Hiberterm's OSC 633 (cwd + last command), and bridges
// keystrokes to the pty in the main process.

import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { SearchAddon } from '@xterm/addon-search';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { WebglAddon } from '@xterm/addon-webgl';

let _seq = 0;
export function newId() {
  // crypto.randomUUID is available in the Electron renderer.
  try {
    return crypto.randomUUID();
  } catch {
    return `t${Date.now()}-${_seq++}`;
  }
}

export class Term {
  constructor({ id, theme, fontFamily, fontSize, onCwd, onCommand, onKey, onTitle, onContext, onSelection }) {
    this.id = id || newId();
    this.cwd = null;
    this.lastCommand = null;
    this.onCwd = onCwd || (() => {});
    this.onCommand = onCommand || (() => {});
    this.onTitle = onTitle || (() => {});
    this.onContext = onContext || (() => {});
    this.onSelection = onSelection || (() => {});

    this.el = document.createElement('div');
    this.el.className = 'term-instance';

    this.term = new Terminal({
      fontFamily: fontFamily || 'Cascadia Code, Consolas, monospace',
      fontSize: fontSize || 14,
      lineHeight: 1.15,
      cursorBlink: true,
      cursorStyle: 'bar',
      allowProposedApi: true,
      scrollback: 10000,
      theme,
      macOptionIsMeta: true,
    });

    this.fitAddon = new FitAddon();
    this.searchAddon = new SearchAddon();
    this.term.loadAddon(this.fitAddon);
    this.term.loadAddon(this.searchAddon);
    this.term.loadAddon(new Unicode11Addon());
    this.term.unicode.activeVersion = '11';
    this.term.loadAddon(
      new WebLinksAddon((event, uri) => {
        // ctrl/cmd-click opens links to match editor conventions.
        if (event.ctrlKey || event.metaKey) window.hiber.openExternal(uri);
      })
    );

    // Custom key handling for app-level shortcuts (return false => xterm ignores).
    if (onKey) {
      this.term.attachCustomKeyEventHandler((e) => onKey(e, this));
    }

    // OSC 633: P;Cwd=<path>  and  E;<commandline>
    this.term.parser.registerOscHandler(633, (data) => {
      const sep = data.indexOf(';');
      const type = sep === -1 ? data : data.slice(0, sep);
      const payload = sep === -1 ? '' : data.slice(sep + 1);
      if (type === 'P' && payload.startsWith('Cwd=')) {
        const cwd = payload.slice(4);
        if (cwd && cwd !== this.cwd) {
          this.cwd = cwd;
          this.onCwd(this.id, cwd);
        }
      } else if (type === 'E') {
        this.lastCommand = payload;
        this.onCommand(this.id, payload);
      }
      return true; // handled
    });

    this.term.onTitleChange((t) => this.onTitle(this.id, t));
    this.term.onData((d) => window.hiber.input(this.id, d));
    this.term.onSelectionChange(() => this.onSelection(this));
  }

  hasSelection() {
    return this.term.hasSelection();
  }
  getSelection() {
    return this.term.getSelection();
  }
  clearSelection() {
    this.term.clearSelection();
  }
  paste(text) {
    if (text) this.term.paste(text);
  }

  mount(parent) {
    parent.appendChild(this.el);
    this.term.open(this.el);

    // Right-click: copy the selection if there is one, otherwise paste
    // (the Windows Terminal convention). Middle-click pastes.
    this.el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.onContext(this, e);
    });
    this.el.addEventListener('auxclick', (e) => {
      if (e.button === 1) {
        e.preventDefault();
        this.onContext(this, e, 'paste');
      }
    });
    // WebGL renderer for smooth scrolling; fall back gracefully.
    try {
      const webgl = new WebglAddon();
      webgl.onContextLoss(() => webgl.dispose());
      this.term.loadAddon(webgl);
    } catch {
      /* canvas/DOM fallback is automatic */
    }
    this.fit();
  }

  fit() {
    try {
      this.fitAddon.fit();
      const { cols, rows } = this.term;
      window.hiber.resize(this.id, cols, rows);
      return { cols, rows };
    } catch {
      return null;
    }
  }

  write(data) {
    this.term.write(data);
  }

  focus() {
    this.term.focus();
  }

  setTheme(theme) {
    this.term.options.theme = theme;
  }

  setFont(fontFamily, fontSize) {
    if (fontFamily) this.term.options.fontFamily = fontFamily;
    if (fontSize) this.term.options.fontSize = fontSize;
    this.fit();
  }

  changeFontSize(delta) {
    const next = Math.max(8, Math.min(32, (this.term.options.fontSize || 14) + delta));
    this.term.options.fontSize = next;
    this.fit();
    return next;
  }

  search(query, opts) {
    if (query) this.searchAddon.findNext(query, opts);
  }

  dispose() {
    try {
      this.term.dispose();
    } catch { /* ignore */ }
    this.el.remove();
  }
}
