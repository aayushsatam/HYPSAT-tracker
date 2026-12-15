// Copies YOUR Zoom settings from server/.env to your Vercel project, then
// publishes again. Run it yourself: npm run connect:zoom
// Values are never shown, and are passed on standard input, not the command line.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const dotenv = require('dotenv');

const ROOT = path.join(__dirname, '..');
const NAMES = ['ZOOM_ACCOUNT_ID', 'ZOOM_CLIENT_ID', 'ZOOM_CLIENT_SECRET', 'ZOOM_USER'];

function vercel(args, input) {
  // `args` only ever holds fixed text from this file.
  const result = spawnSync(`npx -y vercel@latest ${args}`, {
    cwd: ROOT,
    shell: true,
    input,
    encoding: 'utf8',
    env: { ...process.env, NODE_OPTIONS: '--dns-result-order=ipv4first' },
    stdio: [input === undefined ? 'inherit' : 'pipe', 'inherit', 'inherit'],
  });
  return result.status === 0;
}

function stop(message) {
  console.error(`\nStopped: ${message}`);
  process.exit(1);
}

const file = path.join(ROOT, 'server', '.env');
if (!fs.existsSync(file)) stop('server/.env was not found.');
const settings = dotenv.parse(fs.readFileSync(file));
settings.ZOOM_USER ||= 'me';
const missing = NAMES.filter((name) => !settings[name]?.trim());
if (missing.length) stop(`Fill in these in server/.env first: ${missing.join(', ')}`);

console.log(
  'This will copy your Zoom settings to the ONLINE demo and publish it again.\n\n' +
    'After this, anyone who can sign in to the demo as the boss can create real\n' +
    'meetings in your Zoom account. Change your demo password first if you have\n' +
    'shared it anywhere.\n',
);

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
rl.question('Type yes to continue: ', (answer) => {
  rl.close();
  if (answer.trim().toLowerCase() !== 'yes') stop('Nothing was changed.');
  for (const name of NAMES) {
    console.log(`\nSaving ${name}...`);
    const ok = vercel(
      `env add ${name} --environment production --force --sensitive`,
      settings[name].trim(),
    );
    if (!ok) stop(`Could not save ${name}. Check your connection and run this again.`);
  }
  console.log('\nPublishing (a few minutes)...');
  if (!vercel('deploy --prod --yes')) {
    stop('Publishing failed. The settings are saved; run this again to retry.');
  }
  console.log(
    '\nDone. Open https://your-site.vercel.app/boss then Meetings >\n' +
      'Schedule meeting. "Create the Zoom meeting for me" should be ticked.',
  );
});
