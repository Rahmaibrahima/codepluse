import { api } from '../api.js';
import { h, raw, on, $, busy, toast, fmtDate, duration, pad2, esc } from '../ui.js';
import { refreshProjects, projectPicker, emptyProjects, lastProject } from '../common.js';

const P = { projectId: null };

async function load() {
  const d = await api.get(`/projects/${P.projectId}/pipeline`);
  $('#pipe-body').innerHTML = body(d).s;
}

function body(d) {
  const s = d.stats; const origin = location.origin;
  const hook = `${origin}/api/ci/webhook/${d.token}`;
  const curl = `curl -X POST ${hook} \\\n  -H "Content-Type: application/json" \\\n  -d '{"status":"success","branch":"main","commit":"abc1234","durationSec":95,"tests":{"passed":42,"failed":0}}'`;
  const gha = `- name: Report to CodePulse\n  if: always()\n  run: |\n    curl -X POST ${hook} \\\n      -H "Content-Type: application/json" \\\n      -d "{\\"status\\":\\"\${{ job.status }}\\",\\"branch\\":\\"\${{ github.ref_name }}\\",\\"commit\\":\\"\${{ github.sha }}\\"}"`;
  return h`
  <section class="grid-4" style="margin-top:6px">
    ${[['Success rate', s.total ? `${Math.round(s.successRate * 100)}%` : '–', `${s.success} of ${s.total} builds passed`, '✓', 'mint'], ['Average build time', duration(s.avgDurationSec), 'across recorded builds', '◷', 'blue'],
      ['Failed builds', pad2(s.failed), s.recentFailures[0] ? `latest: ${fmtDate(s.recentFailures[0].startedAt)}` : 'none recorded', '✕', 'amber'], ['Latest tests', s.lastTests ? `${s.lastTests.passed}/${s.lastTests.total}` : '–', s.lastTests ? `${s.lastTests.failed} failing` : 'no test data reported', '⌘', 'purple']]
      .map(([t, v, f, i, c]) => h`<article class="stat-card"><div class="stat-top"><span>${t}</span><span class="stat-icon ${c}">${i}</span></div><div class="stat-value">${v}</div><div class="stat-foot"><span>${f}</span></div></article>`)}
  </section>
  <section class="grid-2" style="margin-top:14px">
    <article class="panel"><div class="panel-heading"><div><p class="section-kicker">TREND</p><h2>Recent builds</h2></div><span class="chart-period">${s.series.length} runs</span></div>
      ${s.series.length ? h`<div class="run-bars" role="img" aria-label="Build duration and status of the latest runs">${(() => { const mx = Math.max(1, ...s.series.map((r) => r.durationSec || 0)); return s.series.map((r) => h`<i class="${r.status}" style="height:${Math.max(6, Math.round(((r.durationSec || mx * 0.2) / mx) * 70))}px" title="${r.status} · ${duration(r.durationSec)} · ${fmtDate(r.at)}"></i>`); })()}</div><p class="ai-note">Bar height = build duration · red = failed</p>` : h`<div class="empty"><p>No runs recorded yet.</p></div>`}
      ${d.ciConfig.length ? h`<p class="panel-sub" style="margin-top:14px">Pipeline config found in your upload: ${d.ciConfig.map((c) => `${c.provider} (${c.path})`).join(', ')}</p>` : ''}</article>
    <article class="panel"><div class="panel-heading"><div><p class="section-kicker">ADD DATA</p><h2>Log a build</h2></div></div>
      <form data-submit="log-run" style="margin-top:12px"><div class="grid-2" style="gap:10px">
        <label class="field"><span>Status</span><select name="status"><option value="success">Success</option><option value="failed">Failed</option><option value="running">Running</option><option value="cancelled">Cancelled</option></select></label>
        <label class="field"><span>Branch</span><input type="text" name="branch" value="main" maxlength="80"></label>
        <label class="field"><span>Duration (seconds)</span><input type="number" name="durationSec" min="0" placeholder="95"></label>
        <label class="field"><span>Commit</span><input type="text" name="commit" maxlength="40" placeholder="abc1234"></label>
        <label class="field"><span>Tests passed</span><input type="number" name="passed" min="0"></label>
        <label class="field"><span>Tests failed</span><input type="number" name="failed" min="0"></label></div>
        <button class="btn" type="submit">Save run</button></form></article>
  </section>
  <section class="grid-2" style="margin-top:14px">
    <article class="panel"><div class="panel-heading"><div><p class="section-kicker">IMPORT</p><h2>From GitHub Actions</h2></div></div>
      <form data-submit="import-gh" style="margin-top:12px">
        <label class="field"><span>Repository</span><input type="text" name="repo" placeholder="owner/name or https://github.com/owner/name" required></label>
        <div class="grid-2" style="gap:10px"><label class="field"><span>Branch <small>(optional)</small></span><input type="text" name="branch" placeholder="main"></label>
        <label class="field"><span>Access token <small>(private repos only, never stored)</small></span><input type="password" name="token" autocomplete="off"></label></div>
        <button class="btn" type="submit">Import latest 30 runs</button></form></article>
    <article class="panel"><div class="panel-heading"><div><p class="section-kicker">AUTOMATE</p><h2>Connect your CI</h2></div></div>
      <p class="panel-sub" style="margin:10px 0 6px">Add this step to your pipeline so every build is reported automatically. The URL contains a secret token: keep it private.</p>
      <div class="code-box"><pre class="code" id="gha">${gha}</pre><button class="btn small" data-action="copy" data-target="gha">Copy</button></div>
      <div class="code-box" style="margin-top:8px"><pre class="code" id="curl">${curl}</pre><button class="btn small" data-action="copy" data-target="curl">Copy</button></div></article>
  </section>
  <section class="panel" style="margin-top:14px"><div class="panel-heading"><div><p class="section-kicker">HISTORY</p><h2>Build runs</h2></div></div>
    ${d.runs.length ? h`<div class="table-wrap" style="margin-top:12px"><table class="table"><thead><tr><th>STATUS</th><th>BRANCH</th><th>COMMIT</th><th class="num">DURATION</th><th class="num">TESTS</th><th>WHEN</th><th>SOURCE</th><th></th></tr></thead><tbody>
      ${d.runs.map((r) => h`<tr><td><span class="status-dot ${r.status}"></span>${r.status}${r.failureReason ? h`<div class="muted">${r.failureReason}</div>` : ''}</td><td class="mono">${r.branch}</td><td class="mono">${r.commit || '–'}</td><td class="num">${duration(r.durationSec)}</td><td class="num">${r.tests ? `${r.tests.passed}/${r.tests.total}` : '–'}</td><td>${fmtDate(r.startedAt)}</td><td><span class="tag">${r.source}</span></td><td><button class="btn small danger" data-action="del-run" data-id="${r.id}" aria-label="Delete run">✕</button></td></tr>`)}</tbody></table></div>`
    : h`<div class="empty"><strong>No builds recorded</strong><p>Log a build above, import GitHub Actions runs, or connect your CI.</p></div>`}</section>`;
}

