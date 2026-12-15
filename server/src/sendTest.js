// Checks real email and WhatsApp settings from server/.env:
//   npm run send-test -- --email you@example.com --whatsapp +919999999999
// Signing in is not involved here, so the app's login secret is not required.
require('dotenv').config({
  path: require('node:path').join(__dirname, '..', '.env'),
  quiet: true,
});
process.env.JWT_SECRET ||= 'unused-by-this-script-'.repeat(2);
const config = require('./config');
const mailer = require('./services/mailer');
const whatsapp = require('./services/whatsapp');

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : null;
};

async function attempt(label, ready, missing, deliver) {
  if (!ready) {
    console.log(`${label}: NOT SENT. Fill in ${missing} in server/.env`);
    process.exitCode = 1;
    return;
  }
  try {
    await deliver();
    console.log(`${label}: accepted by the server. Check that it arrived.`);
  } catch (err) {
    console.log(`${label}: FAILED. ${err.message}`);
    process.exitCode = 1;
  }
}

async function main() {
  const email = arg('email');
  const phone = arg('whatsapp');
  if (!email && !phone) {
    console.log('Add --email you@example.com and/or --whatsapp +919999999999');
    return;
  }
  if (email) {
    await attempt('Email', config.SMTP_HOST, 'SMTP_*', () =>
      mailer.send({
        to: email,
        subject: 'Project Tracker test',
        text: 'Email is working.',
      }),
    );
  }
  if (phone) {
    await attempt(
      'WhatsApp',
      whatsapp.isConfigured(),
      'WHATSAPP_API_URL, WHATSAPP_API_TOKEN and WHATSAPP_SESSION_ID',
      () =>
        whatsapp.send({ to: phone, message: 'Project Tracker test: WhatsApp works.' }),
    );
  }
}

main();
