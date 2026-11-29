'use strict';
// Copies everything from the JSON database (DB_FILE, default data/db.json) into PostgreSQL (DATABASE_URL).
// Safe to re-run: rows that already exist (same id) are skipped.
//   npm run db:migrate-json
require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const PostgresAdapter = require('../src/db/adapters/postgres');

const ORDER = ['users', 'projects', 'analyses', 'analysisDetails', 'pipelineRuns', 'activities'];

(async () => {
  const file = path.resolve(__dirname, '..', process.env.DB_FILE || 'data/db.json');
  if (!fs.existsSync(file)) { console.error(`No JSON database at ${file}. Nothing to migrate.`); process.exit(1); }
  if (!process.env.DATABASE_URL) { console.error('DATABASE_URL is not set (backend/.env).'); process.exit(1); }
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const db = new PostgresAdapter(process.env.DATABASE_URL, { schemaFile: path.resolve(__dirname, '..', '..', 'database', 'schema.sql') });
  await db.init();
  for (const col of ORDER) {
    const docs = Object.values(data[col] || {});
    let added = 0; let skipped = 0;
    for (const d of docs) {
      if (await db.findById(col, d.id)) { skipped++; continue; }
      await db.insert(col, d); added++;
    }
    console.log(`${col.padEnd(16)} ${String(added).padStart(5)} added  ${String(skipped).padStart(5)} already there`);
  }
  await db.close();
  console.log('Done. Set DB_DRIVER=postgres in backend/.env and restart the server.');
})().catch((e) => { console.error('Migration failed:', e.message); process.exit(1); });
