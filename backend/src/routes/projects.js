'use strict';
const crypto = require('crypto');
const express = require('express');
const db = require('../db');
const config = require('../config');
const { httpError } = require('../middleware/errors');
const { requireAuth } = require('../middleware/auth');
const { uploadFiles } = require('../middleware/upload');
const svc = require('../services/projectService');

const router = express.Router();
router.use(requireAuth);

const toUploads = (req) => (req.files || []).map((f) => ({ name: f.originalname, buffer: f.buffer }));
const cleanName = (v) => String(v || '').trim().replace(/\s+/g, ' ');

async function withLatest(project) {
  const latest = project.latestAnalysisId ? await db.findById('analyses', project.latestAnalysisId) : null;
  const { ciToken, ...pub } = project;
  return { ...pub, latest: latest ? { id: latest.id, createdAt: latest.createdAt, health: latest.health, summary: latest.summary } : null };
}

router.get('/', async (req, res) => {
  const projects = await db.find('projects', { ownerId: req.user.id }, { sort: { updatedAt: -1 } });
  res.json({ projects: await Promise.all(projects.map(withLatest)) });
});

router.post('/', uploadFiles, async (req, res) => {
  const name = cleanName(req.body && req.body.name);
  if (name.length < 2 || name.length > 80) throw httpError(400, 'Project name must be 2–80 characters.');
  if ((await db.count('projects', { ownerId: req.user.id })) >= config.limits.maxProjectsPerUser) throw httpError(400, 'Project limit reached. Delete an old project first.');
  const uploads = toUploads(req);
  if (!uploads.length) throw httpError(400, 'Please upload a ZIP archive or source files to analyse.');
  const now = new Date().toISOString();
  const project = await db.insert('projects', {
    ownerId: req.user.id, name, description: cleanName(req.body && req.body.description).slice(0, 200), language: null, latestAnalysisId: null,
    ciToken: crypto.randomBytes(24).toString('hex'), createdAt: now, updatedAt: now,
  });
  try {
    const analysis = await svc.runAnalysis(project, req.user, uploads);
    await svc.logActivity(req.user.id, project.id, 'project', 'Project created', name);
    res.status(201).json({ project: await withLatest(await db.findById('projects', project.id)), analysis });
  } catch (e) {                                      // don't leave an empty project behind when the upload is unusable
    await db.delete('projects', project.id); svc.removeStorage(project.id);
    throw e;
  }
});

router.get('/:id', async (req, res) => res.json({ project: await withLatest(await svc.getOwnedProject(req)) }));

router.patch('/:id', async (req, res) => {
  const p = await svc.getOwnedProject(req);
  const body = req.body || {};
  if (body.name === undefined && body.description === undefined) throw httpError(400, 'Send a new name and/or description.');
  const patch = { updatedAt: new Date().toISOString() };
  if (body.name !== undefined) { const n = cleanName(body.name); if (n.length < 2 || n.length > 80) throw httpError(400, 'Project name must be 2–80 characters.'); patch.name = n; }
  if (body.description !== undefined) patch.description = cleanName(body.description).slice(0, 200);
  res.json({ project: await withLatest(await db.update('projects', p.id, patch)) });
});

router.delete('/:id', async (req, res) => {
  const p = await svc.getOwnedProject(req);
  for (const col of ['analyses', 'analysisDetails', 'pipelineRuns', 'activities']) await db.deleteWhere(col, { projectId: p.id });
  await db.delete('projects', p.id);
  svc.removeStorage(p.id);
  res.json({ ok: true });
});

router.get('/:id/analyses', async (req, res) => {
  const p = await svc.getOwnedProject(req);
  const list = await db.find('analyses', { projectId: p.id }, { sort: { createdAt: -1 } });
  res.json({ analyses: list.map((a) => ({ id: a.id, createdAt: a.createdAt, health: a.health, summary: a.summary })) });
});

router.post('/:id/analyses', uploadFiles, async (req, res) => {
  const p = await svc.getOwnedProject(req);
  const uploads = toUploads(req);
  if (!uploads.length) throw httpError(400, 'Please upload a ZIP archive or source files to analyse.');
  res.status(201).json({ analysis: await svc.runAnalysis(p, req.user, uploads) });
});

module.exports = router;
