'use strict';

/** Wrap an async route handler so rejected promises reach the error handler. */
function asyncHandler(fn) {
  return function (req, res, next) {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  err.publicMessage = message;
  return err;
}

function normalizeEmail(email) {
  return String(email == null ? '' : email).trim().toLowerCase();
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || ''));
}

function toStringId(value) {
  if (value == null) return value;
  return String(value);
}

module.exports = { asyncHandler, httpError, normalizeEmail, isValidEmail, toStringId };
