const express = require('express');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const config = require('./config');
const healthRouter = require('./routes/health');
const authRouter = require('./routes/auth');
const usersRouter = require('./routes/users');
const projectsRouter = require('./routes/projects');
const signingRouter = require('./routes/signing');
const meetingsRouter = require('./routes/meetings');
const recordsRouter = require('./routes/records');
const feedRouter = require('./routes/feed');
const workplaceRouter = require('./routes/workplace');
const assignmentsRouter = require('./routes/assignments');
const workMeetingsRouter = require('./routes/workMeetings');
const employeesRouter = require('./routes/employees');
const cronRouter = require('./routes/cron');
const { requireAuth } = require('./middleware/auth');
const { sanitizeInput, checkOrigin, limiter } = require('./middleware/security');
const { errorHandler } = require('./services/http');

// Rate limits are off in tests unless a test asks for them.
function createApp({ rateLimits = config.NODE_ENV !== 'test' } = {}) {
  const app = express();
  app.use(helmet());
  if (rateLimits) {
    // Generous: behind the web app's proxy, all users share one address.
    app.use('/api', limiter(5000));
    app.use(
      [
        '/api/auth/login',
        '/api/auth/register',
        '/api/auth/accept-invite',
        '/api/auth/password',
      ],
      limiter(20),
    );
  }
  app.use(checkOrigin);
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(sanitizeInput);
  app.use('/api/health', healthRouter);
  app.use('/api/cron', cronRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/projects', projectsRouter);
  app.use('/api/assignments', assignmentsRouter);
  app.use('/api/meetings', workMeetingsRouter);
  app.use('/api/employees', employeesRouter);
  app.use(
    '/api/projects/:projectId',
    requireAuth,
    signingRouter,
    meetingsRouter,
    recordsRouter,
    feedRouter,
    workplaceRouter,
  );
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