export async function render({ el, id, alive }) {
  const projects = await refreshProjects(); if (!alive()) return;
  if (!projects.length) { el.innerHTML = emptyProjects('track CI/CD builds').s; return; }
  const project = projects.find((p) => p.id === id);
  if (!project) { location.replace('#/pipeline'); return; }
  lastProject.id = project.id; P.projectId = project.id;
  const d = await api.get(`/projects/${project.id}/pipeline`); if (!alive()) return;
  el.innerHTML = h`<section class="view-head"><div><div class="eyebrow"><span class="eyebrow-line"></span> DELIVERY SIGNAL</div><h1>CI / CD <span class="gradient-text">insights</span></h1><p class="welcome-copy">Build status, duration and failures for ${project.name}.</p></div><div class="view-actions">${projectPicker(project.id, 'pipeline')}</div></section><div id="pipe-body">${body(d)}</div>`.s;
}

const intOrNull = (v) => (v === '' || v == null ? null : Number(v));
on('submit', 'log-run', async (form) => {
  const f = form.elements; const btn = form.querySelector('[type=submit]');
  const passed = intOrNull(f.passed.value); const failed = intOrNull(f.failed.value);
  const payload = { status: f.status.value, branch: f.branch.value.trim() || 'main', commit: f.commit.value.trim(), durationSec: intOrNull(f.durationSec.value), tests: passed != null || failed != null ? { passed: passed || 0, failed: failed || 0 } : undefined };
  busy(btn, true, 'Saving…');
  try { await api.post(`/projects/${P.projectId}/pipeline`, payload); toast('Build saved.'); await load(); } catch (e) { toast(e.message, 'error'); busy(btn, false); }
});
on('submit', 'import-gh', async (form) => {
  const f = form.elements; const btn = form.querySelector('[type=submit]');
  busy(btn, true, 'Importing…');
  try { const r = await api.post(`/projects/${P.projectId}/pipeline/import-github`, { repo: f.repo.value.trim(), branch: f.branch.value.trim(), token: f.token.value.trim() }); toast(`Imported ${r.imported} run${r.imported === 1 ? '' : 's'}.`); await load(); } catch (e) { toast(e.message, 'error'); busy(btn, false); }
});
on('click', 'del-run', async (b) => { try { await api.del(`/projects/${P.projectId}/pipeline/${b.dataset.id}`); await load(); } catch (e) { toast(e.message, 'error'); } });
on('click', 'copy', async (b) => { try { await navigator.clipboard.writeText($(`#${b.dataset.target}`).textContent); toast('Copied.'); } catch (_) { toast('Select the text and copy it manually.', 'error'); } });
