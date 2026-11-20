'use strict';
const path = require('path');
const multer = require('multer');
const config = require('../config');
const { SUPPORTED_EXTENSIONS } = require('../services/analysis/fileLoader');

const ALLOWED = new Set([...SUPPORTED_EXTENSIONS, '.yml', '.yaml']);

// Files with unsupported extensions are skipped silently (this makes "upload a whole folder" work);
// the analyser reports a clear error if nothing analysable remains.
const upload = multer({
  storage: multer.memoryStorage(),
  preservePath: true,
  limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: config.maxFilesPerUpload },
  fileFilter(req, file, cb) {
    const name = path.basename(file.originalname);
    cb(null, ALLOWED.has(path.extname(name).toLowerCase()) || name === 'Jenkinsfile');
  },
});

module.exports = { uploadFiles: upload.array('files', config.maxFilesPerUpload) };
