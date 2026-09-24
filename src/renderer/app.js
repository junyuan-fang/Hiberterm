// App controller: owns tabs, layout persistence, restore-on-launch, and the
// Claude auto-resume behavior that is Hiberterm's reason for existing.

import { Term, newId } from './terminal.js';
import { THEMES, applyUiTheme } from './themes.js';
import { mountPalette, openPalette } from './palette.js';
import { mountSettings, openSettings } from './settings.js';

const $ = (sel) => document.querySelector(sel);

function isClaudeCommand(cmd) {
  return !!cmd && /^\s*claude(\.exe)?(\s|$)/i.test(cmd);
}

export class App {
  constructor() {
    /** @type {Map<string, {term: Term, model: object, tabEl: HTMLElement}>} */
    this.tabs = new Map();
    this.order = [];
    this.activeId = null;
    this.shells = [];
    this.defaultShellId = null;
    this.settings = {};
    this.theme = THEMES['hiber-dark'];
    this._saveTimer = null;
    this.termsRoot = $('#terms');
    this.tabsRoot = $('#tabs');
  }

  async init() {
    this.settings = await window.hiber.getSettings();
    this.theme = applyUiTheme(this.settings.theme);
    document.documentElement.style.setProperty('--font-size', `${this.settings.fontSize}px`);

    const shellInfo = await window.hiber.listShells();
    this.shells = shellInfo.shells || [];
    this.defaultShellId = shellInfo.defaultId;

    // Route pty data/exit to the owning terminal.
    window.hiber.onData(({ id, data }) => {
      const t = this.tabs.get(id);
      if (t) t.term.write(data);
    });
    window.hiber.onExit(({ id }) => this._onPtyExit(id));

    this._wireChrome();
    this._wireShortcuts();
    mountPalette(this);
    mountSettings(this);

    await this._restoreOrStart();

    window.addEventListener('resize', () => this.activeTerm()?.fit());
  }

  // -------------------------------------------------------------------------
  // Restore on launch — the headline feature.
  // -------------------------------------------------------------------------
  async _restoreOrStart() {
    const saved = await window.hiber.listSessions();
    const tabs = (saved.restoreEnabled && Array.isArray(saved.tabs)) ? saved.tabs : [];

    if (!tabs.length) {
      this.newTab({ shellId: this.defaultShellId });
      return;
    }

    for (const model of tabs) {
      const claudeWanted =
        saved.claudeAutoResume && isClaudeCommand(model.lastCommand);
      await this.newTab({
        shellId: model.shellId,
        cwd: model.cwd,
        title: model.title,
        lastCommand: model.lastCommand,
        bootstrap: claudeWanted ? 'claude --continue' : null,
        restoring: true,
      });
    }
    const toActivate = saved.activeId && this.tabs.has(saved.activeId)
      ? saved.activeId
      : this.order[0];
    if (toActivate) this.activateTab(toActivate);
  }

  // -------------------------------------------------------------------------
  // Tabs
  // -------------------------------------------------------------------------
  async newTab(opts = {}) {
    const id = newId();
    const shellId = opts.shellId || this.defaultShellId;
    const shellDef = this.shells.find((s) => s.id === shellId) || this.shells[0];

    const model = {
      id,
      shellId,
      cwd: opts.cwd || null,
      title: opts.title || (shellDef ? shellDef.label : 'Terminal'),
      lastCommand: opts.lastCommand || null,
    };

    const term = new Term({
      id,
      theme: this.theme.xterm,
      fontFamily: this.settings.fontFamily,
      fontSize: this.settings.fontSize,
      onCwd: (tid, cwd) => this._onCwd(tid, cwd),
      onCommand: (tid, cmd) => this._onCommand(tid, cmd),
      onTitle: (tid, title) => this._onTitle(tid, title),
      onKey: (e) => this._handleKey(e),
      onContext: (term, ev, force) => this._handleContextMenu(term, force),
      onSelection: (term) => this._handleSelectionChange(term),
    });

    const tabEl = this._renderTab(model);
    this.tabs.set(id, { term, model, tabEl });
    this.order.push(id);

    term.mount(this.termsRoot);
    const dims = term.fit() || { cols: 80, rows: 24 };

    const res = await window.hiber.spawn({
      id,
      shellId,
      cwd: model.cwd,
      cols: dims.cols,
      rows: dims.rows,
    });

    if (!res.ok) {
      term.write(`\r\n\x1b[31mHiberterm: failed to start shell — ${res.error}\x1b[0m\r\n`);
    } else if (opts.bootstrap) {
      // Give the shell a beat to print its prompt, then resume Claude.
      term.write(`\r\n\x1b[36m↻ Resuming Claude session…\x1b[0m\r\n`);
      setTimeout(() => window.hiber.input(id, `${opts.bootstrap}\r`), 700);
    }

    this.activateTab(id);
    this._saveLayout();
    return id;
  }

