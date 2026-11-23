import { api } from './api.js';
import { h, raw, on, openModal, closeModal, toast, busy, $, esc, pad2 } from './ui.js';

export const state = { user: null, projects: [], maxUploadMb: 25 };

export async function refreshProjects() {
  const { projects } = await api.get('/projects');
  state.projects = projects;
  const c = $('#nav-count'); if (c) c.textContent = pad2(projects.length);
  return projects;
}

export const lastProject = {
  get id() { return sessionStorage.getItem('codepulse.project'); },
  set id(v) { if (v) sessionStorage.setItem('codepulse.project', v); },
};

export function projectPicker(currentId, route) {
  return h`<select class="picker" data-change="pick-project" data-route="${route}" aria-label="Project">${state.projects.map((p) => h`<option value="${p.id}" ${p.id === currentId ? raw('selected') : ''}>${p.name}</option>`)}</select>`;
}
on('change', 'pick-project', (el) => { location.hash = `#/${el.dataset.route}/${el.value}`; });

export const emptyProjects = (what = 'see results here') => h`<section class="panel"><div class="empty"><div class="upload-icon">↑</div><strong>No projects yet</strong><p>Upload a ZIP of your source code (or a few files) and CodePulse will analyse it. Once you do, you can ${what}.</p><button class="primary-button" data-action="new-project">＋ New project</button></div></section>`;

// ---------- score visuals ----------
export const scoreColor = (s) => (s >= 80 ? 'var(--mint)' : s >= 60 ? 'var(--amber)' : '#ff718f');
export const ringBg = (s) => (s == null ? '' : `conic-gradient(from -90deg, ${scoreColor(s)} 0 ${s}%, #ffffff13 ${s}% 100%)`);
export const trackClass = (s) => (s >= 80 ? '' : s >= 60 ? 'warning-track' : 'danger-track');

