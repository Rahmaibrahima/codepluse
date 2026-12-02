'use strict';
// Creates/updates the PostgreSQL schema (database/schema.sql) and prints the tables found.
//   npm run db:init        (uses DATABASE_URL from backend/.env)
require('dotenv').config({ quiet: true });
const path = require('path');
const fs = require('fs');
const { Client } = require('pg');

(async () => {
  const url = process.env.DATABASE_URL;
  if (!url) { console.error('DATABASE_URL is not set. Add it to backend/.env first (see .env.example).'); process.exit(1); }
  const schema = path.resolve(__dirname, '..', process.env.DB_SCHEMA_FILE || '../database/schema.sql');
  const c = new Client({ connectionString: url });
  await c.connect();
  await c.query(fs.readFileSync(schema, 'utf8'));
  const { rows } = await c.query(`SELECT table_name, table_type FROM information_schema.tables
    WHERE table_schema = current_schema() ORDER BY table_type, table_name`);
  console.log('Schema ready. Objects:');
  for (const r of rows) console.log(`  ${r.table_type === 'VIEW' ? 'view ' : 'table'}  ${r.table_name}`);
  await c.end();
})().catch((e) => { console.error('db:init failed:', e.message); process.exit(1); });