  closeTab(id) {
    const t = this.tabs.get(id);
    if (!t) return;
    window.hiber.kill(id);
    t.term.dispose();
    t.tabEl.remove();
    this.tabs.delete(id);
    this.order = this.order.filter((x) => x !== id);

    if (this.activeId === id) {
      const next = this.order[this.order.length - 1];
      if (next) this.activateTab(next);
      else this.newTab({ shellId: this.defaultShellId });
    }
    this._saveLayout();
  }

  activateTab(id) {
    if (!this.tabs.has(id)) return;
    this.activeId = id;
    for (const [tid, t] of this.tabs) {
      const active = tid === id;
      t.term.el.classList.toggle('active', active);
      t.tabEl.classList.toggle('active', active);
    }
    const t = this.tabs.get(id);
    t.term.focus();
    t.term.fit();
    this._updateStatus(t.model);
    this._saveLayout();
  }

  nextTab(dir = 1) {
    if (this.order.length < 2) return;
    const i = this.order.indexOf(this.activeId);
    const n = (i + dir + this.order.length) % this.order.length;
    this.activateTab(this.order[n]);
  }

  activeTerm() {
    const t = this.tabs.get(this.activeId);
    return t ? t.term : null;
  }
  activeModel() {
    const t = this.tabs.get(this.activeId);
    return t ? t.model : null;
  }

  // -------------------------------------------------------------------------
  // Terminal event handlers
  // -------------------------------------------------------------------------
  _onCwd(id, cwd) {
    const t = this.tabs.get(id);
    if (!t) return;
    t.model.cwd = cwd;
    if (id === this.activeId) this._updateStatus(t.model);
    this._saveLayout();
    // Refresh the "Claude resumable" badge for the active tab.
    if (id === this.activeId) this._refreshClaudeBadge(cwd);
  }

  _onCommand(id, cmd) {
    const t = this.tabs.get(id);
    if (!t) return;
    // Ignore our own shell-integration bootstrap so it isn't mistaken for a
    // user command during restore.
    if (/shell-integration|powershell\.ps1|bash\.sh|__hiberterm/i.test(cmd)) return;
    t.model.lastCommand = cmd;
    this._saveLayout();
  }

  _onTitle(id, title) {
    const t = this.tabs.get(id);
    if (!t || !title) return;
    // Keep the shell label as a prefix-free clean title.
    t.model.title = title;
    const label = t.tabEl.querySelector('.tab-label');
    if (label) label.textContent = title;
    if (id === this.activeId) this._updateStatus(t.model);
  }

  _onPtyExit(id) {
    const t = this.tabs.get(id);
    if (!t) return;
    t.term.write('\r\n\x1b[90m[process exited — press Enter to close this tab]\x1b[0m\r\n');
    // Close on the next Enter keypress.
    const sub = t.term.term.onKey(({ domEvent }) => {
      if (domEvent.key === 'Enter') {
        sub.dispose();
        this.closeTab(id);
      }
    });
  }

  // -------------------------------------------------------------------------
  // Claude / VS Code actions
  // -------------------------------------------------------------------------
  async resumeClaudeHere() {
    const m = this.activeModel();
    if (!m) return;
    const probe = await window.hiber.probeClaude(m.cwd);
    const cmd = probe.resumable ? 'claude --continue' : 'claude';
    window.hiber.input(this.activeId, `${cmd}\r`);
    this.activeTerm()?.focus();
  }

  async openActiveInVSCode() {
    const m = this.activeModel();
    if (!m || !m.cwd) return;
    const res = await window.hiber.openInVSCode(m.cwd);
    if (!res.ok) this._toast(res.error || 'Could not open VS Code');
  }

