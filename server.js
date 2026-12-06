'use strict';

// Local development entry point. For Vercel, api/index.js is used instead.
require('dotenv').config();

const app = require('./src/app');
const db = require('./src/lib/db');

const PORT = process.env.PORT || 3000;

(async () => {
  try {
    await db.connect();
  } catch (err) {
    // Never crash the process on a DB failure -- routes fall back to memory.
    console.error('[server] MongoDB connection error (continuing with in-memory fallback):', err && err.message);
  }

  app.listen(PORT, () => {
    const mode = db.isConnected() ? 'MongoDB' : 'in-memory fallback';
    console.log(`[server] ccscr-backend listening on port ${PORT} (${mode})`);
  });
})();

// Last-resort safety net: log unexpected async failures instead of exiting.
process.on('unhandledRejection', (reason) => {
  console.error('[server] Unhandled rejection:', reason && reason.message ? reason.message : reason);
});
