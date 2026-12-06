'use strict';

const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const store = require('./store');
const { httpError } = require('./util');

let ephemeralSecret = null;

function getSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  // No hardcoded credential: generate a random per-process secret for local
  // development so the in-memory fallback remains usable without config.
  if (!ephemeralSecret) {
    ephemeralSecret = crypto.randomBytes(32).toString('hex');
    console.warn('[auth] JWT_SECRET is not set; using an ephemeral per-process secret (tokens reset on restart).');
  }
  return ephemeralSecret;
}

function signToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email, role: user.role },
    getSecret(),
    { expiresIn: '7d' }
  );
}

function verifyToken(token) {
  return jwt.verify(token, getSecret());
}

function isAdmin(email) {
  const list = String(process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(String(email || '').trim().toLowerCase());
}

/** Attach the authenticated user record to req.user. */
function requireAuth(req, res, next) {
  const header = String(req.headers.authorization || '');
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return next(httpError(401, 'Authentication required'));

  let payload;
  try {
    payload = verifyToken(match[1].trim());
  } catch (err) {
    return next(httpError(401, 'Invalid or expired token'));
  }

  store.getUserById(payload.id)
    .then((user) => {
      if (!user) return next(httpError(401, 'User not found'));
      req.user = user;
      req.tokenPayload = payload;
      next();
    })
    .catch(next);
}

function requireAdmin(req, res, next) {
  if (!req.user) return next(httpError(401, 'Authentication required'));
  if (req.user.role === 'admin' || isAdmin(req.user.email)) return next();
  return next(httpError(403, 'Admin access required'));
}

module.exports = { getSecret, signToken, verifyToken, isAdmin, requireAuth, requireAdmin };
