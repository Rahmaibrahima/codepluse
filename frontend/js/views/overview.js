import { api } from '../api.js';
import { h, raw, pad2, fmtDate, ago, agoLong, statusPill, statusOf, langDot, healthLabel, duration } from '../ui.js';
import { state, ringBg, scoreColor, trackClass, healthChart } from '../common.js';

const ICON = { analysis: ['↑', 'purple-bg'], pipeline: ['✓', 'mint-bg'], suggestions: ['✧', 'amber-bg'], uml: ['◇', 'blue-bg'], project: ['＋', 'purple-bg'] };

export const activityItem = (a) => {
  const [icon, cls] = ICON[a.type] || ['•', 'purple-bg'];
  const bad = a.type === 'pipeline' && /failed/i.test(a.title);
  return h`<div class="activity-item"><div class="activity-icon ${bad ? 'amber-bg' : cls}">${bad ? '✕' : icon}</div><div><strong>${a.title}</strong><p>${a.detail} · ${agoLong(a.createdAt)}</p></div><span class="activity-time">${ago(a.createdAt)}</span></div>`;
};

export async function render({ el, alive }) {
  const [ov, act] = await Promise.all([api.get('/stats/overview'), api.get('/activity?limit=5')]);
  if (!alive()) return;
  const t = ov.totals; const b = ov.breakdown;
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).toUpperCase();
  const scores = ov.recentProjects.filter((p) => p.score != null).slice(0, 8).reverse();
  const healthyPct = t.analysed ? Math.round((t.healthy / t.analysed) * 1000) / 10 : 0;
  const issueFill = Math.min(12, t.issues);
  const delta = t.deltaPercent;
  const avg = t.avgHealth;
  const arcs = avg == null ? '' : `conic-gradient(from -90deg, #a77aff 0 ${avg * 0.4}%, #4c8bff ${avg * 0.4}% ${avg * 0.75}%, ${scoreColor(avg)} ${avg * 0.75}% ${avg}%, #ffffff12 ${avg}% 100%)`;
  const run = ov.lastRun;

  el.innerHTML = h`
  <section class="welcome-row">
    <div>
      <div class="eyebrow"><span class="eyebrow-line"></span> ${today}</div>
      <h1>Your code, <span class="gradient-text">in rhythm.</span></h1>
      <p class="welcome-copy">A clear view of your projects' health, quality, and momentum.</p>
    </div>
    <button class="primary-button" data-action="new-project"><span>＋</span> New project <b>↗</b></button>
  </section>

  <section class="stats-grid" aria-label="Workspace summary">
    <article class="stat-card">
      <div class="stat-top"><span>Total projects</span><span class="stat-icon purple">▣</span></div>
      <div class="stat-value">${pad2(t.projects)} ${t.newThisMonth ? h`<small class="trend positive">↗ ${t.newThisMonth} this month</small>` : ''}</div>
      <div class="stat-foot"><span class="mini-bars">${scores.length ? scores.map((p) => h`<i style="height:${Math.max(3, Math.round(p.score * 0.14))}px"></i>`) : h`<i style="height:3px"></i><i style="height:3px"></i><i style="height:3px"></i>`}</span><span>Across your workspace</span></div>
    </article>
    <article class="stat-card">
      <div class="stat-top"><span>Healthy projects</span><span class="stat-icon mint">✓</span></div>
      <div class="stat-value">${pad2(t.healthy)} ${t.analysed ? h`<small class="trend positive">${healthyPct}%</small>` : ''}</div>
      <div class="progress-track"><span style="width:${healthyPct}%"></span></div>
      <div class="stat-foot"><span>${t.analysed ? (healthyPct >= 60 ? 'Great shape' : 'Room to improve') : 'Nothing analysed yet'}</span><span>${t.healthy} of ${t.analysed} analysed</span></div>
    </article>
    <article class="stat-card">
      <div class="stat-top"><span>Issues detected</span><span class="stat-icon amber">⌁</span></div>
      <div class="stat-value">${pad2(t.issues)} ${t.highPriority ? h`<small class="trend negative">${t.highPriority} high priority</small>` : ''}</div>
      <div class="issue-meter">${Array.from({ length: 12 }, (_, i) => h`<i class="${i < issueFill ? 'on' : 'off'}"></i>`)}</div>
      <div class="stat-foot"><span>Across analyzed projects</span>${t.issues ? h`<a href="#/recommendations">View issues ↗</a>` : h`<span>No issues</span>`}</div>
    </article>
    <article class="stat-card health-stat">
      <div class="stat-top"><span>Average health</span><span class="stat-icon blue">◎</span></div>
      <div class="health-content">
        <div class="health-ring ${avg == null ? 'pending' : ''}" ${avg == null ? '' : raw(`style="background:${ringBg(avg)}"`)}><div><strong>${avg == null ? '–' : avg}</strong><small>/ 100</small></div></div>
        <div><strong class="health-label">${healthLabel(avg)}</strong><p>${delta == null ? '–' : `${delta > 0 ? '+' : ''}${delta}%`} <span>vs. last analysis</span></p></div>
      </div>
    </article>
  </section>

  <section class="content-grid">
    <article class="panel health-panel">
      <div class="panel-heading">
        <div><p class="section-kicker">PERFORMANCE SNAPSHOT</p><h2>Project health overview</h2></div>
        <a class="text-link" href="#/projects">Full report <span>↗</span></a>
      </div>
      <div class="health-overview">
        <div class="large-ring ${avg == null ? 'pending' : ''}" ${avg == null ? '' : raw(`style="background:${arcs}"`)}><div><strong>${avg == null ? '–' : avg}<span>/100</span></strong><small>HEALTH SCORE</small></div></div>
        <div class="health-breakdown">
          ${[['Code quality', 'purple', '', b && b.codeQuality], ['Maintainability', 'blue', 'blue-bar', b && b.maintainability], ['Reliability', 'mint', 'mint-bar', b && b.reliability]].map(([label, dot, bar, v]) => h`
            <div class="breakdown-row"><span><i class="dot dot-${dot}"></i> ${label}</span><strong>${v == null ? '–' : v}<span>/100</span></strong></div>
            <div class="breakdown-bar ${bar}"><i style="width:${v || 0}%"></i></div>`)}
        </div>
      </div>
      <div class="chart-area">
        <div class="chart-label"><span>HEALTH TREND</span><span class="chart-period">Last ${ov.trend.length || 0} ${ov.trend.length === 1 ? 'analysis' : 'analyses'}</span></div>
        <div class="chart">
          <div class="chart-y"><span>100</span><span>75</span><span>50</span><span>25</span></div>
          <div class="chart-plot">
            <div class="grid-line line-1"></div><div class="grid-line line-2"></div><div class="grid-line line-3"></div><div class="grid-line line-4"></div>
            ${healthChart(ov.trend)}
          </div>
        </div>
      </div>
    </article>

    <article class="panel activity-panel">
      <div class="panel-heading"><div><p class="section-kicker">WHAT'S HAPPENING</p><h2>Recent activity</h2></div><a class="text-link" href="#/activity">See all <span>↗</span></a></div>
      <div class="activity-list">${act.activities.length ? act.activities.map(activityItem) : h`<div class="empty" style="padding:30px 0"><p>Activity from your analyses and builds will show up here.</p></div>`}</div>
      <div class="activity-footer"><span class="live-indicator"></span> ${act.activities.length ? "You're all caught up" : 'Nothing yet'} <span>✦</span></div>
    </article>
  </section>

  <section class="panel projects-panel">
    <div class="panel-heading projects-heading">
      <div><p class="section-kicker">YOUR WORKSPACE</p><h2>Recent projects <span class="project-total">${pad2(t.projects)}</span></h2></div>
      <div class="project-controls"><a class="text-link" href="#/projects">View all projects <span>↗</span></a><button class="small-add" data-action="new-project" aria-label="New project">＋</button></div>
    </div>
    ${ov.recentProjects.length ? h`<div class="project-table">
      <div class="table-head"><span>PROJECT NAME</span><span>LANGUAGE</span><span>LAST ANALYSIS</span><span>HEALTH SCORE</span><span>STATUS</span><span></span></div>
      ${ov.recentProjects.map(projectRow)}
    </div>
    <div class="table-bottom"><span>Showing <strong>${ov.recentProjects.length}</strong> of ${t.projects} project${t.projects === 1 ? '' : 's'}</span><a href="#/projects">Browse workspace <span>→</span></a></div>`
    : h`<div class="empty"><div class="upload-icon">▣</div><strong>Your workspace is empty</strong><p>Create your first project to see health scores, UML diagrams and refactoring tips here.</p><button class="primary-button" data-action="new-project">＋ New project</button></div>`}
  </section>

  <section class="bottom-grid">
    <article class="panel upload-panel" id="upload">
      <div class="upload-decoration">⌁</div>
      <div class="upload-content"><div class="upload-icon">↑</div><p class="section-kicker">READY FOR A CHECKUP?</p><h2>Give your code<br><span class="gradient-text">a pulse check.</span></h2><p>Drop in a project and uncover what's working — and what could work better.</p><button class="primary-button" data-action="new-project">Analyze a project <b>↗</b></button></div>
      <div class="upload-orbit orbit-a"></div><div class="upload-orbit orbit-b"></div>
    </article>
    <article class="panel pipeline-panel" id="pipeline">
      <div class="panel-heading"><div><p class="section-kicker">DELIVERY SIGNAL</p><h2>Pipeline snapshot</h2></div>${run ? h`<span class="pipeline-badge ${run.status === 'failed' ? 'bad' : ''}"><i></i> Latest run</span>` : ''}</div>
      ${run ? h`
        <div class="pipeline-main"><div class="pipeline-check ${run.status === 'failed' ? 'bad' : run.status === 'running' ? 'run' : ''}">${run.status === 'failed' ? '✕' : run.status === 'running' ? '…' : '✓'}</div><div><strong>Build ${run.status === 'success' ? 'passed' : run.status}</strong><p>${run.projectName} · ${run.branch} branch</p></div><span class="pipeline-time">${fmtDate(run.startedAt)}</span></div>
        <div class="pipeline-metrics"><div><small>BUILD DURATION</small><strong>${duration(run.durationSec)}</strong></div><div><small>TESTS PASSED</small><strong>${run.tests ? h`${run.tests.passed} <span>/ ${run.tests.total}</span>` : '–'}</strong></div><div><small>FAILURES</small><strong class="${run.status === 'failed' || (run.tests && run.tests.failed) ? 'bad zero' : 'zero'}">${run.tests ? pad2(run.tests.failed) : run.status === 'failed' ? 'FAIL' : '00'}</strong></div></div>
        <div class="pipeline-footer"><span><i></i> ${run.status === 'running' ? 'Run in progress' : run.status === 'failed' ? 'Build needs attention' : run.status === 'cancelled' ? 'Run was cancelled' : 'All checks completed'}</span><a href="#/pipeline">Pipeline details ↗</a></div>`
      : h`<div class="empty" style="padding:26px 10px"><strong>No pipeline runs yet</strong><p>Log a build, import GitHub Actions runs or connect your CI to see delivery metrics here.</p><a class="btn" href="#/pipeline">Open CI / CD insights</a></div>`}
    </article>
  </section>`.s;
}

export function projectRow(p) {
  const st = p.status || statusOf(p.score);
  return h`<a class="project-row" href="#/analysis/${p.id}"><div class="project-name"><div class="project-logo">${(p.name[0] || '?').toUpperCase()}</div><div><strong>${p.name}</strong><small>${p.description || 'No description'}</small></div></div>
    <div class="language"><i class="lang-dot ${langDot(p.language)}"></i> ${p.languageLabel || '–'}</div>
    <div class="last-analysis">${p.lastAnalysis ? fmtDate(p.lastAnalysis) : 'Never'}</div>
    <div class="score-cell"><strong>${p.score == null ? '–' : p.score}</strong><span class="score-track ${trackClass(p.score)}"><i style="width:${p.score || 0}%"></i></span></div>
    <div>${statusPill(st)}</div><span class="row-arrow">↗</span></a>`;
}
