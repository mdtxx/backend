'use strict';

const cloudinary = require('cloudinary').v2;

function configure() {
  const url = process.env.CLOUDINARY_URL;
  const cloudName = process.env.CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;

  if (url) {
    cloudinary.config(url);
  } else if (cloudName && apiKey && apiSecret) {
    cloudinary.config({
      cloud_name: cloudName,
      api_key: apiKey,
      api_secret: apiSecret,
      secure: true,
    });
  }
}

configure();

function isConfigured() {
  const config = cloudinary.config();
  return Boolean(config && config.cloud_name && config.api_key && config.api_secret);
}

/**
 * Upload a Buffer to Cloudinary. Uses resource_type 'auto' by default so
 * non-image files (PDFs, docs, archives, etc.) are handled correctly.
 * Resolves with the Cloudinary upload result, rejects on error.
 */
function uploadBuffer(buffer, options = {}) {
  return new Promise((resolve, reject) => {
    const uploadOptions = Object.assign({ resource_type: 'auto' }, options || {});

    let stream;
    try {
      stream = cloudinary.uploader.upload_stream(uploadOptions, (err, result) => {
        if (err) return reject(err);
        resolve(result);
      });
    } catch (err) {
      return reject(err);
    }

    stream.on('error', reject);
    stream.end(buffer);
  });
}

module.exports = { cloudinary, isConfigured, uploadBuffer };
