// Zoom through a "Server-to-Server OAuth" app on your own Zoom account.
// https://developers.zoom.us/docs/internal-apps/s2s-oauth/
const config = require('../config');
const { HttpError } = require('./http');

const API = 'https://api.zoom.us/v2';
let cached = { token: null, expiresAt: 0 };

const isConfigured = () =>
  Boolean(config.ZOOM_ACCOUNT_ID && config.ZOOM_CLIENT_ID && config.ZOOM_CLIENT_SECRET);

function fail(step, status) {
  console.error(`Zoom ${step} failed with status ${status}`);
  return new HttpError(
    502,
    `Zoom refused the request (${step}, status ${status}). Check the Zoom settings.`,
  );
}

async function accessToken() {
  if (cached.token && Date.now() < cached.expiresAt) return cached.token;
  const basic = Buffer.from(
    `${config.ZOOM_CLIENT_ID}:${config.ZOOM_CLIENT_SECRET}`,
  ).toString('base64');
  const response = await fetch('https://zoom.us/oauth/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'account_credentials',
      account_id: config.ZOOM_ACCOUNT_ID,
    }).toString(),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw fail('sign-in', response.status);
  const data = await response.json();
  // Renew a minute early.
  cached = {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in - 60) * 1000,
  };
  return cached.token;
}

async function call(step, method, path, body) {
  let response;
  try {
    response = await fetch(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${await accessToken()}`,
        ...(body && { 'Content-Type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(502, 'Could not reach Zoom. Try again.');
  }
  if (!response.ok) throw fail(step, response.status);
  return response.status === 204 ? null : response.json();
}

/**
 * Repeating meetings use Zoom's "recurring, no fixed time" type: one link for every
 * week, while this app keeps the schedule and sends the reminders.
 */
function settings({ title, startsAt, timezone, repeat }) {
  if (repeat !== 'none') return { topic: title, type: 3 };
  return {
    topic: title,
    type: 2,
    start_time: new Date(startsAt).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    timezone,
    duration: 60,
  };
}

async function createMeeting(details) {
  const host = encodeURIComponent(config.ZOOM_USER);
  const data = await call('create', 'POST', `/users/${host}/meetings`, settings(details));
  // The host's start link is a credential, so it is deliberately not kept.
  return { id: String(data.id), joinUrl: data.join_url };
}

const updateMeeting = (id, details) =>
  call('update', 'PATCH', `/meetings/${encodeURIComponent(id)}`, settings(details));

const deleteMeeting = (id) =>
  call('delete', 'DELETE', `/meetings/${encodeURIComponent(id)}`);

const forgetToken = () => {
  cached = { token: null, expiresAt: 0 };
};

module.exports = {
  isConfigured,
  createMeeting,
  updateMeeting,
  deleteMeeting,
  forgetToken,
};
