'use strict';
const multer = require('multer');
const config = require('../config');

function httpError(status, message, details) {
  const e = new Error(message);
  e.status = status;
  if (details) e.details = details;
  return e;
}

function notFound(req, res) {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (err instanceof multer.MulterError) {
    const map = {
      LIMIT_FILE_SIZE: `A file is larger than the ${config.maxUploadMb} MB upload limit.`,
      LIMIT_FILE_COUNT: `Too many files in one upload (max ${config.maxFilesPerUpload}). Upload a ZIP instead.`,
      LIMIT_UNEXPECTED_FILE: 'Unexpected upload field. Send files in the "files" field.',
    };
    return res.status(400).json({ error: map[err.code] || err.message });
  }
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body is not valid JSON.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request body is too large.' });
  const status = err.status || 500;
  if (status >= 500) console.error('[error]', err);
  res.status(status).json({ error: status >= 500 && config.isProd ? 'Internal server error.' : err.message, ...(err.details ? { details: err.details } : {}) });
}

module.exports = { httpError, notFound, errorHandler };
