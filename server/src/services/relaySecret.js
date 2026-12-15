// Remembers the relay's database login on this computer. Windows encrypts it
// (DPAPI), so only this Windows account can read it. It lives outside the
// project folder, so it is never committed or uploaded.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const FILE = path.join(os.homedir(), '.travoinspire-tracker', 'relay-login');

const ENCRYPT = `$t = [Console]::In.ReadToEnd().Trim()
ConvertFrom-SecureString (ConvertTo-SecureString $t -AsPlainText -Force)`;
const DECRYPT = `$s = ConvertTo-SecureString ([Console]::In.ReadToEnd().Trim())
(New-Object System.Net.NetworkCredential('', $s)).Password`;

// The value goes through standard input, never the command line.
function powershell(script, input) {
  const run = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', script],
    { input, encoding: 'utf8' },
  );
  if (run.status !== 0) throw new Error('Windows could not protect the saved login.');
  return run.stdout.trim();
}

const canSave = () => process.platform === 'win32';

function save(login, file = FILE) {
  if (!canSave()) return false;
  // Base64 keeps every character intact on the way through PowerShell.
  const text = Buffer.from(JSON.stringify(login), 'utf8').toString('base64');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, powershell(ENCRYPT, text));
  return true;
}

function load(file = FILE) {
  if (!canSave() || !fs.existsSync(file)) return null;
  try {
    const text = powershell(DECRYPT, fs.readFileSync(file, 'utf8'));
    return JSON.parse(Buffer.from(text, 'base64').toString('utf8'));
  } catch {
    return null; // damaged or from another account: ask again
  }
}

const forget = (file = FILE) => fs.rmSync(file, { force: true });

module.exports = { save, load, forget };
