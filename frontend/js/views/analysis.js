import { api, download } from '../api.js';
import { h, raw, on, $, $$, fmtDate, num, busy, toast, statusPill, healthLabel, openModal, closeModal } from '../ui.js';
import { state, refreshProjects, projectPicker, emptyProjects, lastProject, ringBg, scoreColor, healthChart, openUpload } from '../common.js';
import { confirmDelete } from './projects.js';

const S = { analysisId: null, projectId: null, severity: '', smells: [], titles: {}, open: new Set() };
const LANG_COLORS = ['#a77aff', '#5c9dff', '#48e0b2', '#ffbd69', '#ff718f', '#8a8da8'];

export const codeBlock = (snip) => {
  const lines = (snip.code || '').split('\n');
  return h`<pre class="code">${lines.map((l, i) => h`<span class="ln">${snip.startLine + i}</span>${l}\n`)}</pre>`;
};

function bars(items, max) {
  const m = max || Math.max(1, ...items.map((i) => i.value));
  return items.map((i) => h`<div class="bar-row"><span>${i.label}</span><div class="bar"><i style="width:${Math.round((i.value / m) * 100)}%${i.color ? `;background:${i.color}` : ''}"></i></div><strong>${i.value}</strong></div>`);
}

const issueRow = (s) => h`<div class="issue" data-id="${s.id}">
  <div class="issue-head"><span class="sev ${s.severity}">${s.severity}</span>
    <div><div class="issue-title">${S.titles[s.type] || s.type} · <span class="mono">${s.entity}</span></div>
    <div class="issue-meta"><span class="path">${s.file}:${s.line}</span> · ${s.value} <span class="muted">(limit ${s.threshold})</span></div></div>
    <button class="btn small" data-action="toggle-issue" data-id="${s.id}">${S.open.has(s.id) ? 'Hide code' : 'Show code'}</button>
    <a class="btn small" href="#/recommendations/${S.projectId}?issue=${s.id}">How to fix</a></div>
  ${S.open.has(s.id) ? h`<div class="issue-body">${codeBlock(s.snippet)}${s.others && s.others.length ? h`<p class="muted" style="margin:8px 0 0">Also found in: ${s.others.map((o) => `${o.file}:${o.line}`).join(', ')}</p>` : ''}</div>` : ''}
</div>`;

function issuesPanel() {
  const list = S.severity ? S.smells.filter((s) => s.severity === S.severity) : S.smells;
  return h`<div class="chips" style="margin:14px 0 6px">${[['', 'All'], ['high', 'High'], ['medium', 'Medium'], ['low', 'Low']].map(([v, l]) => h`<button class="chip ${S.severity === v ? 'on' : ''}" data-action="sev-filter" data-v="${v}">${l} <span class="mono">${v ? S.smells.filter((s) => s.severity === v).length : S.smells.length}</span></button>`)}</div>
    ${list.length ? list.slice(0, 60).map(issueRow) : h`<div class="empty"><strong>${S.smells.length ? 'No issues with this severity' : 'No issues detected'}</strong><p>${S.smells.length ? 'Pick another filter.' : 'Nice. Nothing in this project crosses the quality thresholds.'}</p></div>`}
    ${list.length > 60 ? h`<p class="muted" style="font-size:10px">Showing the first 60 of ${list.length} issues. See Recommendations for the full prioritised list.</p>` : ''}`;
}

