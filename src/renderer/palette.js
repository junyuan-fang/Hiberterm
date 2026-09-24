// Command palette (Ctrl+Shift+P). A fast, keyboard-driven action launcher.

let app = null;
let actions = [];
let filtered = [];
let sel = 0;

function buildActions() {
  const list = [
    { name: 'New tab', hint: 'Ctrl+Shift+T', run: () => app.newTab({ shellId: app.defaultShellId, cwd: app.activeModel()?.cwd }) },
    { name: 'New tab — pick shell…', run: () => app.openShellMenu() },
    { name: 'Close current tab', hint: 'Ctrl+Shift+W', run: () => app.activeId && app.closeTab(app.activeId) },
    { name: 'Resume Claude in this folder', hint: '✦', run: () => app.resumeClaudeHere() },
    { name: 'Open folder in VS Code', run: () => app.openActiveInVSCode() },
    { name: 'Copy selection', hint: 'Ctrl+Shift+C', run: () => app.copySelection() },
    { name: 'Paste', hint: 'Ctrl+V', run: () => app.pasteClipboard() },
    { name: 'Next tab', hint: 'Ctrl+Tab', run: () => app.nextTab(1) },
    { name: 'Previous tab', hint: 'Ctrl+Shift+Tab', run: () => app.nextTab(-1) },
    { name: 'Increase font size', hint: 'Ctrl+=', run: () => app._fontDelta(1) },
    { name: 'Decrease font size', hint: 'Ctrl+-', run: () => app._fontDelta(-1) },
    { name: 'Settings…', hint: 'Ctrl+,', run: () => import('./settings.js').then((m) => m.openSettings(app)) },
  ];
  // One entry per detected shell.
  for (const s of app.shells) {
    list.push({ name: `New tab: ${s.label}`, run: () => app.newTab({ shellId: s.id, cwd: app.activeModel()?.cwd }) });
  }
  // Jump to each open tab.
  for (const id of app.order) {
    const t = app.tabs.get(id);
    if (t) list.push({ name: `Go to tab: ${t.model.title}`, run: () => app.activateTab(id) });
  }
  return list;
}

function render() {
  const ul = document.querySelector('#palette-list');
  ul.innerHTML = '';
  filtered.forEach((a, i) => {
    const li = document.createElement('li');
    li.className = i === sel ? 'sel' : '';
    li.innerHTML = `<span>${a.name}</span>${a.hint ? `<kbd>${a.hint}</kbd>` : ''}`;
    li.addEventListener('mousedown', (e) => { e.preventDefault(); choose(i); });
    ul.appendChild(li);
  });
}

function filter(q) {
  const query = q.trim().toLowerCase();
  filtered = !query
    ? actions
    : actions.filter((a) => a.name.toLowerCase().includes(query));
  sel = 0;
  render();
}

function choose(i) {
  const a = filtered[i];
  close();
  if (a) a.run();
}

function close() {
  document.querySelector('#palette').classList.add('hidden');
  app.activeTerm()?.focus();
}

export function mountPalette(appInstance) {
  app = appInstance;
  const overlay = document.querySelector('#palette');
  const input = document.querySelector('#palette-input');

  overlay.addEventListener('mousedown', (e) => {
    if (e.target === overlay) close();
  });
  input.addEventListener('input', () => filter(input.value));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, filtered.length - 1); render(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); render(); e.preventDefault(); }
    else if (e.key === 'Enter') { choose(sel); e.preventDefault(); }
    else if (e.key === 'Escape') { close(); e.preventDefault(); }
  });
}

export function openPalette(appInstance) {
  app = appInstance;
  actions = buildActions();
  filtered = actions;
  sel = 0;
  const overlay = document.querySelector('#palette');
  const input = document.querySelector('#palette-input');
  overlay.classList.remove('hidden');
  input.value = '';
  render();
  input.focus();
}
