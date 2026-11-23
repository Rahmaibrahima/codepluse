import { api } from '../api.js';
import { h, on, pad2, openModal, closeModal, toast, busy, fmtDate, $ } from '../ui.js';
import { refreshProjects, state } from '../common.js';
import { projectRow } from './overview.js';

let query = '';
const rows = () => state.projects.filter((p) => p.name.toLowerCase().includes(query.toLowerCase()) || (p.description || '').toLowerCase().includes(query.toLowerCase()));
const toRow = (p) => ({ id: p.id, name: p.name, description: p.description, language: p.language, languageLabel: p.languageLabel, lastAnalysis: p.latest && p.latest.createdAt, score: p.latest ? p.latest.health.overall : null, status: p.latest ? p.latest.health.status : 'none' });

function list() {
  const r = rows();
  return r.length ? h`<div class="project-table"><div class="table-head"><span>PROJECT NAME</span><span>LANGUAGE</span><span>LAST ANALYSIS</span><span>HEALTH SCORE</span><span>STATUS</span><span></span></div>${r.map((p) => projectRow(toRow(p)))}</div>
    <div class="table-bottom"><span>Showing <strong>${r.length}</strong> of ${state.projects.length} projects</span><span></span></div>`
    : h`<div class="empty"><strong>No project matches “${query}”</strong><p>Try another name.</p></div>`;
}

export async function render({ el, alive }) {
  await refreshProjects(); if (!alive()) return;
  query = '';
  el.innerHTML = h`
  <section class="view-head">
    <div><div class="eyebrow"><span class="eyebrow-line"></span> YOUR WORKSPACE</div><h1>My <span class="gradient-text">projects</span></h1><p class="welcome-copy">Every project you've uploaded, with its latest health score.</p></div>
    <div class="view-actions">${state.projects.length ? h`<input type="search" id="proj-search" data-input="proj-search" placeholder="Search projects…" aria-label="Search projects" style="width:200px">` : ''}<button class="primary-button" data-action="new-project"><span>＋</span> New project <b>↗</b></button></div>
  </section>
  <section class="panel projects-panel" style="margin-top:0">
    <div class="panel-heading projects-heading"><div><p class="section-kicker">ALL PROJECTS</p><h2>Projects <span class="project-total">${pad2(state.projects.length)}</span></h2></div></div>
    <div id="proj-list">${state.projects.length ? list() : h`<div class="empty"><div class="upload-icon">▣</div><strong>No projects yet</strong><p>Upload a ZIP of your source code to create your first project.</p><button class="primary-button" data-action="new-project">＋ New project</button></div>`}</div>
  </section>`.s;
}
on('input', 'proj-search', (input) => { query = input.value; $('#proj-list').innerHTML = list().s; });

export function confirmDelete(project, after) {
  openModal(h`<h2>Delete “${project.name}”?</h2><p class="panel-sub">This permanently removes the project, all its analyses, pipeline runs and stored files. This can't be undone.</p>
    <div class="modal-actions"><button class="btn" data-action="close-modal">Cancel</button><button class="btn danger" id="del-go" data-action="confirm-delete" data-id="${project.id}">Delete project</button></div>`);
  on('click', 'confirm-delete', async (btn) => {
    busy(btn, true, 'Deleting…');
    try { await api.del(`/projects/${btn.dataset.id}`); closeModal(); await refreshProjects(); toast('Project deleted.'); after(); }
    catch (e) { busy(btn, false); toast(e.message, 'error'); }
  });
}
