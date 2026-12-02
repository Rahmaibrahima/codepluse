'use strict';
/**
 * Contract test for database adapters: every driver must behave identically.
 * JSON always runs; PostgreSQL runs when TEST_DATABASE_URL is set.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const os = require('os');
const path = require('path');
const fs = require('fs');

const drivers = [['json', async () => {
  const JsonFileAdapter = require('../src/db/adapters/jsonFile');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cp-db-')), 'db.json');
  const a = new JsonFileAdapter(file); await a.init(); a._file = file; return a;
}]];
if (process.env.TEST_DATABASE_URL) {
  drivers.push(['postgres', async () => {
    // own schema, so this file can run in parallel with api.postgres.test.js on the same database
    const { Client } = require('pg');
    const c = new Client({ connectionString: process.env.TEST_DATABASE_URL });
    await c.connect(); await c.query('CREATE SCHEMA IF NOT EXISTS cp_adapter_test'); await c.end();
    const sep = process.env.TEST_DATABASE_URL.includes('?') ? '&' : '?';
    const url = `${process.env.TEST_DATABASE_URL}${sep}options=${encodeURIComponent('-c search_path=cp_adapter_test')}`;
    await require('./helpers/resetPostgres')(url);
    const PostgresAdapter = require('../src/db/adapters/postgres');
    const a = new PostgresAdapter(url, { schemaFile: path.join(__dirname, '..', '..', 'database', 'schema.sql') });
    await a.init(); return a;
  }]);
}

for (const [name, make] of drivers) {
  describe(`database adapter: ${name}`, () => {
    let db; let user; let project;
    const now = () => new Date().toISOString();

    before(async () => { db = await make(); });
    after(async () => { if (db.close) await db.close(); });

    it('insert generates a UUID and returns the stored document', async () => {
      user = await db.insert('users', { name: 'Test User', email: 'u@test.com', passwordHash: 'h', createdAt: now() });
      assert.match(user.id, /^[0-9a-f-]{36}$/);
      assert.equal(user.email, 'u@test.com');
    });

    it('findById returns null for unknown or malformed ids', async () => {
      assert.equal(await db.findById('users', crypto.randomUUID()), null);
      assert.equal(await db.findById('users', 'not-a-uuid'), null);
      assert.equal((await db.findById('users', user.id)).name, 'Test User');
    });

    it('keeps nested objects and arrays intact', async () => {
      project = await db.insert('projects', { ownerId: user.id, name: 'P1', description: '', language: null, latestAnalysisId: null, ciToken: crypto.randomBytes(24).toString('hex'), createdAt: now(), updatedAt: now() });
      const a = await db.insert('analyses', { projectId: project.id, ownerId: user.id, createdAt: now(), status: 'completed', source: { files: [{ name: 'a.js', size: 3 }] }, summary: { smells: 2, smellsBySeverity: { high: 1, medium: 1, low: 0 } }, health: { overall: 77, status: 'attention' } });
      const back = await db.findById('analyses', a.id);
      assert.deepEqual(back.summary.smellsBySeverity, { high: 1, medium: 1, low: 0 });
      assert.equal(back.source.files[0].name, 'a.js');
    });

    it('stores fields that have no column (round-trip through extra)', async () => {
      const r = await db.update('projects', project.id, { languageLabel: 'Java', someNewField: { x: 1 }, tag: 'demo' });
      assert.equal(r.languageLabel, 'Java');
      assert.deepEqual((await db.findById('projects', project.id)).someNewField, { x: 1 });
      assert.equal((await db.find('projects', { tag: 'demo' })).length, 1, 'equality filter on a field without a column');
    });

    it('find filters by equality, sorts and limits', async () => {
      for (let i = 0; i < 5; i++) {
        await db.insert('activities', { ownerId: user.id, projectId: project.id, type: 'analysis', title: `t${i}`, detail: '', createdAt: new Date(Date.UTC(2026, 0, 1 + i)).toISOString() });
      }
      const newest = await db.find('activities', { ownerId: user.id }, { sort: { createdAt: -1 }, limit: 2 });
      assert.deepEqual(newest.map((x) => x.title), ['t4', 't3']);
      const oldest = await db.find('activities', { ownerId: user.id }, { sort: { createdAt: 1 }, limit: 1, skip: 1 });
      assert.equal(oldest[0].title, 't1');
      assert.equal((await db.find('activities', { ownerId: crypto.randomUUID() })).length, 0);
      assert.equal((await db.find('activities', { ownerId: 'garbage' })).length, 0);
    });

    it('count matches find', async () => {
      assert.equal(await db.count('activities', { ownerId: user.id }), 5);
      assert.equal(await db.count('activities', { title: 't2' }), 1);
    });

    it('update merges shallowly and returns null for missing rows', async () => {
      const r = await db.update('projects', project.id, { name: 'P1 renamed' });
      assert.equal(r.name, 'P1 renamed');
      assert.equal(r.description, '');
      assert.equal(await db.update('projects', crypto.randomUUID(), { name: 'x' }), null);
    });

    it('dates come back as ISO strings', async () => {
      const p = await db.findById('projects', project.id);
      assert.match(p.createdAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/);
    });

    it('deleteWhere and delete remove rows', async () => {
      assert.equal(await db.deleteWhere('activities', { projectId: project.id }), 5);
      assert.equal(await db.count('activities', { ownerId: user.id }), 0);
      assert.equal(await db.delete('projects', project.id), true);
      assert.equal(await db.delete('projects', project.id), false);
    });
  });
}
