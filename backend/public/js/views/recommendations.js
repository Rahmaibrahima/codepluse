import { api } from '../api.js';
import { h, on, $, busy, toast, esc } from '../ui.js';
import { refreshProjects, projectPicker, emptyProjects, lastProject } from '../common.js';
import { codeBlock } from './analysis.js';

const R = { analysisId: null, projectId: null, recs: [], smells: new Map(), severity: '', type: '', open: new Set(), ai: new Map() };

const aiBlock = (r) => h`<h4>${r.source === 'ai' ? 'AI explanation' : 'Detailed explanation'}</h4><p style="margin:0">${r.explanation}</p>
  ${r.steps && r.steps.length ? h`<h4>Steps</h4><ol>${r.steps.map((s) => h`<li>${s}</li>`)}</ol>` : ''}
  ${r.example ? h`<h4>Improved version</h4><pre class="code">${r.example}</pre>` : ''}
  ${r.caveats && r.caveats.length ? h`<h4>Watch out for</h4><ul>${r.caveats.map((s) => h`<li>${s}</li>`)}</ul>` : ''}
  <p class="ai-note"><span class="tag ${r.source === 'ai' ? 'ai' : ''}">${r.source === 'ai' ? 'Claude' : 'Built-in'}</span> ${r.aiError ? `AI unavailable (${r.aiError}); showing built-in advice.` : r.source === 'offline' ? 'Set ANTHROPIC_API_KEY on the server to get explanations tailored to your exact code.' : 'Generated from your code snippet. Review before applying.'}</p>`;

function card(r) {
  const open = R.open.has(r.id); const s = R.smells.get(r.id);
  return h`<div class="issue" id="rec-${r.id}">
    <div class="issue-head"><span class="sev ${r.severity}">${r.severity}</span>
      <div><div class="issue-title">${r.title}</div><div class="issue-meta"><span class="path">${r.file}:${r.line}</span> · ${r.typeTitle} · effort <strong>${r.effort}</strong> · priority ${r.priority}</div></div>
      <button class="btn small" data-action="toggle-rec" data-id="${r.id}">${open ? 'Hide' : 'How to fix'}</button></div>
    ${open ? h`<div class="issue-body">
      <h4>What's wrong</h4><p style="margin:0">${r.explanation}</p>
      <h4>Why it matters</h4><p style="margin:0">${r.why}</p>
      <h4>Techniques</h4><div class="chips">${r.techniques.map((t) => h`<span class="tag">${t}</span>`)}</div>
      <h4>How to fix it</h4><ol>${r.steps.map((x) => h`<li>${x}</li>`)}</ol>
      ${s ? h`<h4>Your code</h4>${codeBlock(s.snippet)}` : ''}
      <h4>Example</h4><div class="grid-2" style="gap:10px"><div><span class="muted" style="font-size:9px">BEFORE</span><pre class="code">${r.example.before}</pre></div><div><span class="muted" style="font-size:9px">AFTER</span><pre class="code">${r.example.after}</pre></div></div>
      <div class="row" style="margin-top:14px"><button class="btn small" data-action="ai-refactor" data-id="${r.id}">✦ Explain for my code</button></div>
      <div id="ai-${r.id}">${R.ai.has(r.id) ? aiBlock(R.ai.get(r.id)) : ''}</div></div>` : ''}</div>`;
}

function list() {
  const items = R.recs.filter((r) => (!R.severity || r.severity === R.severity) && (!R.type || r.type === R.type));
  return items.length ? h`${items.slice(0, 80).map(card)}${items.length > 80 ? h`<p class="muted" style="font-size:10px">Showing the top 80 of ${items.length}. Narrow the filters to see others.</p>` : ''}`
    : h`<div class="empty"><strong>${R.recs.length ? 'No suggestions match these filters' : 'Nothing to fix'}</strong><p>${R.recs.length ? 'Try another severity or type.' : 'No code smells were detected in the latest analysis.'}</p></div>`;
}
const filters = () => {
  const types = [...new Map(R.recs.map((r) => [r.type, r.typeTitle])).entries()];
  return h`<div class="chips">${[['', 'All'], ['high', 'High'], ['medium', 'Medium'], ['low', 'Low']].map(([v, l]) => h`<button class="chip ${R.severity === v ? 'on' : ''}" data-action="rec-sev" data-v="${v}">${l} <span class="mono">${R.recs.filter((r) => !v || r.severity === v).length}</span></button>`)}
    <select data-change="rec-type" style="width:200px;min-height:30px" aria-label="Issue type"><option value="">All issue types</option>${types.map(([k, t]) => h`<option value="${k}" ${R.type === k ? 'selected' : ''}>${t}</option>`)}</select></div>`;
};

export async function render({ el, id, query, alive }) {
  const projects = await refreshProjects(); if (!alive()) return;
  if (!projects.length) { el.innerHTML = emptyProjects('get refactoring recommendations').s; return; }
  const project = projects.find((p) => p.id === id);
  if (!project) { location.replace('#/recommendations'); return; }
  lastProject.id = project.id;
  if (!project.latest) { el.innerHTML = h`<section class="view-head"><h1>${project.name}</h1></section><section class="panel"><div class="empty"><strong>No analysis yet</strong></div></section>`.s; return; }
  const [recs, smells] = await Promise.all([api.get(`/analyses/${project.latest.id}/recommendations`), api.get(`/analyses/${project.latest.id}/smells`)]);
  if (!alive()) return;
  Object.assign(R, { analysisId: project.latest.id, projectId: project.id, recs: recs.recommendations, smells: new Map(smells.smells.map((s) => [s.id, s])), severity: '', type: '', open: new Set(), ai: new Map() });
  const focus = query && query.get('issue'); if (focus) R.open.add(focus);
  el.innerHTML = h`
  <section class="view-head">
    <div><div class="eyebrow"><span class="eyebrow-line"></span> REFACTORING</div><h1>Make it <span class="gradient-text">better.</span></h1><p class="welcome-copy">Every detected issue, explained and ranked by what to fix first.</p></div>
    <div class="view-actions">${projectPicker(project.id, 'recommendations')}</div>
  </section>
  <section class="panel"><div class="panel-heading"><div><p class="section-kicker">PRIORITISED</p><h2>${recs.total} suggestion${recs.total === 1 ? '' : 's'} for ${project.name}</h2></div></div>
    <div style="margin:14px 0 4px" id="rec-filters">${filters()}</div><div id="rec-list">${list()}</div></section>`.s;
  if (focus) { const t = document.getElementById(`rec-${focus}`); if (t) t.scrollIntoView({ block: 'center' }); }
}

const refresh = () => { $('#rec-filters').innerHTML = filters().s; $('#rec-list').innerHTML = list().s; };
on('click', 'rec-sev', (b) => { R.severity = b.dataset.v; refresh(); });
on('change', 'rec-type', (s) => { R.type = s.value; refresh(); });
on('click', 'toggle-rec', (b) => { const id = b.dataset.id; if (R.open.has(id)) R.open.delete(id); else R.open.add(id); $('#rec-list').innerHTML = list().s; });
on('click', 'ai-refactor', async (b) => {
  busy(b, true, 'Thinking…');
  try { const r = await api.post(`/analyses/${R.analysisId}/ai/refactor`, { smellId: b.dataset.id }); R.ai.set(b.dataset.id, r); $(`#ai-${b.dataset.id}`).innerHTML = aiBlock(r).s; }
  catch (e) { toast(e.message, 'error'); }
  busy(b, false);
});
