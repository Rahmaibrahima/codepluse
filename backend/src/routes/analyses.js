'use strict';
const express = require('express');
const db = require('../db');
const { httpError } = require('../middleware/errors');
const { requireAuth } = require('../middleware/auth');
const svc = require('../services/projectService');
const ai = require('../services/ai');
const { toMermaid, toPlantUml } = require('../services/analysis/uml');
const { renderReportHtml } = require('../services/report');
const { SMELL_TITLES } = require('../services/analysis/recommendations');

const router = express.Router();
router.use(requireAuth);

async function load(req) {
  const analysis = await svc.getOwnedAnalysis(req);
  const details = await db.findById('analysisDetails', analysis.id);
  if (!details) throw httpError(404, 'Analysis details are missing.');
  return { analysis, details };
}
const flag = (v) => v === '1' || v === 'true';

router.get('/:id', async (req, res) => {
  const { analysis, details } = await load(req);
  const project = await db.findById('projects', analysis.projectId);
  const m = details.metrics;
  res.json({
    analysis, project: { id: project.id, name: project.name },
    metrics: { ...m, fileMetrics: undefined, classMetrics: undefined }, files: m.fileMetrics, patterns: details.patterns,
    warnings: details.warnings, skipped: details.skipped, smellTitles: SMELL_TITLES,
  });
});

router.get('/:id/smells', async (req, res) => {
  const { details } = await load(req);
  let list = details.smells;
  if (req.query.severity) list = list.filter((s) => s.severity === req.query.severity);
  if (req.query.type) list = list.filter((s) => s.type === req.query.type);
  if (req.query.file) list = list.filter((s) => s.file === req.query.file);
  res.json({ total: list.length, smells: list.slice(0, 500), titles: SMELL_TITLES });
});

router.get('/:id/recommendations', async (req, res) => {
  const { details } = await load(req);
  let list = details.recommendations;
  if (req.query.severity) list = list.filter((r) => r.severity === req.query.severity);
  if (req.query.type) list = list.filter((r) => r.type === req.query.type);
  res.json({ total: list.length, recommendations: list.slice(0, 300) });
});

router.get('/:id/uml', async (req, res) => {
  const { analysis, details } = await load(req);
  const opts = { hideExternal: flag(req.query.hideExternal), hideMembers: flag(req.query.hideMembers), hideAccessors: flag(req.query.hideAccessors), hideDependencies: flag(req.query.hideDependencies) };
  const project = await db.findById('projects', analysis.projectId);
  const fname = project.name.replace(/[^\w-]+/g, '_');
  if (req.query.format === 'mermaid') { res.type('text/plain').set('Content-Disposition', `attachment; filename="${fname}.mmd"`).send(toMermaid(details.uml, opts)); return; }
  if (req.query.format === 'plantuml') { res.type('text/plain').set('Content-Disposition', `attachment; filename="${fname}.puml"`).send(toPlantUml(details.uml, opts)); return; }
  res.json({ uml: details.uml, patterns: details.patterns });
});

router.get('/:id/report', async (req, res) => {
  const { analysis, details } = await load(req);
  const project = await db.findById('projects', analysis.projectId);
  const base = project.name.replace(/[^\w-]+/g, '_');
  if (req.query.format === 'json') { res.set('Content-Disposition', `attachment; filename="${base}-report.json"`).json({ project: { name: project.name }, analysis, ...details }); return; }
  res.type('html').set('Content-Disposition', `attachment; filename="${base}-report.html"`).send(renderReportHtml(project, analysis, details));
});

// ---------------- AI ----------------
router.post('/:id/ai/review', async (req, res) => {
  const { analysis, details } = await load(req);
  res.json(await ai.review(analysis, details));
});

router.post('/:id/ai/refactor', async (req, res) => {
  const { details } = await load(req);
  const smell = details.smells.find((s) => s.id === (req.body && req.body.smellId));
  if (!smell) throw httpError(404, 'Issue not found in this analysis.');
  const rec = details.recommendations.find((r) => r.id === smell.id);
  res.json(await ai.refactor(rec, smell));
});

router.post('/:id/ai/uml', async (req, res) => {
  const { details } = await load(req);
  const prompt = String((req.body && req.body.prompt) || '').trim();
  if (!prompt) throw httpError(400, 'Describe what you want to see in the diagram.');
  res.json(await ai.umlView(prompt, details.uml));
});

module.exports = router;
