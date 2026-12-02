'use strict';
const { httpError } = require('../middleware/errors');

const STATUSES = new Set(['success', 'failed', 'running', 'cancelled']);

function normalizeRun(input, defaults = {}) {
  const status = String(input.status || '').toLowerCase();
  const map = { passed: 'success', pass: 'success', ok: 'success', succeeded: 'success', failure: 'failed', fail: 'failed', error: 'failed', canceled: 'cancelled', in_progress: 'running', pending: 'running' };
  const st = map[status] || status;
  if (!STATUSES.has(st)) throw httpError(400, `Invalid status "${input.status}". Use one of: success, failed, running, cancelled.`);
  let duration = input.durationSec != null ? Number(input.durationSec) : null;
  if (duration != null && (!Number.isFinite(duration) || duration < 0)) throw httpError(400, 'durationSec must be a positive number.');
  let tests = null;
  if (input.tests && typeof input.tests === 'object') {
    const passed = Number(input.tests.passed) || 0; const failed = Number(input.tests.failed) || 0;
    tests = { passed, failed, total: Number(input.tests.total) || passed + failed };
  }
  const startedAt = input.startedAt && !Number.isNaN(Date.parse(input.startedAt)) ? new Date(input.startedAt).toISOString() : new Date().toISOString();
  return {
    status: st, branch: String(input.branch || 'main').slice(0, 80), commit: String(input.commit || '').slice(0, 40),
    durationSec: duration == null ? null : Math.round(duration), tests, startedAt,
    failureReason: st === 'failed' ? String(input.failureReason || '').slice(0, 300) : '',
    externalId: input.externalId ? String(input.externalId).slice(0, 80) : '', ...defaults,
  };
}

function runStats(runs) {
  const done = runs.filter((r) => r.status !== 'running');
  const ok = done.filter((r) => r.status === 'success').length;
  const failed = done.filter((r) => r.status === 'failed').length;
  const durs = done.filter((r) => r.durationSec != null).map((r) => r.durationSec);
  const sorted = [...runs].sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1));
  const tested = sorted.filter((r) => r.tests);
  return {
    total: done.length, success: ok, failed, successRate: done.length ? ok / done.length : 0,
    avgDurationSec: durs.length ? Math.round(durs.reduce((a, b) => a + b, 0) / durs.length) : null,
    last: sorted[0] || null, lastTests: tested[0] ? tested[0].tests : null,
    recentFailures: sorted.filter((r) => r.status === 'failed').slice(0, 5),
    series: sorted.slice(0, 20).reverse().map((r) => ({ at: r.startedAt, status: r.status, durationSec: r.durationSec })),
  };
}

async function fetchGithubRuns(repoInput, { token, branch } = {}) {
  const repo = String(repoInput || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/$/, '');
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw httpError(400, 'Repository must look like "owner/name" or a github.com URL.');
  const url = new URL(`https://api.github.com/repos/${repo}/actions/runs`);
  url.searchParams.set('per_page', '30');
  if (branch) url.searchParams.set('branch', String(branch).slice(0, 100));
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'CodePulse', 'X-GitHub-Api-Version': '2022-11-28' };
  if (token) headers.Authorization = `Bearer ${token}`;
  let res;
  try { res = await fetch(url, { headers, signal: AbortSignal.timeout(15000) }); }
  catch (e) { throw httpError(502, `Could not reach GitHub (${e.message}).`); }
  if (res.status === 404) throw httpError(404, 'Repository or workflow runs not found. For private repositories provide an access token.');
  if (res.status === 401 || res.status === 403) throw httpError(res.status, 'GitHub refused the request (bad token or rate limit reached).');
  if (!res.ok) throw httpError(502, `GitHub returned ${res.status}.`);
  const data = await res.json();
  return (data.workflow_runs || []).map((r) => {
    const status = r.status !== 'completed' ? 'running' : r.conclusion === 'success' ? 'success' : r.conclusion === 'cancelled' ? 'cancelled' : 'failed';
    const start = Date.parse(r.run_started_at || r.created_at); const end = Date.parse(r.updated_at);
    return {
      status, branch: r.head_branch || 'main', commit: (r.head_sha || '').slice(0, 7), startedAt: new Date(start).toISOString(),
      durationSec: status === 'running' ? null : Math.max(0, Math.round((end - start) / 1000)), tests: null,
      failureReason: status === 'failed' ? `${r.name || 'workflow'} concluded: ${r.conclusion}` : '', externalId: `gh-${r.id}`,
    };
  });
}

module.exports = { normalizeRun, runStats, fetchGithubRuns };
