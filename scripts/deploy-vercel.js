// One command to put the sample demo online: npm run deploy:vercel
// Run it yourself in your own terminal. It asks you for the database address and
// a demo password; they are not shown, saved to a file or put on a command line.
const { spawnSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');

const ROOT = path.join(__dirname, '..');
const CLI = 'npx -y vercel@latest';

function vercel(args, { input, quiet } = {}) {
  // `args` only ever holds fixed text from this file, never anything typed in.
  const result = spawnSync(`${CLI} ${args}`, {
    cwd: ROOT,
    shell: true,
    input,
    encoding: 'utf8',
    stdio: [
      input === undefined ? 'inherit' : 'pipe',
      quiet ? 'pipe' : 'inherit',
      'inherit',
    ],
  });
  return result.status === 0;
}

function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    if (hidden) {
      // Show the question once, then nothing that is typed or pasted.
      let shown = false;
      rl._writeToOutput = (text) => {
        if (!shown) rl.output.write(text);
        shown = true;
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer.trim());
    });
  });
}

function stop(message) {
  console.error(`\nStopped: ${message}`);
  process.exit(1);
}

const step = (text) => console.log(`\n=== ${text}`);

/** The Supabase connection string (Session pooler) is pasted, hidden. */
function readDatabaseAddress() {
  return ask('Paste the Supabase connection string (hidden), then press Enter: ', {
    hidden: true,
  });
}

async function main() {
  step('1. Vercel sign-in (approve in your browser if asked)');
  if (!vercel('whoami', { quiet: true }) && !vercel('login')) {
    stop('Vercel sign-in did not finish.');
  }

  // A folder that is already linked has had its project set up.
  if (fs.existsSync(path.join(ROOT, '.vercel', 'project.json'))) {
    console.log('Project already linked and set up: skipping steps 2 and 3.');
  } else {
    step('2. Connect this folder to a Vercel project');
    console.log('If asked about the directory with your code, answer: client');
    if (!vercel('link')) stop('The project was not linked.');

    step('3. One setting in the Vercel website');
    console.log(
      'Open your project at https://vercel.com, then Settings > Build and Deployment:\n' +
        '  Root Directory = client\n' +
        '  Keep "Include source files outside of the Root Directory" ON\n' +
        '  Framework Preset = Next.js\n' +
        'Press Save.',
    );
    await ask('Press Enter here when saved... ');
  }

  step('4. Your online database (Supabase, see DEPLOY.md part 1)');
  const uri = await readDatabaseAddress();
  if (!/^postgres(ql)?:\/\/.+@.+\/[^/?]+/.test(uri)) {
    stop('It must look like postgresql://postgres.PROJECT:PASSWORD@host:5432/postgres');
  }
  if (uri.includes('[') || uri.includes(']')) {
    stop('Replace [YOUR-PASSWORD] with the real password and remove the [ ] signs.');
  }
  const password = await ask(
    'Choose a demo password, 12+ characters (hidden), then press Enter: ',
    { hidden: true },
  );
  if (password.length < 12) stop('The demo password needs 12 or more characters.');

  step('5. Adding sample data to the online database');
  const seed = spawnSync(process.execPath, ['src/seedOnline.js'], {
    cwd: path.join(ROOT, 'server'),
    env: { ...process.env, DATABASE_URL: uri, DEMO_PASSWORD: password },
    stdio: 'inherit',
  });
  if (seed.status !== 0) {
    const answer = await ask(
      'Sample data was not added (see above). Continue anyway? Only yes if it says the database already has accounts (yes/no): ',
    );
    if (answer.toLowerCase() !== 'yes') stop('Fix the database problem and run again.');
  }

  step('6. Saving the settings in Vercel');
  const settings = {
    DATABASE_URL: uri,
    JWT_SECRET: randomBytes(32).toString('hex'),
    CRON_SECRET: randomBytes(32).toString('hex'),
    LLM_OFFLINE: '1',
  };
  for (const [name, value] of Object.entries(settings)) {
    const ok = vercel(`env add ${name} --environment production --force --sensitive`, {
      input: value,
    });
    if (!ok) stop(`Could not save ${name} in Vercel.`);
  }

  step('7. Publishing (this takes a few minutes)');
  if (!vercel('deploy --prod')) stop('The deployment failed. See the messages above.');

  console.log(
    '\nDone. Open the "Production" address shown above.\n' +
      '  <address>/boss      sign in as boss@demo.test\n' +
      '  <address>/employee  sign in as member@demo.test\n' +
      'Both use the demo password you chose.',
  );
}

main().catch((err) => stop(err.message));
