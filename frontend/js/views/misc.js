import { api, session } from '../api.js';
import { h, fmtDate, initials, on, toast } from '../ui.js';
import { state } from '../common.js';
import { activityItem } from './overview.js';

export async function activity({ el, alive }) {
  const { activities } = await api.get('/activity?limit=50'); if (!alive()) return;
  localStorage.setItem('codepulse.seen', new Date().toISOString());
  el.innerHTML = h`<section class="view-head"><div><div class="eyebrow"><span class="eyebrow-line"></span> TIMELINE</div><h1>Recent <span class="gradient-text">activity</span></h1></div></section>
  <section class="panel" style="margin-top:0"><div class="activity-list" style="margin-top:0">${activities.length ? activities.map(activityItem) : h`<div class="empty"><strong>No activity yet</strong><p>Analyses, builds and uploads will be listed here.</p></div>`}</div></section>`.s;
}

export async function settings({ el, alive }) {
  const [{ user }, ai, health] = await Promise.all([api.get('/auth/me'), api.get('/ai/status'), api.get('/health')]); if (!alive()) return;
  el.innerHTML = h`<section class="view-head"><div><div class="eyebrow"><span class="eyebrow-line"></span> PREFERENCES</div><h1>Account & <span class="gradient-text">settings</span></h1></div></section>
  <section class="grid-2">
    <article class="panel"><div class="panel-heading"><div><p class="section-kicker">PROFILE</p><h2>Your account</h2></div></div>
      <div class="row" style="margin:16px 0"><div class="avatar" style="width:46px;height:46px;font-size:15px">${initials(user.name)}</div><div><strong>${user.name}</strong><div class="muted">${user.email}</div></div></div>
      <p class="panel-sub">Member since ${fmtDate(user.createdAt, false)}</p><div class="modal-actions" style="justify-content:flex-start"><button class="btn danger" data-action="logout-btn">Sign out</button></div></article>
    <article class="panel"><div class="panel-heading"><div><p class="section-kicker">AI ASSISTANT</p><h2>${ai.enabled ? 'Claude is connected' : 'Built-in mode'}</h2></div><span class="tag ${ai.enabled ? 'ai' : ''}">${ai.enabled ? 'online' : 'offline'}</span></div>
      <p class="panel-sub" style="margin-top:12px">${ai.enabled ? 'Project reviews, refactoring explanations and the UML assistant are written by Claude. Only metrics, class names and the short code snippet of the issue you select are sent.' : 'AI features run on the built-in rule-based engine. To use Claude, add ANTHROPIC_API_KEY to the server\'s .env file and restart.'}</p>
      <p class="panel-sub" style="margin-top:10px">Upload limit: ${health.maxUploadMb} MB per upload.</p></article>
  </section>`.s;
}
on('click', 'logout-btn', () => { session.token = null; window.dispatchEvent(new Event('codepulse:logout')); });

export async function help({ el }) {
  el.innerHTML = h`<section class="view-head"><div><div class="eyebrow"><span class="eyebrow-line"></span> HELP CENTER</div><h1>How <span class="gradient-text">CodePulse</span> works</h1></div></section>
  <section class="panel" style="margin-top:0"><div class="prose">
    <h3>1. Upload</h3><p>Create a project and upload a <code>.zip</code> of your source code, individual files, or a whole folder. Supported: JavaScript (<code>.js .mjs .cjs</code>), Java, C#, C/C++ (<code>.c .cpp .h .hpp</code>) and Python. Folders like <code>node_modules</code>, <code>.git</code>, <code>build</code> and <code>bin</code> are ignored automatically. Upload again any time to track progress.</p>
    <h3>2. Health score</h3><p>The overall score (0–100) is <strong>40% code quality</strong> (issue density), <strong>35% maintainability</strong> (complexity, method size, duplication, comments) and <strong>25% reliability</strong> (swallowed exceptions, risky complexity, failed builds). 80+ is healthy, 60–79 needs attention, below 60 is at risk.</p>
    <h3>3. Issues we look for</h3><ul><li><strong>Long method</strong>: more than 40 lines of code</li><li><strong>High complexity</strong>: cyclomatic complexity above 10</li><li><strong>Long parameter list</strong>: more than 5 parameters</li><li><strong>Deep nesting</strong>: more than 3 nested levels</li><li><strong>God class</strong>: too many methods, attributes or total complexity</li><li><strong>Duplicated code</strong>: identical blocks of 6+ lines</li><li><strong>Magic numbers, swallowed exceptions, commented-out code, large files, data classes</strong></li></ul>
    <h3>4. UML studio</h3><p>Classes, attributes, methods and relationships are extracted from your code. Relationship types are inferred: <em>inheritance</em>, <em>interface realisation</em>, <em>composition</em> (the class creates the part itself), <em>aggregation</em> (the part is passed in, or held in a collection), <em>association</em> and <em>dependency</em>. Use the assistant box to say what you want to see, e.g. “focus on Order”, “inheritance only”, “hide attributes”. Export as SVG, PNG, Mermaid or PlantUML.</p>
    <h3>5. CI / CD</h3><p>Log builds by hand, import GitHub Actions runs, or add the provided snippet to your pipeline so each build is reported automatically.</p>
    <h3>Good to know</h3><p>Results come from static analysis, so treat them as guidance. Relationship types and design patterns are heuristics, and your own judgement always wins.</p>
  </div></section>`.s;
}
