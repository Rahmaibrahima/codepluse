'use strict';
const { Client } = require('pg');

/** Drops every CodePulse table/view so a test run starts from an empty schema. */
module.exports = async function resetPostgres(url) {
  const c = new Client({ connectionString: url });
  await c.connect();
  try {
    await c.query(`DROP VIEW IF EXISTS code_issues, recommendations;
      DROP TABLE IF EXISTS activities, pipeline_runs, analysis_details, analysis_runs, projects, users CASCADE;`);
  } finally { await c.end(); }
};
