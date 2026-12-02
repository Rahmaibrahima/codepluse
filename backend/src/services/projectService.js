'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('../db');
const config = require('../config');
const { analyzeUploads } = require('./analysis');
const { runStats } = require('./cicd');
const { httpError } = require('../middleware/errors');

async function logActivity(ownerId, projectId, type, title, detail) {
  await db.insert('activities', { ownerId, projectId, type, title, detail, createdAt: new Date().toISOString() });
}

function persistUploads(projectId, analysisId, uploads) {
  const dir = path.join(config.storageDir, projectId, analysisId);
  fs.mkdirSync(dir, { recursive: true });
  const files = [];
  uploads.forEach((u, i) => {
    const safe = `${i}-${path.basename(u.name).replace(/[^\w.\-]/g, '_')}`;
    fs.writeFileSync(path.join(dir, safe), u.buffer);
    files.push({ name: u.name, storedAs: safe, size: u.buffer.length, sha256: crypto.createHash('sha256').update(u.buffer).digest('hex') });
  });
  return { dir: path.relative(config.root, dir), files };
}

function removeStorage(projectId) {
  fs.rmSync(path.join(config.storageDir, projectId), { recursive: true, force: true });
}

/** Analyse an upload and store everything. Throws a 422 with a clear message when nothing can be analysed. */
async function runAnalysis(project, owner, uploads) {
  const runs = await db.find('pipelineRuns', { projectId: project.id });
  const result = analyzeUploads(uploads, runs.length ? runStats(runs) : null);
  const createdAt = new Date().toISOString();
  const analysis = await db.insert('analyses', {
    projectId: project.id, ownerId: owner.id, createdAt, status: 'completed',
    source: { files: uploads.map((u) => ({ name: u.name, size: u.buffer.length })) },
    summary: result.summary, health: result.health,
  });
  const stored = persistUploads(project.id, analysis.id, uploads);
  await db.update('analyses', analysis.id, { source: { ...analysis.source, stored } });
  await db.insert('analysisDetails', { id: analysis.id, projectId: project.id, ownerId: owner.id, ...result.details });
  await db.update('projects', project.id, { latestAnalysisId: analysis.id, language: result.summary.language, languageLabel: result.summary.languageLabel, updatedAt: createdAt });
  await logActivity(owner.id, project.id, 'analysis', 'Analysis completed', `${project.name} · health score ${result.health.overall}`);
  if (result.details.recommendations.length) await logActivity(owner.id, project.id, 'suggestions', 'Suggestions ready', `${project.name} · ${result.details.recommendations.length} refactoring ideas found`);
  await logActivity(owner.id, project.id, 'uml', 'UML diagram generated', `${project.name} · ${result.summary.classes + result.summary.interfaces} classes mapped`);
  return { ...analysis, source: { ...analysis.source, stored }, summary: result.summary, health: result.health };
}

async function getOwnedProject(req) {
  const p = await db.findById('projects', req.params.id);
  if (!p || p.ownerId !== req.user.id) throw httpError(404, 'Project not found.');
  return p;
}
async function getOwnedAnalysis(req) {
  const a = await db.findById('analyses', req.params.id);
  if (!a || a.ownerId !== req.user.id) throw httpError(404, 'Analysis not found.');
  return a;
}

module.exports = { runAnalysis, logActivity, removeStorage, getOwnedProject, getOwnedAnalysis };
