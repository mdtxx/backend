'use strict';

const express = require('express');
const router = express.Router();

const gemini = require('../lib/gemini');
const { requireAuth } = require('../lib/auth');
const { asyncHandler, httpError } = require('../lib/util');

// POST /api/ai/chat
router.post(
  '/chat',
  requireAuth,
  asyncHandler(async (req, res) => {
    const message = String((req.body && req.body.message) || '').trim();
    if (!message) throw httpError(400, 'Message is required');

    const history = req.body && Array.isArray(req.body.history) ? req.body.history : [];
    const context = req.body && req.body.context && typeof req.body.context === 'object' ? req.body.context : {};

    try {
      const result = await gemini.chat(message, history, context);
      res.json(result);
    } catch (err) {
      console.error('[ai] Gemini chat failed:', err && err.message);
      throw httpError(502, 'AI assistant is unavailable right now');
    }
  })
);

module.exports = router;
