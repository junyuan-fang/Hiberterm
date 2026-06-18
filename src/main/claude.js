// Detects whether a working directory has resumable Claude Code sessions.
// Claude Code stores per-project transcripts under ~/.claude/projects/<slug>/*.jsonl
// where <slug> is the absolute cwd with path separators/colons replaced by '-'.
// (Observed: "E:\\code\\Hiberterm" -> "E--code-Hiberterm".)

const fs = require('fs');
const path = require('path');
const os = require('os');

function projectsRoot() {
  return path.join(os.homedir(), '.claude', 'projects');
}

// Mirror Claude Code's directory slug encoding.
function encodeCwd(cwd) {
  return path.resolve(cwd).replace(/[\\/:.]/g, '-');
}

function hasJsonl(dir) {
  try {
    return fs.readdirSync(dir).some((f) => f.endsWith('.jsonl'));
  } catch {
    return false;
  }
}

// Returns { resumable: boolean, sessionDir: string|null, count: number }.
function probeClaude(cwd) {
  if (!cwd) return { resumable: false, sessionDir: null, count: 0 };
  const root = projectsRoot();
  const slug = encodeCwd(cwd);
  const direct = path.join(root, slug);

  let sessionDir = null;
  if (fs.existsSync(direct) && hasJsonl(direct)) {
    sessionDir = direct;
  } else {
    // Fall back to a fuzzy scan in case the encoding differs slightly.
    try {
      const target = slug.toLowerCase();
      for (const entry of fs.readdirSync(root)) {
        if (entry.toLowerCase() === target) {
          const full = path.join(root, entry);
          if (hasJsonl(full)) {
            sessionDir = full;
            break;
          }
        }
      }
    } catch { /* projects dir missing */ }
  }

  if (!sessionDir) return { resumable: false, sessionDir: null, count: 0 };

  let count = 0;
  try {
    count = fs.readdirSync(sessionDir).filter((f) => f.endsWith('.jsonl')).length;
  } catch { /* ignore */ }

  return { resumable: true, sessionDir, count };
}

// Given a command line a user ran, is it a Claude invocation we should auto-resume?
function isClaudeCommand(cmdline) {
  if (!cmdline) return false;
  return /^\s*claude(\.exe)?(\s|$)/i.test(cmdline);
}

module.exports = { probeClaude, isClaudeCommand, encodeCwd };
