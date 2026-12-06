'use strict';

const express = require('express');
const router = express.Router();

const store = require('../lib/store');
const { requireAuth } = require('../lib/auth');
const { asyncHandler } = require('../lib/util');

// GET /api/users
router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const users = await store.listUsers();
    res.json({ users, count: users.length });
  })
);

// PATCH /api/users/me
router.patch(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const patch = {};
    if (req.body && typeof req.body.name === 'string' && req.body.name.trim()) patch.name = req.body.name.trim();
    if (req.body && typeof req.body.bio === 'string') patch.bio = req.body.bio;
    if (req.body && typeof req.body.avatar === 'string') patch.avatar = req.body.avatar;
    const user = await store.updateUser(req.user.id, patch);
    res.json({ user: store.userOutput(user) });
  })
);

module.exports = router;
