import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const TIMEOUT_MS = 30_000;

/** Read straight from the files, so a mistake in them is reported by the app, not here. */
function turnedOff(root, asked) {
  if (process.env.SHORESYWATCH_NO_UPDATE) return true;
  // "autoUpdate" is about starting up; it does not stop someone asking for an update.
  if (asked) return false;
  try {
    return JSON.parse(fs.readFileSync(new URL('config.json', root), 'utf8').replace(/^\uFEFF/, '')).autoUpdate === false;
  } catch {
    return false;
  }
}

/** The package version, with the commit when this copy was set up with git. */
export async function version(root) {
  const { version: number } = JSON.parse(fs.readFileSync(new URL('package.json', root), 'utf8'));
  if (!fs.existsSync(new URL('.git', root))) return { number, commit: null };
  try {
    const { stdout } = await run('git', ['-C', fileURLToPath(root), 'rev-parse', '--short', 'HEAD'], { timeout: TIMEOUT_MS });
    return { number, commit: stdout.trim() };
  } catch {
    return { number, commit: null };
  }
}

/**
 * Runs "git pull" in the app's folder. Never throws and never waits for a
 * password: whatever goes wrong, the app starts with the files it has.
 */
export async function update(root, { log = console.log, asked = false } = {}) {
  if (turnedOff(root, asked)) return 'off';
  const folder = fileURLToPath(root);
  // A downloaded and unpacked copy has no .git, and must not pull some parent folder's repository.
  if (!fs.existsSync(new URL('.git', root))) {
    log('Auto-update skipped: this copy was not set up with git.');
    return 'not-git';
  }
  const git = (...args) => run('git', ['-C', folder, ...args], {
    timeout: TIMEOUT_MS,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND ?? 'ssh -o BatchMode=yes' },
  });
  try {
    const before = (await git('rev-parse', 'HEAD')).stdout.trim();
    await git('pull', '--ff-only', '--quiet');
    const after = (await git('rev-parse', 'HEAD')).stdout.trim();
    log(before === after ? 'Auto-update: already up to date.' : `Auto-update: updated to ${after.slice(0, 7)}.`);
    return before === after ? 'current' : 'updated';
  } catch (err) {
    const reason = err.code === 'ENOENT' ? 'git is not installed'
      : err.killed ? 'git took too long'
      : (err.stderr || err.message).trim().split('\n')[0];
    log(`Auto-update failed, starting the current version: ${reason}`);
    return 'failed';
  }
}
