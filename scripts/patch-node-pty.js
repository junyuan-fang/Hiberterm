// node-pty's binding.gyp requests `SpectreMitigation: 'Spectre'`, which makes
// MSBuild fail (MSB8040) unless the Spectre-mitigated VC runtime libraries are
// installed — an optional, large, admin-only VS component most machines lack.
//
// This script flips that flag off so node-pty builds with the standard MSVC
// toolset. It runs automatically in `postinstall` before electron-rebuild, and
// is safe to run repeatedly / on non-Windows (it just no-ops).

const fs = require('fs');
const path = require('path');

const base = path.join(__dirname, '..', 'node_modules', 'node-pty');
// Both node-pty itself and its bundled winpty dependency request Spectre.
const gypFiles = [
  path.join(base, 'binding.gyp'),
  path.join(base, 'deps', 'winpty', 'src', 'winpty.gyp'),
];

let patched = 0;
for (const gyp of gypFiles) {
  try {
    if (!fs.existsSync(gyp)) continue;
    let src = fs.readFileSync(gyp, 'utf8');
    if (src.includes("'SpectreMitigation': 'Spectre'")) {
      src = src.split("'SpectreMitigation': 'Spectre'").join("'SpectreMitigation': 'false'");
      fs.writeFileSync(gyp, src, 'utf8');
      patched++;
      console.log(`[patch-node-pty] Disabled SpectreMitigation in ${path.relative(base, gyp)}`);
    }
  } catch (err) {
    console.error(`[patch-node-pty] Failed on ${gyp}:`, err.message);
  }
}
if (!patched) console.log('[patch-node-pty] Nothing to patch (already done or upstream changed).');
