'use strict';

const express = require('express');
const router = express.Router();

const store = require('../lib/store');
const { requireAuth, isAdmin } = require('../lib/auth');
const { upload, handleUpload } = require('../lib/upload');
const { asyncHandler, httpError } = require('../lib/util');

// GET /api/posts
router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json({ posts: await store.listPosts() });
  })
);

// POST /api/posts (multipart: text, file)
router.post(
  '/',
  requireAuth,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const text = String((req.body && req.body.text) || '').trim();
    const attachment = await handleUpload(req.file, 'ccscr/posts');
    const attachments = attachment ? [attachment] : [];

    if (!text && attachments.length === 0) {
      throw httpError(400, 'A post needs text or a file');
    }

    const record = await store.createPost({
      authorId: req.user.id,
      text,
      attachments,
    });
    res.status(201).json({ post: await store.outputPost(record) });
  })
);

// POST /api/posts/:id/like
router.post(
  '/:id/like',
  requireAuth,
  asyncHandler(async (req, res) => {
    const existing = await store.getPostById(req.params.id);
    if (!existing) throw httpError(404, 'Post not found');
    const record = await store.toggleLike(req.params.id, req.user.id);
    res.json({ post: await store.outputPost(record) });
  })
);

// POST /api/posts/:id/reply
router.post(
  '/:id/reply',
  requireAuth,
  asyncHandler(async (req, res) => {
    const text = String((req.body && req.body.text) || '').trim();
    if (!text) throw httpError(400, 'Reply text is required');

    const existing = await store.getPostById(req.params.id);
    if (!existing) throw httpError(404, 'Post not found');

    const record = await store.addReply(req.params.id, req.user, text);
    res.json({ post: await store.outputPost(record) });
  })
);

// POST /api/posts/:id/forward
router.post(
  '/:id/forward',
  requireAuth,
  asyncHandler(async (req, res) => {
    const existing = await store.getPostById(req.params.id);
    if (!existing) throw httpError(404, 'Post not found');

    const text = (req.body && req.body.text != null) ? String(req.body.text).trim() : '';
    const toUserId = (req.body && req.body.toUserId) ? String(req.body.toUserId) : null;

    if (toUserId) {
      const recipient = await store.getUserById(toUserId);
      if (!recipient) throw httpError(404, 'Recipient not found');
    }

    const record = await store.forwardPost(req.params.id);

    if (toUserId) {
      await store.createMessage({
        from: req.user.id,
        to: toUserId,
        text: text || existing.text || '',
        attachments: existing.attachments,
      });
    }

    res.json({ post: await store.outputPost(record) });
  })
);

// DELETE /api/posts/:id
router.delete(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const existing = await store.getPostById(req.params.id);
    if (!existing) throw httpError(404, 'Post not found');

    const canDelete =
      existing.authorId === req.user.id ||
      req.user.role === 'admin' ||
      isAdmin(req.user.email);
    if (!canDelete) throw httpError(403, 'You cannot delete this post');

    await store.deletePost(req.params.id);
    res.json({ ok: true });
  })
);

module.exports = router;
