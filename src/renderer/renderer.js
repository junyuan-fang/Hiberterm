// Renderer entry point. Injects xterm's stylesheet, then boots the App.

import xtermCss from '@xterm/xterm/css/xterm.css';
import { App } from './app.js';

// Inject xterm's CSS (bundled as text by esbuild) so we don't depend on a
// node_modules path that may not exist in the packaged app.
const style = document.createElement('style');
style.textContent = xtermCss;
document.head.appendChild(style);

const app = new App();
window.__hiberApp = app; // handy for debugging in devtools
app.init().catch((err) => {
  document.body.innerHTML = `<pre style="color:#f7768e;padding:24px;font-family:monospace">Hiberterm failed to start:\n\n${err.stack || err}</pre>`;
});
