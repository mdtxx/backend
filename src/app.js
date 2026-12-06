'use strict';

require('dotenv').config();

const express = require('express');
const cors = require('cors');
const db = require('./lib/db');
const routes = require('./routes');

function createApp() {
  const app = express();
  app.disable('x-powered-by');

  // Allow all origins by default; restrict with a comma-separated CORS_ORIGIN.
  const configuredOrigin = String(process.env.CORS_ORIGIN || '').trim();
  const corsOptions = configuredOrigin
    ? {
        origin: configuredOrigin.split(',').map((s) => s.trim()).filter(Boolean),
        credentials: true,
      }
    : { origin: true };
  app.use(cors(corsOptions));

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  // Attempt the DB connection once per cold start (cached in db.js). Routes
  // automatically use the in-memory fallback when no connection is available.
  app.use(async (req, res, next) => {
    try {
      await db.connect();
    } catch (err) {
      console.error('[app] DB connect error (continuing):', err && err.message);
    }
    next();
  });

  app.use('/api', routes);

  app.use((req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // Centralized error handler -- always returns { error: '...' }.
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);

    let status = err && (err.status || err.statusCode);
    let message = err && (err.publicMessage || err.message);

    if (err && err.name === 'MulterError') {
      status = 400;
      message = 'File upload error: ' + err.message;
    }

    if (!status || status < 400 || status > 599) status = 500;
    if (status >= 500) console.error('[error]', err && err.stack);

    res.status(status).json({ error: message || 'Internal server error' });
  });

  return app;
}

module.exports = createApp();
