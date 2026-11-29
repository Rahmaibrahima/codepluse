'use strict';
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const ai = require('../services/ai');

const router = express.Router();

const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

router.get('/stats/overview', requireAuth, async (req, res) => {
  const owner = req.user.id;
  const projects = await db.find('projects', { ownerId: owner });
  const analyses = await db.find('analyses', { ownerId: owner }, { sort: { createdAt: 1 } });
  const byId = new Map(analyses.map((a) => [a.id, a]));
  const nameOf = new Map(projects.map((p) => [p.id, p.name]));
  const analysed = projects.map((p) => byId.get(p.latestAnalysisId)).filter(Boolean);
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);

  const issues = analysed.reduce((a, x) => a + x.summary.smells, 0);
  const high = analysed.reduce((a, x) => a + x.summary.smellsBySeverity.high, 0);
  const healthy = analysed.filter((a) => a.health.status === 'healthy').length;

  // change versus previous analysis of the same projects
  const latestScores = []; const prevScores = [];
  for (const p of projects) {
    const hist = analyses.filter((a) => a.projectId === p.id);
    if (hist.length >= 2) { latestScores.push(hist[hist.length - 1].health.overall); prevScores.push(hist[hist.length - 2].health.overall); }
  }
  const avgHealth = avg(analysed.map((a) => a.health.overall));
  const prevAvg = avg(prevScores); const latestAvg = avg(latestScores);
  const breakdown = analysed.length ? {
    codeQuality: Math.round(avg(analysed.map((a) => a.health.codeQuality))),
    maintainability: Math.round(avg(analysed.map((a) => a.health.maintainability))),
    reliability: Math.round(avg(analysed.map((a) => a.health.reliability))),
  } : null;

  const lastRun = (await db.find('pipelineRuns', { ownerId: owner }, { sort: { startedAt: -1 }, limit: 1 }))[0] || null;
  const recent = [...projects].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));

  res.json({
    totals: {
      projects: projects.length, newThisMonth: projects.filter((p) => new Date(p.createdAt) >= monthStart).length,
      analysed: analysed.length, healthy, issues, highPriority: high,
      avgHealth: avgHealth == null ? null : Math.round(avgHealth),
      deltaPercent: prevAvg && latestAvg != null ? Math.round(((latestAvg - prevAvg) / prevAvg) * 1000) / 10 : null,
    },
    breakdown,
    trend: analyses.slice(-7).map((a) => ({ at: a.createdAt, score: a.health.overall, project: nameOf.get(a.projectId) || '' })),
    recentProjects: await Promise.all(recent.slice(0, 5).map(async (p) => {
      const l = byId.get(p.latestAnalysisId);
      return { id: p.id, name: p.name, description: p.description, language: p.language, languageLabel: p.languageLabel, lastAnalysis: l ? l.createdAt : null, score: l ? l.health.overall : null, status: l ? l.health.status : null };
    })),
    lastRun: lastRun ? { ...lastRun, projectName: nameOf.get(lastRun.projectId) || '' } : null,
  });
});

router.get('/activity', requireAuth, async (req, res) => {
  const limit = Math.min(50, Number(req.query.limit) || 10);
  res.json({ activities: await db.find('activities', { ownerId: req.user.id }, { sort: { createdAt: -1 }, limit }) });
});

router.get('/ai/status', requireAuth, (req, res) => res.json({ enabled: ai.enabled() }));

module.exports = router;
