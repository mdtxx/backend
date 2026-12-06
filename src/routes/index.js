'use strict';

const express = require('express');
const router = express.Router();

// GET /api/health
router.get('/health', (req, res) => {
  res.json({ ok: true, service: 'ccscr-backend', time: new Date().toISOString() });
});

router.use('/auth', require('./auth'));
router.use('/users', require('./users'));
router.use('/posts', require('./posts'));
router.use('/messages', require('./messages'));
router.use('/ai', require('./ai'));

module.exports = router;
