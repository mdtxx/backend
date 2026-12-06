'use strict';

// Vercel serverless function entry point.
// The Express app is cached at module scope so warm invocations reuse it.
const app = require('../src/app');

module.exports = app;
