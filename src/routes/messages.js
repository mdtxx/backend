'use strict';

const express = require('express');
const router = express.Router();

const store = require('../lib/store');
const { requireAuth } = require('../lib/auth');
const { upload, handleUpload } = require('../lib/upload');
const { asyncHandler, httpError } = require('../lib/util');

// GET /api/messages?with=userId
router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const withId = String((req.query && req.query.with) || '');
    if (!withId) throw httpError(400, 'Query parameter "with" (userId) is required');

    const other = await store.getUserById(withId);
    if (!other) throw httpError(404, 'User not found');

    const messages = await store.listMessages(req.user.id, withId);
    res.json({ messages });
  })
);

// POST /api/messages (multipart: to, text, file)
router.post(
  '/',
  requireAuth,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const to = String((req.body && req.body.to) || '').trim();
    const text = String((req.body && req.body.text) || '').trim();

    if (!to) throw httpError(400, 'Recipient "to" is required');
    if (to === req.user.id) throw httpError(400, 'Cannot message yourself');

    const recipient = await store.getUserById(to);
    if (!recipient) throw httpError(404, 'Recipient not found');

    const attachment = await handleUpload(req.file, 'ccscr/messages');
    const attachments = attachment ? [attachment] : [];
    if (!text && attachments.length === 0) {
      throw httpError(400, 'A message needs text or a file');
    }

    const record = await store.createMessage({
      from: req.user.id,
      to,
      text,
      attachments,
    });

    res.status(201).json({ message: await store.outputMessage(record) });
  })
);

module.exports = router;
