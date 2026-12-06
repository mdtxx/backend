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

module.exports = router;