  async _refreshClaudeBadge(cwd) {
    const badge = $('#status-claude');
    if (!cwd) {
      badge.classList.add('hidden');
      return;
    }
    try {
      const probe = await window.hiber.probeClaude(cwd);
      badge.classList.toggle('hidden', !probe.resumable);
      if (probe.resumable) badge.title = `${probe.count} Claude session(s) in this folder — click to resume`;
    } catch {
      badge.classList.add('hidden');
    }
  }

  // -------------------------------------------------------------------------
  // Persistence (debounced)
  // -------------------------------------------------------------------------
  _saveLayout() {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => {
      const tabs = this.order
        .map((id) => this.tabs.get(id))
        .filter(Boolean)
        .map((t) => ({
          id: t.model.id,
          shellId: t.model.shellId,
          cwd: t.model.cwd,
          title: t.model.title,
          lastCommand: t.model.lastCommand,
        }));
      window.hiber.saveLayout({ tabs, activeId: this.activeId });
    }, 300);
  }

  // -------------------------------------------------------------------------
  // Chrome (title bar buttons, status bar)
  // -------------------------------------------------------------------------
  _renderTab(model) {
    const el = document.createElement('div');
    el.className = 'tab';
    el.dataset.id = model.id;
    el.innerHTML = `<span class="tab-dot"></span><span class="tab-label"></span><span class="tab-close" title="Close">✕</span>`;
    el.querySelector('.tab-label').textContent = model.title;
    el.addEventListener('mousedown', (e) => {
      if (e.target.classList.contains('tab-close')) return;
      this.activateTab(model.id);
    });
    el.querySelector('.tab-close').addEventListener('click', (e) => {
      e.stopPropagation();
      this.closeTab(model.id);
    });
    this.tabsRoot.appendChild(el);
    return el;
  }

  _updateStatus(model) {
    const shell = this.shells.find((s) => s.id === model.shellId);
    $('#status-shell').textContent = shell ? shell.label : model.shellId || '';
    $('#status-cwd').textContent = model.cwd || '';
  }

  _toast(msg) {
    const hint = $('#status-hint');
    const prev = hint.textContent;
    hint.textContent = msg;
    hint.classList.add('toast');
    setTimeout(() => {
      hint.textContent = prev;
      hint.classList.remove('toast');
    }, 2600);
  }

  _wireChrome() {
    $('#newtab').addEventListener('click', () => this.newTab({ shellId: this.defaultShellId }));
    $('#newtab-menu').addEventListener('click', () => this.openShellMenu());
    $('#btn-claude').addEventListener('click', () => this.resumeClaudeHere());
    $('#btn-vscode').addEventListener('click', () => this.openActiveInVSCode());
    $('#btn-palette').addEventListener('click', () => openPalette(this));
    $('#btn-settings').addEventListener('click', () => openSettings(this));
    $('#status-claude').addEventListener('click', () => this.resumeClaudeHere());

    $('#win-min').addEventListener('click', () => window.hiber.minimize());
    $('#win-max').addEventListener('click', () => window.hiber.toggleMaximize());
    $('#win-close').addEventListener('click', () => window.hiber.closeWindow());

    // Shell picker menu
    this.shellMenuEl = $('#shellmenu');
    this.shellMenuEl.addEventListener('mousedown', (e) => {
      if (e.target === this.shellMenuEl) this.shellMenuEl.classList.add('hidden');
    });
  }

  openShellMenu() {
    const list = $('#shellmenu-list');
    list.innerHTML = '';
    for (const s of this.shells) {
      const li = document.createElement('li');
      li.textContent = s.label;
      li.addEventListener('click', () => {
        this.shellMenuEl.classList.add('hidden');
        this.newTab({ shellId: s.id, cwd: this.activeModel()?.cwd });
      });
      list.appendChild(li);
    }
    this.shellMenuEl.classList.remove('hidden');
  }

  // -------------------------------------------------------------------------
  // Keyboard shortcuts (intercepted before xterm sees them)
  // -------------------------------------------------------------------------
  _wireShortcuts() {
    // Document-level fallback for when no terminal is focused (overlays, etc.).
    document.addEventListener('keydown', (e) => {
      if (this._handleKey(e) === false) {
        e.preventDefault();
        e.stopPropagation();
      }
    });
  }

  // Returns false when the app consumed the key (so xterm should ignore it).
  _handleKey(e) {
    if (e.type !== 'keydown') return true;
    const ctrl = e.ctrlKey;
    const shift = e.shiftKey;
    const k = e.key.toLowerCase();

    if (ctrl && shift && k === 't') { this.newTab({ shellId: this.defaultShellId, cwd: this.activeModel()?.cwd }); return false; }
    if (ctrl && shift && k === 'w') { if (this.activeId) this.closeTab(this.activeId); return false; }
    if (ctrl && shift && k === 'p') { openPalette(this); return false; }
    if (ctrl && k === ',') { openSettings(this); return false; }
    if (ctrl && e.key === 'Tab') { this.nextTab(shift ? -1 : 1); return false; }
    if (ctrl && (k === '=' || k === '+')) { this._fontDelta(1); return false; }
    if (ctrl && k === '-') { this._fontDelta(-1); return false; }

    const term = this.activeTerm();
    // Copy: Ctrl+Shift+C or Ctrl+Insert
    if (term && ((ctrl && shift && k === 'c') || (ctrl && e.key === 'Insert'))) {
      this.copySelection(term);
      return false;
    }
    // Smart Ctrl+C: copy when there's a selection, otherwise fall through so the
    // shell still receives SIGINT (the normal terminal behavior).
    if (term && ctrl && !shift && k === 'c' && term.hasSelection()) {
      this.copySelection(term);
      return false;
    }
    // Paste: Ctrl+V, Ctrl+Shift+V, or Shift+Insert
    if (term && ((ctrl && k === 'v') || (shift && e.key === 'Insert'))) {
      this.pasteClipboard(term);
      return false;
    }
    // Ctrl+1..9 -> jump to tab
    if (ctrl && /^[1-9]$/.test(e.key)) {
      const idx = parseInt(e.key, 10) - 1;
      if (this.order[idx]) this.activateTab(this.order[idx]);
      return false;
    }
    return true;
  }

  // -------------------------------------------------------------------------
  // Clipboard
  // -------------------------------------------------------------------------
  async copySelection(term) {
    const t = term || this.activeTerm();
    if (!t || !t.hasSelection()) return false;
    try {
      await navigator.clipboard.writeText(t.getSelection());
      t.clearSelection();
      this._toast('Copied');
      return true;
    } catch {
      return false;
    }
  }

  async pasteClipboard(term) {
    const t = term || this.activeTerm();
    if (!t) return;
    try {
      const text = await navigator.clipboard.readText();
      if (text) t.paste(text);
    } catch { /* clipboard blocked */ }
  }

  // Right-click / middle-click: copy if there's a selection, else paste.
  _handleContextMenu(term, force) {
    if (force === 'paste') return this.pasteClipboard(term);
    if (term.hasSelection()) return this.copySelection(term);
    return this.pasteClipboard(term);
  }

  _handleSelectionChange(term) {
    if (!this.settings.copyOnSelect) return;
    if (term !== this.activeTerm()) return;
    const sel = term.getSelection();
    if (sel) navigator.clipboard.writeText(sel).catch(() => {});
  }

  _fontDelta(delta) {
    const term = this.activeTerm();
    if (!term) return;
    const next = term.changeFontSize(delta);
    this.settings.fontSize = next;
    window.hiber.setSettings({ fontSize: next });
  }

  applyTheme(themeId) {
    this.theme = applyUiTheme(themeId);
    for (const { term } of this.tabs.values()) term.setTheme(this.theme.xterm);
    this.settings.theme = themeId;
    window.hiber.setSettings({ theme: themeId });
  }

  applyFont({ fontFamily, fontSize }) {
    if (fontFamily) this.settings.fontFamily = fontFamily;
    if (fontSize) this.settings.fontSize = fontSize;
    for (const { term } of this.tabs.values()) {
      term.setFont(this.settings.fontFamily, this.settings.fontSize);
    }
    window.hiber.setSettings({
      fontFamily: this.settings.fontFamily,
      fontSize: this.settings.fontSize,
    });
  }
}
