'use strict';
/**
 * Database entry point. The rest of the app only ever talks to `db` (see the interface
 * documented in adapters/jsonFile.js), so swapping the storage engine is a one-file change.
 *
 * Collections used by the app (design your tables/collections around these):
 *   users            { id, name, email, passwordHash, createdAt }
 *   projects         { id, ownerId, name, description, language, ciToken, latestAnalysisId, createdAt, updatedAt }
 *   analyses         { id, projectId, ownerId, createdAt, source, summary, health, status }   (light: lists/dashboard)
 *   analysisDetails  { id (= analysis id), files, classes, uml, smells, recommendations, patterns, metrics }  (heavy)
 *   pipelineRuns     { id, projectId, ownerId, source, status, branch, commit, durationSec, tests, startedAt, externalId }
 *   activities       { id, ownerId, projectId, type, title, detail, createdAt }
 */
const config = require('../config');

function createAdapter() {
  switch (config.dbDriver) {
    case 'json': {
      const JsonFileAdapter = require('./adapters/jsonFile');
      return new JsonFileAdapter(config.dbFile);
    }
    case 'postgres':
    case 'postgresql': {
      const PostgresAdapter = require('./adapters/postgres');
      return new PostgresAdapter(config.databaseUrl, { schemaFile: config.dbSchemaFile });
    }
    default:
      throw new Error(`Unknown DB_DRIVER "${config.dbDriver}". Available: json, postgres. See src/db/adapters/jsonFile.js to add your own.`);
  }
}

module.exports = createAdapter();