/** Smooth SVG area chart (viewBox 650x150, y-axis 25..100 like the original design). */
export function healthChart(points) {
  if (!points.length) return h`<div class="chart-empty">Health trend appears after your first analysis.</div>`;
  const W = 650; const Hh = 150;
  const y = (v) => Math.max(2, Math.min(Hh - 2, ((100 - v) / 75) * Hh));
  const xs = points.map((_, i) => (points.length === 1 ? W / 2 : (i / (points.length - 1)) * W));
  const ys = points.map((p) => y(p.score));
  let d = `M${xs[0]} ${ys[0]}`;
  for (let i = 1; i < points.length; i++) { const cx = (xs[i - 1] + xs[i]) / 2; d += ` C${cx} ${ys[i - 1]} ${cx} ${ys[i]} ${xs[i]} ${ys[i]}`; }
  const last = points.length - 1;
  const labels = points.length <= 5 ? points : [0, 1, 2, 3, 4].map((k) => points[Math.round((k / 4) * last)]);
  const lbl = (p) => new Date(p.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toUpperCase();
  return h`<svg viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none" role="img" aria-label="Health score trend over the last ${points.length} analyses">
      <defs><linearGradient id="areaFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="#9365ff" stop-opacity=".30"/><stop offset="100%" stop-color="#9365ff" stop-opacity="0"/></linearGradient></defs>
      ${points.length > 1 ? raw(`<path class="chart-fill" d="${d} L${xs[last]} ${Hh} L${xs[0]} ${Hh}Z"/><path class="chart-line" d="${d}"/>`) : ''}
      <circle cx="${xs[last]}" cy="${ys[last]}" r="5" class="chart-point"/>
    </svg><div class="chart-x">${labels.map((p) => h`<span>${lbl(p)}</span>`)}</div>`;
}

// ---------- upload modal (new project / new version) ----------
const SRC_EXT = /\.(zip|js|mjs|cjs|java|cs|py|cpp|cc|cxx|hpp|hh|hxx|h|c|ya?ml)$/i;
const SKIP_DIRS = /(^|\/)(node_modules|\.git|dist|build|out|bin|obj|target|venv|\.venv|__pycache__|\.idea|\.vscode|vendor|coverage)\//i;
let picked = [];

function pickedSummary() {
  if (!picked.length) return '';
  const size = picked.reduce((a, f) => a + f.file.size, 0);
  const over = size > state.maxUploadMb * 1024 * 1024;
  return h`<ul class="file-list">${picked.slice(0, 40).map((f) => h`<li>${f.name}</li>`)}${picked.length > 40 ? h`<li>… and ${picked.length - 40} more</li>` : ''}</ul>
    <p class="${over ? 'form-error' : 'muted'}" style="margin:8px 0 0;font-size:10px">${picked.length} file${picked.length > 1 ? 's' : ''} · ${(size / 1048576).toFixed(2)} MB${over ? ` — over the ${state.maxUploadMb} MB limit, please upload a smaller ZIP` : ''} · <a href="#" data-action="clear-picked">Clear selection</a></p>`;
}
function addFiles(list, folder) {
  for (const f of list) {
    const name = folder && f.webkitRelativePath ? f.webkitRelativePath : f.name;
    if (!SRC_EXT.test(name) && name.split('/').pop() !== 'Jenkinsfile') continue;
    if (SKIP_DIRS.test(name)) continue;
    picked.push({ file: f, name });
  }
  const box = $('#picked'); if (box) box.innerHTML = pickedSummary().s || '';
}

export function openUpload({ projectId = null, title, cta } = {}) {
  picked = [];
  const isNew = !projectId;
  openModal(h`<form data-submit="upload-submit" data-project="${projectId || ''}" novalidate>
    <h2>${title || (isNew ? 'New project' : 'Upload a new version')}</h2>
    <p class="panel-sub" style="margin-bottom:16px">${isNew ? 'Name your project and upload the source code to analyse.' : 'Upload the latest version to see how your health score changes.'}</p>
    <div class="form-error" id="up-error" hidden></div>
    ${isNew ? h`<label class="field"><span>Project name</span><input type="text" name="name" maxlength="80" required placeholder="e.g. Library Management System" autocomplete="off"></label>
    <label class="field"><span>Description <small>(optional)</small></span><input type="text" name="description" maxlength="200" placeholder="What does it do?" autocomplete="off"></label>` : ''}
    <div class="field"><span>Source code</span>
      <div class="dropzone" id="dropzone" tabindex="0" role="button" aria-label="Choose files to upload">
        <div class="upload-icon">↑</div><strong>Drop a ZIP or source files here</strong>
        <span>or click to browse · JavaScript, Java, C#, C/C++, Python</span>
      </div>
      <input type="file" id="file-input" multiple accept=".zip,.js,.mjs,.cjs,.java,.cs,.py,.cpp,.cc,.cxx,.hpp,.hh,.hxx,.h,.c,.yml,.yaml" hidden>
      <input type="file" id="folder-input" webkitdirectory hidden>
      <div class="row" style="margin-top:8px"><button type="button" class="btn small" data-action="pick-folder">Choose a folder instead</button></div>
      <div id="picked"></div>
    </div>
    <div class="modal-actions"><button type="button" class="btn" data-action="close-modal">Cancel</button><button type="submit" class="primary-button" id="up-go">${cta || (isNew ? 'Create & analyse' : 'Analyse')}</button></div>
  </form>`);
  const dz = $('#dropzone'); const fi = $('#file-input'); const fo = $('#folder-input');
  dz.addEventListener('click', () => fi.click());
  dz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fi.click(); } });
  fi.addEventListener('change', () => { addFiles(fi.files, false); fi.value = ''; });
  fo.addEventListener('change', () => { addFiles(fo.files, true); fo.value = ''; });
  ['dragenter', 'dragover'].forEach((t) => dz.addEventListener(t, (e) => { e.preventDefault(); dz.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((t) => dz.addEventListener(t, (e) => { e.preventDefault(); dz.classList.remove('over'); }));
  dz.addEventListener('drop', (e) => addFiles([...e.dataTransfer.files], false));
}
on('click', 'clear-picked', () => { picked = []; $('#picked').innerHTML = ''; });
on('click', 'pick-folder', () => $('#folder-input').click());
on('click', 'new-project', () => openUpload());
on('click', 'close-modal', closeModal);

on('submit', 'upload-submit', async (form) => {
  const err = $('#up-error'); const btn = $('#up-go');
  const fail = (m) => { err.textContent = m; err.hidden = false; };
  err.hidden = true;
  const projectId = form.dataset.project;
  const name = form.elements.name ? form.elements.name.value.trim() : null;
  if (form.elements.name && name.length < 2) return fail('Please give the project a name (at least 2 characters).');
  if (!picked.length) return fail('Please choose a ZIP archive or at least one source file.');
  if (picked.reduce((a, f) => a + f.file.size, 0) > state.maxUploadMb * 1048576) return fail(`The selection is larger than ${state.maxUploadMb} MB.`);
  const fd = new FormData();
  if (name !== null) { fd.append('name', name); fd.append('description', form.elements.description.value.trim()); }
  for (const f of picked) fd.append('files', f.file, f.name);
  busy(btn, true, 'Analysing…');
  try {
    const res = projectId ? await api.upload(`/projects/${projectId}/analyses`, fd) : await api.upload('/projects', fd);
    const id = projectId || res.project.id;
    closeModal(); await refreshProjects();
    toast(projectId ? 'New analysis completed.' : 'Project created and analysed.');
    if (location.hash === `#/analysis/${id}`) window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = `#/analysis/${id}`;
  } catch (e) { busy(btn, false); fail(e.message); }
});
