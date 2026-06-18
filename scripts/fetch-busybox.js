// Optional: download a single-file BusyBox for Windows into assets/bin so that
// Linux commands (ls, cat, grep, sed, awk, vi, ...) are guaranteed available
// even on machines without Git Bash or WSL. Run with: npm run fetch:busybox
//
// BusyBox-w64 is a tiny (~700 KB) statically-linked binary. We try a couple of
// well-known mirrors and verify the download is a PE executable.

const fs = require('fs');
const path = require('path');
const https = require('https');

const OUT_DIR = path.join(__dirname, '..', 'assets', 'bin');
const OUT = path.join(OUT_DIR, 'busybox.exe');

// FRP's busybox-w64 builds are the de-facto standard single-file Windows port.
const SOURCES = [
  'https://frippery.org/files/busybox/busybox64u.exe',
  'https://frippery.org/files/busybox/busybox64.exe',
];

function download(url, dest) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { timeout: 20000 }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return resolve(download(res.headers.location, dest));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode} for ${url}`));
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  for (const url of SOURCES) {
    try {
      process.stdout.write(`Fetching ${url} ... `);
      const buf = await download(url);
      // Verify it's a Windows PE ("MZ" header) and a sane size.
      if (buf.length < 100000 || buf[0] !== 0x4d || buf[1] !== 0x5a) {
        console.log('not a valid exe, trying next.');
        continue;
      }
      fs.writeFileSync(OUT, buf);
      console.log(`ok (${(buf.length / 1024).toFixed(0)} KB) -> ${OUT}`);
      console.log('BusyBox profile will now appear in the shell picker.');
      return;
    } catch (err) {
      console.log(`failed: ${err.message}`);
    }
  }
  console.error('\nCould not fetch BusyBox from any mirror.');
  console.error('Hiberterm still works — it will use Git Bash / WSL for Linux commands.');
  process.exit(1);
})();
