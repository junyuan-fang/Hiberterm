import esbuild from 'esbuild';

const watch = process.argv.includes('--watch');

// Two bundles:
//  1) renderer — browser IIFE, xterm + UI.
//  2) preload  — CJS for Node/Electron, so it can be sandboxed yet still pull in
//     shared constants (sandboxed preloads can't require relative files).
const configs = [
  {
    entryPoints: ['src/renderer/renderer.js'],
    bundle: true,
    outfile: 'src/renderer/bundle.js',
    format: 'iife',
    platform: 'browser',
    target: 'chrome128',
    sourcemap: true,
    loader: { '.css': 'text' },
    logLevel: 'info',
  },
  {
    entryPoints: ['src/preload/preload.js'],
    bundle: true,
    outfile: 'src/preload/preload.bundle.js',
    format: 'cjs',
    platform: 'node',
    target: 'node20',
    external: ['electron'],
    sourcemap: true,
    logLevel: 'info',
  },
];

if (watch) {
  for (const cfg of configs) {
    const ctx = await esbuild.context(cfg);
    await ctx.watch();
  }
  console.log('[esbuild] watching renderer + preload...');
} else {
  await Promise.all(configs.map((cfg) => esbuild.build(cfg)));
}
