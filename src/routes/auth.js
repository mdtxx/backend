'use strict';

const express = require('express');
const bcrypt = require('bcryptjs');
const router = express.Router();

const store = require('../lib/store');
const { signToken, isAdmin, requireAuth } = require('../lib/auth');
const { asyncHandler, httpError, normalizeEmail, isValidEmail } = require('../lib/util');

// POST /api/auth/register
router.post(
  '/register',
  asyncHandler(async (req, res) => {
    const name = String((req.body && req.body.name) || '').trim();
    const email = normalizeEmail(req.body && req.body.email);
    const password = String((req.body && req.body.password) || '');

    if (!name) throw httpError(400, 'Name is required');
    if (!isValidEmail(email)) throw httpError(400, 'A valid email is required');
    if (password.length < 6) throw httpError(400, 'Password must be at least 6 characters');
    if (await store.getUserByEmail(email)) throw httpError(409, 'Email already in use');

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await store.createUser({
      name,
      email,
      passwordHash,
      role: isAdmin(email) ? 'admin' : 'member',
    });

    res.status(201).json({ token: signToken(user), user: store.userOutput(user) });
  })
);

// POST /api/auth/login
router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const email = normalizeEmail(req.body && req.body.email);
    const password = String((req.body && req.body.password) || '');

    if (!isValidEmail(email)) throw httpError(400, 'A valid email is required');
    if (!password) throw httpError(400, 'Password is required');

    const user = await store.getUserByEmail(email);
    if (!user || !user.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) {
      throw httpError(401, 'Invalid email or password');
    }

    res.json({ token: signToken(user), user: store.userOutput(user) });
  })
);

// POST /api/auth/google
router.post(
  '/google',
  asyncHandler(async (req, res) => {
    const idToken = String((req.body && req.body.idToken) || '').trim();
    if (!idToken) throw httpError(400, 'idToken is required');

    let info;
    try {
      const response = await fetch(
        'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken),
        { signal: AbortSignal.timeout(10000) }
      );
      if (!response.ok) throw new Error('tokeninfo returned ' + response.status);
      info = await response.json();
    } catch (err) {
      throw httpError(401, 'Invalid Google token');
    }

    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (clientId && info.aud !== clientId) {
      throw httpError(401, 'Google token audience mismatch');
    }
    if (info.email_verified === false || String(info.email_verified) === 'false') {
      throw httpError(401, 'Google email is not verified');
    }
    if (!isValidEmail(info.email)) {
      throw httpError(401, 'Google token does not contain a valid email');
    }

    const email = normalizeEmail(info.email);
    const googleId = String(info.sub || '');

    let user = (googleId && (await store.getUserByGoogleId(googleId))) || null;
    if (!user) user = await store.getUserByEmail(email);

    if (!user) {
      user = await store.createUser({
        name: String(info.name || email.split('@')[0]).trim() || 'CCSCR User',
        email,
        avatar: String(info.picture || ''),
        googleId,
        role: isAdmin(email) ? 'admin' : 'member',
      });
    } else {
      const patch = {};
      if (googleId && !user.googleId) patch.googleId = googleId;
      if (!user.avatar && info.picture) patch.avatar = String(info.picture);
      if (isAdmin(email) && user.role !== 'admin') patch.role = 'admin';
      if (Object.keys(patch).length) user = await store.updateUser(user.id, patch);
    }

    res.json({ token: signToken(user), user: store.userOutput(user) });
  })
);

// GET /api/auth/me
router.get('/me', requireAuth, (req, res) => {
  res.json({ user: store.userOutput(req.user) });
});

module.exports = router;
