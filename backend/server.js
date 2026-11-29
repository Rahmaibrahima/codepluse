'use strict';
const fs = require('fs');
const config = require('./src/config');
const db = require('./src/db');

(async () => {
  fs.mkdirSync(config.storageDir, { recursive: true });
  await db.init();
  const app = require('./src/app');
  app.listen(config.port, () => {
    console.log(`\n  CodePulse is running →  http://localhost:${config.port}`);
    console.log(`  Database: ${config.dbDriver === 'json' ? `json file (${config.dbFile})` : `PostgreSQL (${config.databaseUrl.replace(/\/\/([^:@/]+):[^@]*@/, '//$1:***@')})`}`);
    console.log(`  AI assistant: ${config.ai.apiKey ? `Claude (${config.ai.model})` : 'offline rule-based mode (set ANTHROPIC_API_KEY to enable Claude)'}\n`);
  });
})().catch((e) => { console.error('Failed to start:', e); process.exit(1); });
