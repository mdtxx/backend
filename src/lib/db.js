'use strict';

const mongoose = require('mongoose');

// Cache the connection promise across warm serverless invocations.
let connectionPromise = null;

/**
 * Connect to MongoDB using MONGODB_URI.
 * - Returns null when no URI is configured (in-memory fallback will be used).
 * - Never throws: a failed connection is logged and yields null so the app
 *   degrades gracefully instead of crashing.
 */
async function connect() {
  const uri = process.env.MONGODB_URI;
  if (!uri) return null;

  if (mongoose.connection.readyState === 1) return mongoose.connection;

  if (!connectionPromise) {
    connectionPromise = mongoose
      .connect(uri, {
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 5000,
      })
      .then(() => mongoose.connection)
      .catch((err) => {
        // Keep the cached (resolved-null) promise so we don't retry-storm.
        console.error('[db] MongoDB connection failed, using in-memory fallback:', err && err.message);
        return null;
      });
  }

  return connectionPromise;
}

function isConnected() {
  return mongoose.connection.readyState === 1;
}

module.exports = { connect, isConnected, mongoose };
