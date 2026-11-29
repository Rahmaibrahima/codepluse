'use strict';
require('dotenv').config();
const path = require('path');
const crypto = require('crypto');

const root = path.resolve(__dirname, '..');
const isProd = process.env.NODE_ENV === 'production';

let jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret) {
  if (isProd) throw new Error('JWT_SECRET must be set when NODE_ENV=production');
  jwtSecret = crypto.randomBytes(32).toString('hex');
  console.warn('[config] JWT_SECRET not set: using a temporary secret (logins reset on every restart). Copy .env.example to .env to fix this.');
}

module.exports = {
  root,
  isProd,
  port: Number(process.env.PORT) || 3000,
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  dbDriver: (process.env.DB_DRIVER || 'json').toLowerCase(),
  dbFile: path.resolve(root, process.env.DB_FILE || 'data/db.json'),
  databaseUrl: process.env.DATABASE_URL || '',
  dbSchemaFile: path.resolve(root, process.env.DB_SCHEMA_FILE || '../database/schema.sql'),
  frontendDir: path.resolve(root, process.env.FRONTEND_DIR || '../frontend'),
  storageDir: path.resolve(root, process.env.STORAGE_DIR || 'storage'),
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB) || 25,
  maxFilesPerUpload: 300,
  authRateLimit: Number(process.env.AUTH_RATE_LIMIT) || 30,   // login/register attempts per 15 min per client
  limits: {
    maxZipEntries: 10000,
    maxUncompressedMb: 150,
    maxSourceFileKb: 1024,
    maxProjectsPerUser: Number(process.env.MAX_PROJECTS_PER_USER) || 100,
  },
  ai: {
    apiKey: process.env.ANTHROPIC_API_KEY || '',
    model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
    timeoutMs: Number(process.env.AI_TIMEOUT_MS) || 45000,
  },
  // Thresholds used by the smell detector: [medium, high]. A smell is raised when the value is GREATER than the number.
  thresholds: {
    longMethodLoc: [40, 80],        // [medium, high]
    complexity: [10, 20],
    params: [5, 8],
    nesting: [3, 5],
    godClassMethods: [20, 35],
    godClassAttrs: [15, 25],
    godClassWmc: [50, 100],
    largeFileLoc: [500, 1000],
    duplicateWindow: 6,
    magicNumbersPerMethod: 4,
  },
};
