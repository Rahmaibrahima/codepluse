'use strict';
// Isolated settings for a test process: temp folders, fixed secret, no AI key, generous rate limit.
const fs = require('fs');
const os = require('os');
const path = require('path');

module.exports = function testEnv(extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codepulse-test-'));
  Object.assign(process.env, {
    NODE_ENV: 'test',
    JWT_SECRET: 'test-secret-not-for-production',
    DB_DRIVER: 'json',
    DB_FILE: path.join(dir, 'db.json'),
    STORAGE_DIR: path.join(dir, 'storage'),
    ANTHROPIC_API_KEY: '',
    AUTH_RATE_LIMIT: '1000',
    ...extra,
  });
  fs.mkdirSync(process.env.STORAGE_DIR, { recursive: true });
  process.on('exit', () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* ignore */ } });
  return dir;
};
