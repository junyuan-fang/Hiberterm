// Settings panel. Reads/writes settings via the main process and applies them
// live (theme, font, auto-launch, restore behavior).

import { THEMES } from './themes.js';

let app = null;

function row(label, desc, controlEl) {
  const el = document.createElement('div');
  el.className = 'setting-row';
  const left = document.createElement('div');
  left.className = 'setting-meta';
  left.innerHTML = `<div class="setting-label">${label}</div><div class="setting-desc">${desc || ''}</div>`;
  el.appendChild(left);
  el.appendChild(controlEl);
  return el;
}

function toggle(checked, onChange) {
  const wrap = document.createElement('label');
  wrap.className = 'switch';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = !!checked;
  input.addEventListener('change', () => onChange(input.checked));
  const slider = document.createElement('span');
  slider.className = 'slider';
  wrap.appendChild(input);
  wrap.appendChild(slider);
  return wrap;
}

function select(options, value, onChange) {
  const sel = document.createElement('select');
  for (const o of options) {
    const opt = document.createElement('option');
    opt.value = o.value;
    opt.textContent = o.label;
    if (o.value === value) opt.selected = true;
    sel.appendChild(opt);
  }
  sel.addEventListener('change', () => onChange(sel.value));
  return sel;
}

async function persist(partial) {
  app.settings = await window.hiber.setSettings(partial);
}

export function mountSettings(appInstance) {
  app = appInstance;
  document.querySelector('#settings-close').addEventListener('click', close);
  document.querySelector('#settings').addEventListener('mousedown', (e) => {
    if (e.target.id === 'settings') close();
  });
}

function close() {
  document.querySelector('#settings').classList.add('hidden');
  app.activeTerm()?.focus();
}

export async function openSettings(appInstance) {
  app = appInstance;
  const s = app.settings;
  const body = document.querySelector('#settings-body');
  body.innerHTML = '';

  // --- Startup / restore ---
  body.appendChild(sectionTitle('Startup & restore'));
  body.appendChild(row('Start Hiberterm on login', 'Auto-launch when Windows starts so your sessions are always here.',
    toggle(s.autoLaunch, (v) => persist({ autoLaunch: v }))));
  body.appendChild(row('When launched at login', 'Pop the window open, or stay quietly in the tray.',
    select([{ value: 'window', label: 'Open the window' }, { value: 'tray', label: 'Start minimized to tray' }],
      s.startupBehavior, (v) => persist({ startupBehavior: v }))));
  body.appendChild(row('Restore tabs after restart', 'Reopen every tab in its folder when Hiberterm starts.',
    toggle(s.restoreSessions, (v) => persist({ restoreSessions: v }))));
  body.appendChild(row('Auto-resume Claude', 'Tabs that were running Claude run "claude --continue" on restore.',
    toggle(s.claudeAutoResume, (v) => persist({ claudeAutoResume: v }))));
  body.appendChild(row('Minimize to tray on close', 'Keep running in the background instead of quitting.',
    toggle(s.minimizeToTray, (v) => persist({ minimizeToTray: v }))));

  // --- Appearance ---
  body.appendChild(sectionTitle('Appearance'));
  body.appendChild(row('Theme', 'Color scheme for the terminal and window.',
    select(Object.entries(THEMES).map(([k, v]) => ({ value: k, label: v.name })), s.theme,
      (v) => app.applyTheme(v))));
  body.appendChild(row('Font size', 'Terminal text size in pixels.',
    select([10, 11, 12, 13, 14, 15, 16, 18, 20].map((n) => ({ value: String(n), label: String(n) })),
      String(s.fontSize), (v) => app.applyFont({ fontSize: parseInt(v, 10) }))));
  body.appendChild(row('Font family', 'CSS font stack for the terminal.',
    textInput(s.fontFamily, (v) => app.applyFont({ fontFamily: v }))));

  // --- Clipboard ---
  body.appendChild(sectionTitle('Clipboard'));
  body.appendChild(row('Copy on select', 'Automatically copy text to the clipboard as soon as you select it.',
    toggle(s.copyOnSelect, (v) => { app.settings.copyOnSelect = v; persist({ copyOnSelect: v }); })));
  const cbHint = document.createElement('div');
  cbHint.className = 'setting-desc';
  cbHint.style.padding = '8px 0 2px';
  cbHint.innerHTML = 'Copy: <b>Ctrl+Shift+C</b> · Paste: <b>Ctrl+V</b> / <b>Ctrl+Shift+V</b> · Right-click copies the selection or pastes · Middle-click pastes.';
  body.appendChild(cbHint);

  // --- Default shell ---
  body.appendChild(sectionTitle('Shell'));
  const shellOpts = [{ value: '', label: 'Auto (recommended)' }, ...app.shells.map((sh) => ({ value: sh.id, label: sh.label }))];
  body.appendChild(row('Default shell for new tabs', 'Which shell opens when you create a tab.',
    select(shellOpts, s.defaultShellId || '', (v) => {
      app.defaultShellId = v || app.defaultShellId;
      persist({ defaultShellId: v || null });
    })));

  const info = await window.hiber.appInfo();
  document.querySelector('#settings-foot').textContent =
    `Hiberterm v${info.version} · ${info.codeCli ? 'VS Code detected' : 'VS Code CLI not found'} · ${app.shells.length} shells available`;

  document.querySelector('#settings').classList.remove('hidden');
}

function textInput(value, onChange) {
  const i = document.createElement('input');
  i.type = 'text';
  i.className = 'text-input';
  i.value = value || '';
  i.addEventListener('change', () => onChange(i.value));
  return i;
}

function sectionTitle(t) {
  const el = document.createElement('div');
  el.className = 'section-title';
  el.textContent = t;
  return el;
}
