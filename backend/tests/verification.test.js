'use strict';
/**
 * Software Verification & Testing – CodePulse
 * Test IDs match the Software Testing Report (UT = unit, IT = integration, ST = system).
 *
 *   Run only these tests:   npm run test:verification
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');

require('./helpers/env')();                                   // isolated temp database + storage

const { healthStatus, computeHealth } = require('../src/services/analysis/health');
const { normalizeRun, runStats } = require('../src/services/cicd');
const { analyzeUploads } = require('../src/services/analysis');

const file = (name, code) => ({ name, buffer: Buffer.from(code) });

// Metrics that make computeHealth() produce an overall score of exactly 80:
// no smells -> code quality 100 and reliability 100; maintainability = 100 - 30 - 25 - 2 = 43
// overall = round(100*0.40 + 43*0.35 + 100*0.25) = round(80.05) = 80
const metricsForScore80 = {
  lines: { code: 1000 }, avgComplexity: 9, avgMethodLoc: 47, duplication: { percent: 4 / 3 }, commentRatio: 10, smellsByType: {},
};

// ---------------------------------------------------------------------------------------------
describe('Unit tests', () => {
  it('UT-01 healthStatus: score 85 is "healthy"', () => {
    assert.equal(healthStatus(85), 'healthy');
  });

  it('UT-02 healthStatus: boundary score 80 is "healthy" (FR-14: score >= 80)', () => {
    assert.equal(healthStatus(80), 'healthy');
  });

  it('UT-03 healthStatus: boundary score 60 is "attention" (FR-14: 60 <= score < 80)', () => {
    assert.equal(healthStatus(60), 'attention');
  });

  it('UT-04 healthStatus: score 59 is "risk"', () => {
    assert.equal(healthStatus(59), 'risk');
  });

  it('UT-05 computeHealth: every score stays within 0–100 for extreme input', () => {
    const worst = { lines: { code: 10 }, avgComplexity: 500, avgMethodLoc: 900, duplication: { percent: 100 }, commentRatio: 0,
      smellsByType: { EMPTY_CATCH: 50, HIGH_COMPLEXITY: 50, DEEP_NESTING: 50 } };
    const smells = Array.from({ length: 200 }, () => ({ type: 'HIGH_COMPLEXITY', severity: 'high' }));
    const h = computeHealth(worst, smells);
    for (const k of ['overall', 'codeQuality', 'maintainability', 'reliability']) {
      assert.ok(h[k] >= 0 && h[k] <= 100, `${k} = ${h[k]}`);
    }
    assert.equal(h.status, 'risk');
  });

  it('UT-06 normalizeRun: maps CI synonyms ("passed", "failure") to standard statuses', () => {
    assert.equal(normalizeRun({ status: 'passed' }).status, 'success');
    assert.equal(normalizeRun({ status: 'failure', failureReason: 'tests' }).status, 'failed');
  });

  it('UT-07 normalizeRun: rejects an unknown status and a negative duration (invalid input)', () => {
    assert.throws(() => normalizeRun({ status: 'weird' }), (e) => e.status === 400);
    assert.throws(() => normalizeRun({ status: 'success', durationSec: -5 }), (e) => e.status === 400);
  });
});

// ---------------------------------------------------------------------------------------------
describe('Integration tests', () => {
  it('IT-01 parser + smell detector + recommendation engine: a 45-line Java method gets a Long Method issue and a linked recommendation', () => {
    const body = Array.from({ length: 45 }, (_, i) => `    total += x * ${i % 2};`).join('\n');
    const code = `public class Billing {\n  public int calc(int x) {\n    int total = 0;\n${body}\n    return total;\n  }\n}`;
    const out = analyzeUploads([file('Billing.java', code)]);
    const smell = out.details.smells.find((s) => s.type === 'LONG_METHOD');
    assert.ok(smell, 'LONG_METHOD detected');
    const rec = out.details.recommendations.find((r) => r.smellId === smell.id);
    assert.ok(rec, 'recommendation linked to the smell');
    assert.ok(rec.steps.length >= 3);
  });

  it('IT-02 computeHealth + healthStatus: a project whose overall score is exactly 80 is labelled "healthy"', () => {
    const h = computeHealth(metricsForScore80, []);
    assert.equal(h.overall, 80, 'test data produces score 80');
    assert.equal(h.status, 'healthy');
  });

  it('IT-03 normalizeRun + runStats: 3 builds (2 success, 1 failed) give a 67% success rate and 120 s average', () => {
    const runs = [
      normalizeRun({ status: 'passed', durationSec: 100, startedAt: '2026-12-01T10:00:00Z' }),
      normalizeRun({ status: 'ok', durationSec: 140, startedAt: '2026-12-01T11:00:00Z' }),
      normalizeRun({ status: 'failure', durationSec: 120, startedAt: '2026-12-01T12:00:00Z', failureReason: 'unit tests' }),
    ];
    const s = runStats(runs);
    assert.equal(s.total, 3);
    assert.equal(s.success, 2);
    assert.equal(Math.round(s.successRate * 100), 67);
    assert.equal(s.avgDurationSec, 120);
    assert.equal(s.recentFailures[0].failureReason, 'unit tests');
  });
});

// ---------------------------------------------------------------------------------------------
describe('System tests', () => {
  let server; let base; let db;

  before(async () => {
    db = require('../src/db');
    await db.init();
    const app = require('../src/app');
    await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    if (db.close) await db.close();
  });

  it('ST-01 full workflow over HTTP: register → create project with ZIP → view results → UML → recommendations → report', async () => {
    const json = async (method, url, { token, body, form } = {}) => {
      const headers = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      if (body) headers['content-type'] = 'application/json';
      const res = await fetch(`${base}${url}`, { method, headers, body: form || (body && JSON.stringify(body)) });
      const text = await res.text();
      let data; try { data = JSON.parse(text); } catch (_) { data = text; }
      return { status: res.status, data };
    };

    // 1. register (FR-01)
    const reg = await json('POST', '/api/auth/register', { body: { name: 'Verification Tester', email: 'verify@test.com', password: 'password123' } });
    assert.equal(reg.status, 201);
    const token = reg.data.token;

    // 2. create a project from the sample ZIP (FR-05, FR-09)
    const zip = new AdmZip();
    const samples = path.join(__dirname, 'samples');
    for (const f of fs.readdirSync(samples)) zip.addFile(`src/${f}`, fs.readFileSync(path.join(samples, f)));
    const form = new FormData();
    form.append('name', 'Verification Demo');
    form.append('files', new Blob([zip.toBuffer()]), 'demo.zip');
    const created = await json('POST', '/api/projects', { token, form });
    assert.equal(created.status, 201);
    const analysisId = created.data.analysis.id;

    // 3. results (FR-12..FR-14)
    const results = await json('GET', `/api/analyses/${analysisId}`, { token });
    assert.equal(results.status, 200);
    assert.equal(results.data.analysis.health.status, healthStatus(results.data.analysis.health.overall));

    // 4. UML (FR-15, FR-19)
    const uml = await json('GET', `/api/analyses/${analysisId}/uml?format=plantuml`, { token });
    assert.match(uml.data, /@startuml/);

    // 5. recommendations (FR-16, FR-20)
    const recs = await json('GET', `/api/analyses/${analysisId}/recommendations`, { token });
    assert.ok(recs.data.total > 0);

    // 6. report download (FR-21)
    const report = await json('GET', `/api/analyses/${analysisId}/report`, { token });
    assert.equal(report.status, 200);
    assert.match(String(report.data), /CodePulse report/);
  });
});
