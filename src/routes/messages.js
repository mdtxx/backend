'use strict';

const express = require('express');
const router = express.Router();

const store = require('../lib/store');
const { requireAuth } = require('../lib/auth');
const { upload, handleUpload, handleUploads } = require('../lib/upload');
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

// POST /api/messages (multipart: to, text, file[])
router.post(
  '/',
  requireAuth,
  upload.array('file', 6),
  asyncHandler(async (req, res) => {
    const to = String((req.body && req.body.to) || '').trim();
    const text = String((req.body && req.body.text) || '').trim();

    if (!to) throw httpError(400, 'Recipient "to" is required');
    if (to === req.user.id) throw httpError(400, 'Cannot message yourself');

    const recipient = await store.getUserById(to);
    if (!recipient) throw httpError(404, 'Recipient not found');

    const attachments = await handleUploads(req.files, 'ccscr/messages');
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

// POST /api/messages/:id/like — toggle like on a message
router.post(
  '/:id/like',
  requireAuth,
  asyncHandler(async (req, res) => {
    const record = await store.toggleMessageLike(req.params.id, req.user.id);
    if (!record) throw httpError(404, 'Message not found');
    res.json({ message: await store.outputMessage(record) });
  })
);

// POST /api/messages/:id/reply — reply on a message
router.post(
  '/:id/reply',
  requireAuth,
  asyncHandler(async (req, res) => {
    const text = String((req.body && req.body.text) || '').trim();
    if (!text) throw httpError(400, 'Reply text is required');
    const record = await store.addMessageReply(req.params.id, req.user, text);
    if (!record) throw httpError(404, 'Message not found');
    res.json({ message: await store.outputMessage(record) });
  })
);

// POST /api/messages/:id/forward — forward a message to another user
router.post(
  '/:id/forward',
  requireAuth,
  asyncHandler(async (req, res) => {
    const source = await store.getMessageById(req.params.id);
    if (!source) throw httpError(404, 'Message not found');

    const counted = await store.incrementMessageForward(req.params.id);
    const to = req.body && req.body.to ? String(req.body.to) : null;
    if (to) {
      const recipient = await store.getUserById(to);
      if (!recipient) throw httpError(404, 'Recipient not found');
      await store.createMessage({
        from: req.user.id,
        to,
        text: source.text || '',
        attachments: source.attachments || [],
      });
    }
    res.json({ message: await store.outputMessage(counted || source) });
  })
);

module.exports = router;
