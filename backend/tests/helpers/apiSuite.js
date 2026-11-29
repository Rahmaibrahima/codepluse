'use strict';
/**
 * End-to-end API test suite. Starts the real Express app on a random port and drives it over HTTP,
 * exactly as the browser does. Shared by api.json.test.js and api.postgres.test.js so both
 * database drivers are held to the same behaviour.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');

const SAMPLES = path.join(__dirname, '..', 'samples');

function samplesZip() {
  const zip = new AdmZip();
  for (const f of fs.readdirSync(SAMPLES)) zip.addFile(`demo/src/${f}`, fs.readFileSync(path.join(SAMPLES, f)));
  return zip.toBuffer();
}

module.exports = function apiSuite(label) {
  describe(`REST API (${label})`, () => {
    let server; let base; let db;

    const call = async (method, url, { token, json, form } = {}) => {
      const headers = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      let body;
      if (json !== undefined) { headers['content-type'] = 'application/json'; body = JSON.stringify(json); }
      if (form) body = form;
      const res = await fetch(`${base}${url}`, { method, headers, body });
      const text = await res.text();
      let data; try { data = JSON.parse(text); } catch (_) { data = text; }
      return { status: res.status, data, headers: res.headers };
    };
    const register = async (name, email) => {
      const r = await call('POST', '/api/auth/register', { json: { name, email, password: 'password123' } });
      assert.equal(r.status, 201, JSON.stringify(r.data));
      return r.data.token;
    };
    const upload = (url, token, fields = {}, buf = samplesZip(), filename = 'demo.zip') => {
      const form = new FormData();
      for (const [k, v] of Object.entries(fields)) form.append(k, v);
      form.append('files', new Blob([buf]), filename);
      return call('POST', url, { token, form });
    };

    let tokenA; let tokenB; let projectId; let analysisId; let ciToken;

    before(async () => {
      db = require('../../src/db');
      await db.init();
      const app = require('../../src/app');
      await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
      base = `http://127.0.0.1:${server.address().port}`;
    });

    after(async () => {
      await new Promise((resolve) => server.close(resolve));
      if (db.close) await db.close();
    });

    describe('health & routing', () => {
      it('GET /api/health is public', async () => {
        const r = await call('GET', '/api/health');
        assert.equal(r.status, 200);
        assert.equal(r.data.status, 'ok');
      });
      it('unknown /api routes return 404, not 401', async () => {
        const r = await call('GET', '/api/does-not-exist');
        assert.equal(r.status, 404);
      });
      it('serves the web UI', async () => {
        const r = await call('GET', '/');
        assert.equal(r.status, 200);
        assert.match(String(r.data), /<html/i);
      });
      it('sends security headers', async () => {
        const r = await call('GET', '/api/health');
        assert.ok(r.headers.get('content-security-policy'));
        assert.equal(r.headers.get('x-powered-by'), null);
      });
    });

    describe('authentication (FR-01..FR-04)', () => {
      it('registers a user and never returns the password hash', async () => {
        const r = await call('POST', '/api/auth/register', { json: { name: 'Rahma Ibrahim', email: 'Rahma@Test.com', password: 'password123' } });
        assert.equal(r.status, 201);
        assert.ok(r.data.token);
        assert.equal(r.data.user.email, 'rahma@test.com');
        assert.equal(r.data.user.passwordHash, undefined);
        tokenA = r.data.token;
      });
      it('rejects a duplicate email', async () => {
        const r = await call('POST', '/api/auth/register', { json: { name: 'Dup', email: 'rahma@test.com', password: 'password123' } });
        assert.equal(r.status, 409);
      });
      it('validates name, email and password', async () => {
        assert.equal((await call('POST', '/api/auth/register', { json: { name: 'A', email: 'a@b.co', password: 'password123' } })).status, 400);
        assert.equal((await call('POST', '/api/auth/register', { json: { name: 'Abc', email: 'not-an-email', password: 'password123' } })).status, 400);
        assert.equal((await call('POST', '/api/auth/register', { json: { name: 'Abc', email: 'a@b.co', password: 'short' } })).status, 400);
        assert.equal((await call('POST', '/api/auth/register')).status, 400);
      });
      it('logs in with correct credentials only', async () => {
        assert.equal((await call('POST', '/api/auth/login', { json: { email: 'rahma@test.com', password: 'wrong-pass' } })).status, 401);
        const ok = await call('POST', '/api/auth/login', { json: { email: 'RAHMA@test.com', password: 'password123' } });
        assert.equal(ok.status, 200);
        assert.ok(ok.data.token);
      });
      it('returns the profile for a valid token and rejects bad tokens', async () => {
        const me = await call('GET', '/api/auth/me', { token: tokenA });
        assert.equal(me.status, 200);
        assert.equal(me.data.user.name, 'Rahma Ibrahim');
        assert.equal((await call('GET', '/api/auth/me')).status, 401);
        assert.equal((await call('GET', '/api/auth/me', { token: `${tokenA}x` })).status, 401);
      });
      it('rejects malformed JSON with 400', async () => {
        const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad' });
        assert.equal(res.status, 400);
      });
    });

    describe('projects & uploads (FR-05..FR-11)', () => {
      it('requires authentication', async () => {
        assert.equal((await call('GET', '/api/projects')).status, 401);
      });
      it('creates a project from a ZIP and analyses it', async () => {
        const r = await upload('/api/projects', tokenA, { name: 'Demo Project', description: 'Samples in 5 languages' });
        assert.equal(r.status, 201, JSON.stringify(r.data));
        projectId = r.data.project.id;
        analysisId = r.data.analysis.id;
        assert.equal(r.data.project.name, 'Demo Project');
        assert.equal(r.data.project.ciToken, undefined, 'CI token must not leak in project payloads');
        assert.equal(r.data.analysis.status, 'completed');
        assert.ok(r.data.analysis.health.overall >= 0 && r.data.analysis.health.overall <= 100);
        assert.equal(r.data.analysis.summary.languages.length, 5);
      });
      it('rejects a project with no usable source files and leaves nothing behind', async () => {
        const before = (await call('GET', '/api/projects', { token: tokenA })).data.projects.length;
        const zip = new AdmZip(); zip.addFile('readme.txt', Buffer.from('hello'));
        const r = await upload('/api/projects', tokenA, { name: 'Empty' }, zip.toBuffer());
        assert.equal(r.status, 422);
        const after = (await call('GET', '/api/projects', { token: tokenA })).data.projects.length;
        assert.equal(after, before);
      });
      it('rejects unsafe ZIP paths (zip-slip) but analyses the safe files', async () => {
        const evil = new AdmZip();
        evil.addFile('placeholder.js', Buffer.from('class A {}'));
        evil.getEntries()[0].entryName = '../../evil.js';   // adm-zip sanitises names on add, so set the raw name afterwards
        evil.addFile('ok/Good.java', Buffer.from('public class Good { private int x; public int getX() { return x; } }'));
        const r = await upload(`/api/projects/${projectId}/analyses`, tokenA, {}, evil.toBuffer());
        assert.equal(r.status, 201, JSON.stringify(r.data));
        assert.equal(r.data.analysis.summary.files, 1);
      });
      it('validates the project name', async () => {
        const r = await upload('/api/projects', tokenA, { name: 'x' });
        assert.equal(r.status, 400);
      });
      it('lists and reads own projects', async () => {
        const list = await call('GET', '/api/projects', { token: tokenA });
        assert.equal(list.status, 200);
        assert.ok(list.data.projects.some((p) => p.id === projectId));
        const one = await call('GET', `/api/projects/${projectId}`, { token: tokenA });
        assert.equal(one.status, 200);
        assert.ok(one.data.project.latest);
      });
      it('updates name and description (and rejects an empty update)', async () => {
        const r = await call('PATCH', `/api/projects/${projectId}`, { token: tokenA, json: { name: 'Demo Renamed', description: 'Updated' } });
        assert.equal(r.status, 200);
        assert.equal(r.data.project.name, 'Demo Renamed');
        assert.equal((await call('PATCH', `/api/projects/${projectId}`, { token: tokenA })).status, 400);
        assert.equal((await call('PATCH', `/api/projects/${projectId}`, { token: tokenA, json: { name: 'x' } })).status, 400);
      });
      it('uploads a new version and keeps history', async () => {
        const r = await upload(`/api/projects/${projectId}/analyses`, tokenA);
        assert.equal(r.status, 201);
        analysisId = r.data.analysis.id;
        const hist = await call('GET', `/api/projects/${projectId}/analyses`, { token: tokenA });
        assert.equal(hist.data.analyses.length, 3);
        assert.equal(hist.data.analyses[0].id, analysisId, 'newest first');
        const p = await call('GET', `/api/projects/${projectId}`, { token: tokenA });
        assert.equal(p.data.project.latest.id, analysisId);
      });
    });

    describe('analysis results (FR-12..FR-21)', () => {
      it('returns metrics, patterns and warnings', async () => {
        const r = await call('GET', `/api/analyses/${analysisId}`, { token: tokenA });
        assert.equal(r.status, 200);
        assert.equal(r.data.metrics.files, 6);
        assert.ok(Array.isArray(r.data.files));
        assert.ok(r.data.smellTitles.LONG_METHOD);
        assert.equal(Object.keys(r.data.smellTitles).length, 11, '11 smell types');
      });
      it('lists smells and filters by severity', async () => {
        const all = await call('GET', `/api/analyses/${analysisId}/smells`, { token: tokenA });
        assert.ok(all.data.total > 0);
        const med = await call('GET', `/api/analyses/${analysisId}/smells?severity=medium`, { token: tokenA });
        assert.ok(med.data.smells.every((s) => s.severity === 'medium'));
      });
      it('returns one ranked recommendation per smell', async () => {
        const smells = (await call('GET', `/api/analyses/${analysisId}/smells`, { token: tokenA })).data;
        const recs = (await call('GET', `/api/analyses/${analysisId}/recommendations`, { token: tokenA })).data;
        assert.equal(recs.total, smells.total);
        for (let i = 1; i < recs.recommendations.length; i++) assert.ok(recs.recommendations[i - 1].priority >= recs.recommendations[i].priority);
        assert.ok(recs.recommendations[0].steps.length >= 3);
      });
      it('returns the UML model and exports PlantUML and Mermaid', async () => {
        const uml = await call('GET', `/api/analyses/${analysisId}/uml`, { token: tokenA });
        assert.ok(uml.data.uml.classes.length > 10);
        assert.ok(uml.data.uml.relations.some((r) => r.type === 'generalization'));
        const puml = await call('GET', `/api/analyses/${analysisId}/uml?format=plantuml`, { token: tokenA });
        assert.match(puml.data, /@startuml/);
        const mmd = await call('GET', `/api/analyses/${analysisId}/uml?format=mermaid`, { token: tokenA });
        assert.match(mmd.data, /^classDiagram/);
      });
      it('downloads HTML and JSON reports', async () => {
        const html = await call('GET', `/api/analyses/${analysisId}/report`, { token: tokenA });
        assert.equal(html.status, 200);
        assert.match(String(html.data), /CodePulse report/);
        const json = await call('GET', `/api/analyses/${analysisId}/report?format=json`, { token: tokenA });
        assert.ok(Array.isArray(json.data.smells));
      });
      it('runs the offline AI assistant (review, refactor, UML view)', async () => {
        const rev = await call('POST', `/api/analyses/${analysisId}/ai/review`, { token: tokenA });
        assert.equal(rev.status, 200);
        assert.ok(rev.data.summary);
        const smellId = (await call('GET', `/api/analyses/${analysisId}/smells`, { token: tokenA })).data.smells[0].id;
        const ref = await call('POST', `/api/analyses/${analysisId}/ai/refactor`, { token: tokenA, json: { smellId } });
        assert.equal(ref.status, 200);
        assert.ok(ref.data.steps.length);
        assert.equal((await call('POST', `/api/analyses/${analysisId}/ai/refactor`, { token: tokenA, json: { smellId: 'nope' } })).status, 404);
        const view = await call('POST', `/api/analyses/${analysisId}/ai/uml`, { token: tokenA, json: { prompt: 'focus on Circle, inheritance only' } });
        assert.deepEqual(view.data.view.focus, ['Circle']);
        assert.equal((await call('POST', `/api/analyses/${analysisId}/ai/uml`, { token: tokenA, json: {} })).status, 400);
      });
      it('returns 404 for unknown analysis ids', async () => {
        assert.equal((await call('GET', '/api/analyses/not-a-real-id', { token: tokenA })).status, 404);
      });
    });

    describe('CI/CD analytics (FR-23..FR-27)', () => {
      it('records a manual build and normalises its status', async () => {
        const r = await call('POST', `/api/projects/${projectId}/pipeline`, { token: tokenA, json: { status: 'passed', branch: 'main', durationSec: 120, tests: { passed: 10, failed: 0 } } });
        assert.equal(r.status, 201);
        assert.equal(r.data.run.status, 'success');
        assert.equal(r.data.run.source, 'manual');
      });
      it('rejects invalid build data', async () => {
        assert.equal((await call('POST', `/api/projects/${projectId}/pipeline`, { token: tokenA, json: { status: 'weird' } })).status, 400);
        assert.equal((await call('POST', `/api/projects/${projectId}/pipeline`, { token: tokenA, json: { status: 'success', durationSec: -5 } })).status, 400);
      });
      it('accepts webhook builds with the project token only, and de-duplicates by externalId', async () => {
        const p = await call('GET', `/api/projects/${projectId}/pipeline`, { token: tokenA });
        ciToken = p.data.token;
        assert.ok(ciToken && ciToken.length >= 40);
        assert.equal((await call('POST', '/api/ci/webhook/wrong-token', { json: { status: 'success' } })).status, 401);
        const first = await call('POST', `/api/ci/webhook/${ciToken}`, { json: { status: 'failure', branch: 'dev', externalId: 'run-1', failureReason: 'tests failed' } });
        assert.equal(first.status, 201);
        assert.equal(first.data.run.status, 'failed');
        const again = await call('POST', `/api/ci/webhook/${ciToken}`, { json: { status: 'success', branch: 'dev', externalId: 'run-1' } });
        assert.equal(again.data.run.id, first.data.run.id);
        assert.equal(again.data.run.status, 'success');
      });
      it('does not expose the webhook at a second address', async () => {
        assert.equal((await call('POST', `/api/webhook/${ciToken}`, { json: { status: 'success' } })).status, 404);
      });
      it('computes pipeline statistics', async () => {
        const r = await call('GET', `/api/projects/${projectId}/pipeline`, { token: tokenA });
        assert.equal(r.data.stats.total, 2);
        assert.equal(r.data.stats.success, 2);
        assert.equal(r.data.stats.successRate, 1);
        assert.equal(r.data.stats.avgDurationSec, 120);
      });
      it('deletes a build record', async () => {
        const runs = (await call('GET', `/api/projects/${projectId}/pipeline`, { token: tokenA })).data.runs;
        assert.equal((await call('DELETE', `/api/projects/${projectId}/pipeline/${runs[0].id}`, { token: tokenA })).status, 200);
        assert.equal((await call('GET', `/api/projects/${projectId}/pipeline`, { token: tokenA })).data.runs.length, 1);
      });
    });

    describe('dashboard & activity (FR-17, FR-22)', () => {
      it('summarises the portfolio', async () => {
        const r = await call('GET', '/api/stats/overview', { token: tokenA });
        assert.equal(r.status, 200);
        assert.equal(r.data.totals.projects, 1);
        assert.equal(r.data.totals.analysed, 1);
        assert.ok(r.data.trend.length >= 1);
        assert.ok(r.data.breakdown);
      });
      it('lists recent activity newest first', async () => {
        const r = await call('GET', '/api/activity?limit=50', { token: tokenA });
        assert.ok(r.data.activities.length >= 5);
        const t = r.data.activities.map((a) => a.createdAt);
        assert.deepEqual([...t].sort().reverse(), t);
      });
    });

    describe('access control between users (NFR-05)', () => {
      it('hides one user\'s data from another', async () => {
        tokenB = await register('Khaled Sabbah', 'khaled@test.com');
        assert.equal((await call('GET', '/api/projects', { token: tokenB })).data.projects.length, 0);
        assert.equal((await call('GET', `/api/projects/${projectId}`, { token: tokenB })).status, 404);
        assert.equal((await call('GET', `/api/analyses/${analysisId}`, { token: tokenB })).status, 404);
        assert.equal((await call('GET', `/api/projects/${projectId}/pipeline`, { token: tokenB })).status, 404);
        assert.equal((await call('PATCH', `/api/projects/${projectId}`, { token: tokenB, json: { name: 'Hacked' } })).status, 404);
        assert.equal((await call('DELETE', `/api/projects/${projectId}`, { token: tokenB })).status, 404);
        assert.equal((await call('GET', '/api/stats/overview', { token: tokenB })).data.totals.projects, 0);
      });
    });

    describe('delete project (FR-08)', () => {
      it('removes the project and every dependent record', async () => {
        assert.equal((await call('DELETE', `/api/projects/${projectId}`, { token: tokenA })).status, 200);
        assert.equal((await call('GET', `/api/projects/${projectId}`, { token: tokenA })).status, 404);
        assert.equal((await call('GET', `/api/analyses/${analysisId}`, { token: tokenA })).status, 404);
        for (const col of ['analyses', 'analysisDetails', 'pipelineRuns', 'activities']) {
          assert.equal(await db.count(col, { projectId }), 0, `${col} cleaned up`);
        }
      });
    });
  });
};
