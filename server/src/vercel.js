// Entry point for the Vercel "server" service: the Express app, exported.
// It is not started with listen() and the background timers in index.js are not
// used here; Vercel runs the daily jobs by calling /api/cron (see vercel.json).
const express = require('express');
const config = require('./config');
const { connectDb } = require('./db');
const { createApp } = require('./app');

let connecting;

// An instance may be reused, so the database is connected once and shared.
function ensureDb(req, res, next) {
  connecting ??= connectDb(config.DATABASE_URL).catch((err) => {
    connecting = null; // try again on the next request
    throw err;
  });
  connecting.then(
    () => next(),
    (err) => {
      console.error('Database connection failed:', err.message);
      res.status(503).json({ error: 'The database is not reachable' });
    },
  );
}

const app = express();
app.set('trust proxy', 1); // Vercel is the one proxy in front
app.use(ensureDb);
app.use(createApp());

module.exports = app;
