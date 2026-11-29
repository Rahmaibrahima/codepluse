'use strict';
// API tests against PostgreSQL. Runs only when TEST_DATABASE_URL points to an EMPTY test database
// (all CodePulse tables in it are dropped first). Example:
//   TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/codepulse_test npm test
const { describe, it } = require('node:test');

const url = process.env.TEST_DATABASE_URL;
if (!url) {
  describe('REST API (PostgreSQL)', () => { it('skipped: set TEST_DATABASE_URL to run', { skip: true }, () => {}); });
} else {
  require('./helpers/env')({ DB_DRIVER: 'postgres', DATABASE_URL: url });
  const { before } = require('node:test');
  before(async () => { await require('./helpers/resetPostgres')(url); });
  require('./helpers/apiSuite')('PostgreSQL');
}
