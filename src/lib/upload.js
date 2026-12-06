'use strict';

const multer = require('multer');
const cloudinary = require('./cloudinary');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 6 },
});

/**
 * Turn an uploaded file into an attachment descriptor.
 * If Cloudinary is not configured (or fails), store a URL-less stub so the
 * request still succeeds instead of crashing.
 */
async function handleUpload(file, folder) {
  if (!file) return null;

  const stub = {
    url: '',
    publicId: '',
    resourceType: file.mimetype || 'auto',
    format: '',
    name: file.originalname || '',
    bytes: file.size || 0,
  };

  if (!cloudinary.isConfigured()) return stub;

  try {
    const result = await cloudinary.uploadBuffer(file.buffer, {
      resource_type: 'auto',
      folder: folder || 'ccscr',
    });
    return {
      url: result.secure_url || result.url || '',
      publicId: result.public_id || '',
      resourceType: result.resource_type || 'auto',
      format: result.format || '',
      name: file.originalname || '',
      bytes: file.size || 0,
    };
  } catch (err) {
    console.error('[upload] Cloudinary upload failed, storing URL-less stub:', err && err.message);
    return stub;
  }
}

module.exports = { upload, handleUpload };

/** Upload several files, returning an array of attachment descriptors. */
async function handleUploads(files, folder) {
  const list = Array.isArray(files) ? files : [];
  const out = [];
  for (const file of list) {
    const att = await handleUpload(file, folder);
    if (att) out.push(att);
  }
  return out;
}

module.exports.handleUploads = handleUploads;
