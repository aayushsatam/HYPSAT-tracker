// Zoom and OpenWA are mocked: no request leaves the machine.
const { createApp } = require('../app');
const config = require('../config');
const { t } = require('../db');
const zoom = require('../services/zoom');
const whatsapp = require('../services/whatsapp');
const clock = require('../services/clock');
const { useDb, makeUser, one, total } = require('./helpers');

useDb();
const app = createApp();
const original = { ...config };
afterEach(() => {
  jest.restoreAllMocks();
  Object.assign(config, original);
  zoom.forgetToken();
});

const reply = (status, body) => ({
  ok: status < 300,
  status,
  json: async () => body,
});

describe('OpenWA', () => {
  it('sends the documented request', async () => {
    Object.assign(config, {
      WHATSAPP_API_URL: 'http://127.0.0.1:2785/',
      WHATSAPP_API_TOKEN: 'test-key',
      WHATSAPP_SESSION_ID: 'session-1',
    });
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(reply(201, {}));
    await whatsapp.send({ to: '+919999999999', message: 'Hi' });
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('http://127.0.0.1:2785/api/sessions/session-1/messages/send-text');
    expect(options.headers['X-API-Key']).toBe('test-key');
    expect(JSON.parse(options.body)).toEqual({
      chatId: '919999999999@c.us',
      text: 'Hi',
    });
    fetchMock.mockResolvedValue(reply(401, {}));
    await expect(whatsapp.send({ to: '+919999999999', message: 'x' })).rejects.toThrow(
      '401',
    );
  });

  it('sends nothing until fully configured', async () => {
    config.WHATSAPP_API_URL = 'http://127.0.0.1:2785';
    const fetchMock = jest.spyOn(global, 'fetch');
    await whatsapp.send({ to: '+919999999999', message: 'Hi' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('Zoom', () => {
  const useZoom = () =>
    Object.assign(config, {
      ZOOM_ACCOUNT_ID: 'acc',
      ZOOM_CLIENT_ID: 'id',
      ZOOM_CLIENT_SECRET: 'secret',
    });

  function mockZoom(createStatus = 201) {
    return jest.spyOn(global, 'fetch').mockImplementation(async (url, options) => {
      if (url.includes('/oauth/token')) {
        return reply(200, { access_token: 'token', expires_in: 3600 });
      }
      if (options.method === 'POST') {
        return reply(createStatus, {
          id: 123456,
          join_url: 'https://zoom.us/j/123456',
          start_url: 'https://zoom.us/s/host-only',
        });
      }
      return reply(204);
    });
  }

  async function setup() {
    clock.set('2026-03-02T09:00:00Z');
    const boss = await makeUser(app, 'boss', { canAssignWork: true });
    const employee = await makeUser(app, 'employee');
    const body = {
      title: 'Weekly sync',
      createZoom: true,
      startsAt: '2026-03-04T10:00:00Z',
      timezone: 'UTC',
      repeat: 'weekly',
      attendeeIds: [employee.id],
    };
    return { boss, body };
  }

  it('is offered only when configured', async () => {
    const { boss, body } = await setup();
    const options = () => boss.agent.get('/api/meetings/options').expect(200);
    expect((await options()).body).toEqual({ zoomEnabled: false });
    await boss.agent.post('/api/meetings').send(body).expect(400);
    useZoom();
    expect((await options()).body).toEqual({ zoomEnabled: true });
  });

  it('creates one reusable link, keeps no host link, and deletes on cancel', async () => {
    useZoom();
    const { boss, body } = await setup();
    const fetchMock = mockZoom();
    const res = await boss.agent.post('/api/meetings').send(body).expect(201);
    expect(res.body.meeting.link).toBe('https://zoom.us/j/123456');
    const [url, options] = fetchMock.mock.calls[1];
    expect(url).toBe('https://api.zoom.us/v2/users/me/meetings');
    expect(JSON.parse(options.body)).toEqual({ topic: 'Weekly sync', type: 3 });
    const stored = JSON.stringify(await one(t.workMeetings));
    expect(stored).not.toContain('host-only');
    await boss.agent.post(`/api/meetings/${res.body.meeting._id}/cancel`).expect(200);
    expect(fetchMock.mock.calls.at(-1)[1].method).toBe('DELETE');
  });

  it('saves nothing when Zoom refuses', async () => {
    useZoom();
    const { boss, body } = await setup();
    mockZoom(401);
    jest.spyOn(console, 'error').mockImplementation(() => {});
    await boss.agent.post('/api/meetings').send(body).expect(502);
    expect(await total(t.workMeetings)).toBe(0);
  });
});