export async function render({ el, id, alive }) {
  const projects = await refreshProjects(); if (!alive()) return;
  if (!projects.length) { el.innerHTML = emptyProjects('review code quality metrics and smells').s; return; }
  const project = projects.find((p) => p.id === id);
  if (!project) { location.replace('#/analysis'); return; }
  lastProject.id = project.id; S.projectId = project.id;
  if (!project.latest) { el.innerHTML = h`<section class="view-head"><h1>${project.name}</h1></section><section class="panel"><div class="empty"><strong>No analysis yet</strong><button class="primary-button" data-action="new-version" data-id="${project.id}">Upload code</button></div></section>`.s; return; }

  const [data, smellRes, hist] = await Promise.all([
    api.get(`/analyses/${project.latest.id}`), api.get(`/analyses/${project.latest.id}/smells`), api.get(`/projects/${project.id}/analyses`),
  ]);
  if (!alive()) return;
  S.analysisId = data.analysis.id; S.smells = smellRes.smells; S.titles = data.smellTitles; S.severity = ''; S.open = new Set();
  const a = data.analysis; const m = data.metrics; const hl = a.health;
  const trend = hist.analyses.slice().reverse().slice(-7).map((x) => ({ at: x.createdAt, score: x.health.overall }));
  let acc = 0;
  const gradient = m.languages.map((l, i) => { const from = acc; acc += l.percent; return `${LANG_COLORS[i % 6]} ${from}% ${acc}%`; }).join(', ');
  const sev = m.smellsBySeverity;
  const types = Object.entries(m.smellsByType).sort((x, y) => y[1] - x[1]).map(([k, v]) => ({ label: data.smellTitles[k] || k, value: v }));

  el.innerHTML = h`
  <section class="view-head">
    <div><div class="eyebrow"><span class="eyebrow-line"></span> CODE ANALYSIS · ${fmtDate(a.createdAt)}</div><h1>${project.name}</h1><p class="welcome-copy">${project.description || 'Metrics, code smells and structure for this project.'}</p></div>
    <div class="view-actions">${projectPicker(project.id, 'analysis')}
      <button class="btn" data-action="new-version" data-id="${project.id}">↑ Upload new version</button>
      <button class="btn" data-action="download-report" data-id="${a.id}">⤓ Report</button>
      <button class="btn" data-action="edit-project" data-id="${project.id}">✎ Edit</button>
      <button class="btn danger" data-action="delete-project" data-id="${project.id}">Delete</button></div>
  </section>

  <section class="grid-2">
    <article class="panel">
      <div class="panel-heading"><div><p class="section-kicker">PROJECT HEALTH</p><h2>${healthLabel(hl.overall)}</h2></div>${statusPill(hl.status)}</div>
      <div class="health-overview" style="padding-bottom:6px">
        <div class="large-ring" style="background:conic-gradient(from -90deg, #a77aff 0 ${hl.overall * 0.4}%, #4c8bff ${hl.overall * 0.4}% ${hl.overall * 0.75}%, ${scoreColor(hl.overall)} ${hl.overall * 0.75}% ${hl.overall}%, #ffffff12 ${hl.overall}% 100%)"><div><strong>${hl.overall}<span>/100</span></strong><small>HEALTH SCORE</small></div></div>
        <div class="health-breakdown">${[['Code quality', 'purple', '', hl.codeQuality], ['Maintainability', 'blue', 'blue-bar', hl.maintainability], ['Reliability', 'mint', 'mint-bar', hl.reliability]].map(([l, d, b, v]) => h`
          <div class="breakdown-row"><span><i class="dot dot-${d}"></i> ${l}</span><strong>${v}<span>/100</span></strong></div><div class="breakdown-bar ${b}"><i style="width:${v}%"></i></div>`)}</div>
      </div>
    </article>
    <article class="panel">
      <div class="panel-heading"><div><p class="section-kicker">HISTORY</p><h2>Health trend</h2></div><span class="chart-period">${hist.analyses.length} analys${hist.analyses.length === 1 ? 'is' : 'es'}</span></div>
      <div class="chart" style="height:170px"><div class="chart-y"><span>100</span><span>75</span><span>50</span><span>25</span></div><div class="chart-plot"><div class="grid-line line-1"></div><div class="grid-line line-2"></div><div class="grid-line line-3"></div><div class="grid-line line-4"></div>${healthChart(trend)}</div></div>
    </article>
  </section>

  <section class="grid-4" style="margin-top:14px">
    ${[['Source files', num(m.files), `${m.testFiles} test file${m.testFiles === 1 ? '' : 's'}`, '▣', 'purple'], ['Lines of code', num(m.lines.code), `${num(m.lines.comment)} comment · ${num(m.lines.blank)} blank`, '≡', 'blue'],
      ['Classes', `${m.classes}`, `${m.interfaces} interfaces · ${m.enums} enums`, '◇', 'mint'], ['Methods', num(m.methods), `${m.functions} standalone functions`, 'ƒ', 'purple'],
      ['Avg complexity', m.avgComplexity, `max ${m.maxComplexity} · avg ${m.avgMethodLoc} lines/method`, '⌁', 'amber'], ['Duplication', `${m.duplication.percent}%`, `${num(m.duplication.duplicatedLines)} duplicated lines`, '⧉', 'blue'],
      ['Issues', num(a.summary.smells), `${sev.high} high · ${sev.medium} medium · ${sev.low} low`, '!', 'amber'], ['Comments', `${m.commentRatio}%`, 'of non-blank lines', '✎', 'mint']]
      .map(([t, v, f, i, c]) => h`<article class="stat-card"><div class="stat-top"><span>${t}</span><span class="stat-icon ${c}">${i}</span></div><div class="stat-value">${v}</div><div class="stat-foot"><span>${f}</span></div></article>`)}
  </section>

  <section class="grid-2" style="margin-top:14px">
    <article class="panel"><div class="panel-heading"><div><p class="section-kicker">COMPOSITION</p><h2>Languages</h2></div></div>
      <div class="stacked">${m.languages.map((l, i) => h`<i style="width:${l.percent}%;background:${LANG_COLORS[i % 6]}"></i>`)}</div>
      <div class="legend">${m.languages.map((l, i) => h`<span><i class="dot" style="background:${LANG_COLORS[i % 6]}"></i>${l.label} · ${l.files} file${l.files === 1 ? '' : 's'} · ${num(l.loc)} lines (${l.percent}%)</span>`)}</div>
      <div class="panel-heading" style="margin-top:22px"><div><p class="section-kicker">METHOD COMPLEXITY</p><h2>Cyclomatic complexity distribution</h2></div></div>
      <div style="margin-top:14px">${bars(m.complexityDistribution.map((d, i) => ({ label: d.label, value: d.count, color: ['#48e0b2', '#5c9dff', '#ffbd69', '#ff718f'][i] })))}</div>
    </article>
    <article class="panel"><div class="panel-heading"><div><p class="section-kicker">CODE SMELLS</p><h2>Issues by type</h2></div></div>
      <div style="margin-top:14px">${types.length ? bars(types) : h`<div class="empty"><strong>No code smells</strong><p>Nothing crosses the quality thresholds.</p></div>`}</div>
    </article>
  </section>

  <section class="grid-2" style="margin-top:14px">
    <article class="panel"><div class="panel-heading"><div><p class="section-kicker">HOTSPOTS</p><h2>Most complex methods</h2></div></div>
      <div class="table-wrap" style="margin-top:12px">${m.topMethods.length ? h`<table class="table"><thead><tr><th>METHOD</th><th class="num">CC</th><th class="num">LOC</th><th class="num">NEST</th></tr></thead><tbody>${m.topMethods.map((x) => h`<tr><td><div class="mono" style="color:#eceaf9">${x.name}</div><div class="path">${x.file}:${x.line}</div></td><td class="num">${x.complexity}</td><td class="num">${x.loc}</td><td class="num">${x.nesting}</td></tr>`)}</tbody></table>` : h`<p class="muted">No methods with bodies were found.</p>`}</div></article>
    <article class="panel"><div class="panel-heading"><div><p class="section-kicker">DESIGN METRICS</p><h2>Largest classes</h2></div></div>
      <div class="table-wrap" style="margin-top:12px">${m.topClasses.length ? h`<table class="table"><thead><tr><th>CLASS</th><th class="num">METH</th><th class="num">WMC</th><th class="num">DIT</th><th class="num">CPL</th></tr></thead><tbody>${m.topClasses.map((c) => h`<tr><td><div class="mono" style="color:#eceaf9">${c.name}</div><div class="path">${c.file}:${c.line}</div></td><td class="num">${c.methods}</td><td class="num">${c.wmc}</td><td class="num">${c.dit}</td><td class="num">${c.coupling}</td></tr>`)}</tbody></table><p class="ai-note">WMC = summed complexity · DIT = inheritance depth · CPL = coupled classes</p>` : h`<p class="muted">No classes found. This project may be function-based.</p>`}</div></article>
  </section>

  <section class="panel" style="margin-top:14px"><div class="panel-heading"><div><p class="section-kicker">FILES</p><h2>File hotspots</h2></div></div>
    <div class="table-wrap" style="margin-top:12px"><table class="table"><thead><tr><th>FILE</th><th>LANG</th><th class="num">LINES</th><th class="num">CLASSES</th><th class="num">METHODS</th><th class="num">MAX CC</th><th class="num">ISSUES</th></tr></thead>
    <tbody>${data.files.slice(0, 15).map((f) => h`<tr><td class="path">${f.path}${f.isTest ? h` <span class="tag">test</span>` : ''}${f.parseError ? h` <span class="sev medium">parse issue</span>` : ''}</td><td>${f.language}</td><td class="num">${f.loc.code}</td><td class="num">${f.classes}</td><td class="num">${f.methods}</td><td class="num">${f.maxComplexity}</td><td class="num">${f.smells}</td></tr>`)}</tbody></table></div>
    ${data.files.length > 15 ? h`<p class="muted" style="font-size:10px">Top 15 of ${data.files.length} files.</p>` : ''}</section>

  <section class="panel" style="margin-top:14px"><div class="panel-heading"><div><p class="section-kicker">CODE SMELLS</p><h2>Detected issues</h2></div><a class="text-link" href="#/recommendations/${project.id}">Fix suggestions <span>↗</span></a></div><div id="issues">${issuesPanel()}</div></section>

  <section class="grid-2" style="margin-top:14px">
    <article class="panel"><div class="panel-heading"><div><p class="section-kicker">ARCHITECTURE</p><h2>Design patterns</h2></div><a class="text-link" href="#/uml/${project.id}">Open UML studio <span>↗</span></a></div>
      <div style="margin-top:8px">${data.patterns.length ? data.patterns.map((p) => h`<div class="pattern"><strong>${p.name} <span class="tag">${p.confidence}</span></strong>${p.classes.join(' → ')} · ${p.evidence}</div>`) : h`<div class="empty" style="padding:22px 0"><p>No well-known design patterns were recognised.</p></div>`}</div></article>
    <article class="panel"><div class="panel-heading"><div><p class="section-kicker">AI ASSISTANT</p><h2>Project review</h2></div><button class="btn small" data-action="ai-review" data-id="${a.id}">✦ Generate review</button></div>
      <div id="ai-review"><p class="panel-sub" style="margin-top:14px">Get a plain-language summary of strengths, risks and what to fix first.</p></div></article>
  </section>

  ${(data.warnings.length || (a.summary.ciConfig || []).length || data.skipped.length) ? h`<section class="panel" style="margin-top:14px"><div class="panel-heading"><div><p class="section-kicker">UPLOAD NOTES</p><h2>What was (and wasn't) analysed</h2></div></div>
    ${(a.summary.ciConfig || []).length ? h`<p class="panel-sub" style="margin-top:10px">Pipeline configuration found: ${a.summary.ciConfig.map((c) => `${c.provider} (${c.path})`).join(', ')}.</p>` : ''}
    ${data.warnings.length ? h`<h4 style="margin:14px 0 4px;font-size:11px;color:#ffc477">Files that could not be fully analysed</h4><ul class="insight-list">${data.warnings.slice(0, 20).map((w) => h`<li><span class="path">${w.path}</span>: ${w.message}</li>`)}</ul>` : ''}
    ${data.skipped.length ? h`<h4 style="margin:14px 0 4px;font-size:11px;color:#a9a9c0">Skipped (${data.skipped.length})</h4><p class="muted" style="font-size:10px">${data.skipped.slice(0, 12).map((s) => `${s.path} (${s.reason})`).join(' · ')}${data.skipped.length > 12 ? ' …' : ''}</p>` : ''}</section>` : ''}`.s;
}

on('click', 'toggle-issue', (btn) => { const id = btn.dataset.id; if (S.open.has(id)) S.open.delete(id); else S.open.add(id); $('#issues').innerHTML = issuesPanel().s; });
on('click', 'sev-filter', (btn) => { S.severity = btn.dataset.v; $('#issues').innerHTML = issuesPanel().s; });
on('click', 'new-version', (btn) => openUpload({ projectId: btn.dataset.id }));
on('click', 'download-report', async (btn) => { busy(btn, true, 'Preparing…'); try { await download(`/analyses/${btn.dataset.id}/report`, 'report.html'); } catch (e) { toast(e.message, 'error'); } busy(btn, false); });
on('click', 'edit-project', (btn) => {
  const p = state.projects.find((x) => x.id === btn.dataset.id); if (!p) return;
  openModal(h`<form data-submit="edit-project-submit" data-id="${p.id}" novalidate>
    <h2>Edit project</h2><p class="panel-sub" style="margin-bottom:16px">Change the name or description. Analyses are not affected.</p>
    <div class="form-error" id="edit-error" hidden></div>
    <label class="field"><span>Project name</span><input type="text" name="name" maxlength="80" required value="${p.name}" autocomplete="off"></label>
    <label class="field"><span>Description <small>(optional)</small></span><input type="text" name="description" maxlength="200" value="${p.description || ''}" autocomplete="off"></label>
    <div class="modal-actions"><button type="button" class="btn" data-action="close-modal">Cancel</button><button type="submit" class="primary-button" id="edit-go">Save changes</button></div>
  </form>`);
});
on('submit', 'edit-project-submit', async (form) => {
  const err = $('#edit-error'); const btn = $('#edit-go'); err.hidden = true;
  const name = form.elements.name.value.trim();
  if (name.length < 2) { err.textContent = 'Project name must be 2–80 characters.'; err.hidden = false; return; }
  busy(btn, true, 'Saving…');
  try {
    await api.patch(`/projects/${form.dataset.id}`, { name, description: form.elements.description.value.trim() });
    closeModal(); await refreshProjects(); toast('Project updated.');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } catch (e) { busy(btn, false); err.textContent = e.message; err.hidden = false; }
});
on('click', 'delete-project', (btn) => confirmDelete(state.projects.find((p) => p.id === btn.dataset.id), () => { location.hash = '#/projects'; }));
on('click', 'ai-review', async (btn) => {
  busy(btn, true, 'Thinking…');
  try {
    const r = await api.post(`/analyses/${btn.dataset.id}/ai/review`);
    $('#ai-review').innerHTML = h`<p style="margin:14px 0 8px;font-size:12px;color:#d9d6ee">${r.summary}</p>
      ${r.strengths && r.strengths.length ? h`<h4 style="margin:12px 0 2px;font-size:10px;color:#7fe3c0">Strengths</h4><ul class="insight-list">${r.strengths.map((x) => h`<li>${x}</li>`)}</ul>` : ''}
      ${r.risks && r.risks.length ? h`<h4 style="margin:12px 0 2px;font-size:10px;color:#ffc477">Risks</h4><ul class="insight-list">${r.risks.map((x) => h`<li>${x}</li>`)}</ul>` : ''}
      ${r.priorities && r.priorities.length ? h`<h4 style="margin:12px 0 2px;font-size:10px;color:#bba4ff">Fix first</h4><ol class="insight-list">${r.priorities.map((x) => h`<li><strong>${x.title}</strong> <span class="tag">${x.effort}</span><br><span class="muted">${x.why}</span></li>`)}</ol>` : ''}
      <p class="ai-note"><span class="tag ${r.source === 'ai' ? 'ai' : ''}">${r.source === 'ai' ? 'Claude' : 'Built-in analysis'}</span> ${r.aiError ? `AI unavailable (${r.aiError}); showing the built-in review.` : r.source === 'offline' ? 'Set ANTHROPIC_API_KEY on the server for Claude-written reviews.' : ''}</p>`.s;
  } catch (e) { toast(e.message, 'error'); }
  busy(btn, false);
});
