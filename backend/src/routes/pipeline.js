'use strict';
const express = require('express');
const db = require('../db');
const { httpError } = require('../middleware/errors');
const { requireAuth } = require('../middleware/auth');
const svc = require('../services/projectService');
const { normalizeRun, runStats, fetchGithubRuns } = require('../services/cicd');

const router = express.Router();
const webhook = express.Router();

async function save(project, ownerId, run, source) {
  if (run.externalId) {
    const dup = (await db.find('pipelineRuns', { projectId: project.id, externalId: run.externalId }))[0];
    if (dup) return db.update('pipelineRuns', dup.id, { ...run, source });
  }
  return db.insert('pipelineRuns', { projectId: project.id, ownerId, source, ...run });
}

// Public webhook: your CI posts a run using the project's secret token (see the Pipeline screen for a ready-made snippet).
webhook.post('/webhook/:token', async (req, res) => {
  const [project] = await db.find('projects', { ciToken: String(req.params.token) });
  if (!project) throw httpError(401, 'Invalid pipeline token.');
  const run = await save(project, project.ownerId, normalizeRun(req.body || {}), 'webhook');
  await svc.logActivity(project.ownerId, project.id, 'pipeline', run.status === 'success' ? 'Build successful' : `Build ${run.status}`, `${project.name} · ${run.branch}${run.durationSec != null ? ` · ${run.durationSec}s` : ''}`);
  res.status(201).json({ run });
});

router.get('/projects/:id/pipeline', requireAuth, async (req, res) => {
  const p = await svc.getOwnedProject(req);
  const runs = await db.find('pipelineRuns', { projectId: p.id }, { sort: { startedAt: -1 }, limit: 100 });
  const analysis = p.latestAnalysisId ? await db.findById('analyses', p.latestAnalysisId) : null;
  res.json({ runs, stats: runStats(runs), ciConfig: analysis ? analysis.summary.ciConfig || [] : [], token: p.ciToken });
});

router.post('/projects/:id/pipeline', requireAuth, async (req, res) => {
  const p = await svc.getOwnedProject(req);
  const run = await save(p, req.user.id, normalizeRun(req.body || {}), 'manual');
  await svc.logActivity(req.user.id, p.id, 'pipeline', run.status === 'success' ? 'Build successful' : `Build ${run.status}`, `${p.name} · ${run.branch}`);
  res.status(201).json({ run });
});

router.post('/projects/:id/pipeline/import-github', requireAuth, async (req, res) => {
  const p = await svc.getOwnedProject(req);
  const runs = await fetchGithubRuns(req.body && req.body.repo, { token: req.body && req.body.token, branch: req.body && req.body.branch });
  let n = 0;
  for (const r of runs) { await save(p, req.user.id, r, 'github'); n++; }
  if (n) await svc.logActivity(req.user.id, p.id, 'pipeline', 'Pipeline runs imported', `${p.name} · ${n} runs from GitHub Actions`);
  res.json({ imported: n });
});

router.delete('/projects/:id/pipeline/:runId', requireAuth, async (req, res) => {
  const p = await svc.getOwnedProject(req);
  const run = await db.findById('pipelineRuns', req.params.runId);
  if (!run || run.projectId !== p.id) throw httpError(404, 'Run not found.');
  await db.delete('pipelineRuns', run.id);
  res.json({ ok: true });
});

module.exports = { router, webhook };
