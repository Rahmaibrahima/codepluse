import { api, session } from './api.js';
import { h, on, $, $$, initials, busy, closeModal } from './ui.js';
import { state, refreshProjects, lastProject } from './common.js';
import * as overview from './views/overview.js';
import * as projects from './views/projects.js';
import * as analysis from './views/analysis.js';
import * as umlStudio from './views/umlStudio.js';
import * as recommendations from './views/recommendations.js';
import * as pipeline from './views/pipeline.js';
import * as misc from './views/misc.js';

const TITLES = { overview: 'Overview', projects: 'My projects', analysis: 'Code analysis', uml: 'UML studio', recommendations: 'Recommendations', pipeline: 'CI / CD insights', settings: 'Settings', help: 'Help center', activity: 'Activity' };
const VIEWS = { overview, projects, analysis, uml: umlStudio, recommendations, pipeline, settings: misc.settings, help: misc.help, activity: misc.activity };
const PROJECT_VIEWS = new Set(['analysis', 'uml', 'recommendations', 'pipeline']);
let token = 0;

// ---------------- auth screen ----------------
function showAuth(mode = 'login') {
  $('#shell').hidden = true; $('#auth').hidden = false;
  $('#auth').innerHTML = h`<div class="auth-card">
    <div class="brand"><span class="brand-mark"><span></span><span></span><span></span></span><span>code<span class="brand-accent">pulse</span><small>SOFTWARE INTELLIGENCE</small></span></div>
    <h1>${mode === 'login' ? 'Welcome back' : 'Create your workspace'}</h1>
    <p class="panel-sub">${mode === 'login' ? 'Sign in to see your projects.' : 'Start analysing your code in under a minute.'}</p>
    <div class="auth-tabs" role="tablist"><button class="${mode === 'login' ? 'on' : ''}" data-action="auth-tab" data-mode="login" role="tab">Sign in</button><button class="${mode === 'register' ? 'on' : ''}" data-action="auth-tab" data-mode="register" role="tab">Create account</button></div>
    <form data-submit="auth-submit" data-mode="${mode}" novalidate>
      <div class="form-error" id="auth-error" hidden></div>
      ${mode === 'register' ? h`<label class="field"><span>Full name</span><input type="text" name="name" autocomplete="name" maxlength="60" required></label>` : ''}
      <label class="field"><span>Email</span><input type="email" name="email" autocomplete="email" required></label>
      <label class="field"><span>Password ${mode === 'register' ? h`<small>(at least 8 characters)</small>` : ''}</span><input type="password" name="password" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}" required></label>
      <button class="primary-button" style="width:100%;justify-content:center" type="submit" id="auth-go">${mode === 'login' ? 'Sign in' : 'Create account'}</button>
    </form></div>`.s;
  const first = $('#auth input'); if (first) first.focus();
}
on('click', 'auth-tab', (b) => showAuth(b.dataset.mode));
on('submit', 'auth-submit', async (form) => {
  const f = form.elements; const err = $('#auth-error'); const btn = $('#auth-go');
  err.hidden = true; busy(btn, true, 'Please wait…');
  try {
    const body = { email: f.email.value.trim(), password: f.password.value };
    if (form.dataset.mode === 'register') body.name = f.name.value.trim();
    const r = await api.post(form.dataset.mode === 'register' ? '/auth/register' : '/auth/login', body);
    session.token = r.token; state.user = r.user;
    await enter();
  } catch (e) { busy(btn, false); err.textContent = e.message; err.hidden = false; }
});

// ---------------- shell ----------------
function fillUser() {
  const u = state.user; const ini = initials(u.name);
  $('#profile-avatar').textContent = ini; $('#top-avatar').textContent = ini; $('#ws-icon').textContent = ini;
  $('#profile-name').textContent = u.name; $('#profile-email').textContent = u.email;
  $('#ws-name').textContent = `${u.name.split(' ')[0]}'s workspace`; $('#ws-sub').textContent = 'Personal workspace';
}

async function enter() {
  $('#auth').hidden = true; $('#auth').innerHTML = ''; $('#shell').hidden = false;
  fillUser();
  try { const hl = await api.get('/health'); state.maxUploadMb = hl.maxUploadMb || 25; } catch (_) { /* status poller will show it */ }
  await refreshProjects().catch(() => {});
  checkBell();
  if (!location.hash || location.hash === '#') location.hash = '#/overview'; else route();
}

on('click', 'noop', () => {});
$('#logout').addEventListener('click', () => { session.token = null; window.dispatchEvent(new Event('codepulse:logout')); });
window.addEventListener('codepulse:logout', () => { state.user = null; state.projects = []; token++; closeModal(); showAuth('login'); });

// ---------------- router ----------------
function parseHash() {
  const [path, qs] = location.hash.replace(/^#\/?/, '').split('?');
  const [name, id] = path.split('/');
  return { name: name || 'overview', id: id || null, query: new URLSearchParams(qs || '') };
}

async function route() {
  if (!session.token || !state.user) return;
  const { name, id, query } = parseHash();
  const view = VIEWS[name];
  const mine = ++token; const alive = () => mine === token;
  const key = view ? name : 'overview';
  $$('.nav-item[data-route]').forEach((a) => a.classList.toggle('active', a.dataset.route === key));
  $('#crumb').textContent = TITLES[key];
  document.title = `${TITLES[key]} · CodePulse`;
  const el = $('#view');
  if (!view) { location.replace('#/overview'); return; }

  if (PROJECT_VIEWS.has(name) && !id) {
    try {
      const list = await refreshProjects(); if (!alive()) return;
      const pick = list.find((p) => p.id === lastProject.id) || list[0];
      if (pick) { location.replace(`#/${name}/${pick.id}`); return; }
    } catch (_) { /* fall through to view, which shows its own error */ }
  }
  el.innerHTML = '<div class="loading"><span class="spinner"></span><span>Loading…</span></div>';
  try {
    await (view.render || view)({ el, id, query, alive });
    if (alive()) window.scrollTo({ top: 0 });
  } catch (e) {
    if (!alive() || e.status === 401) return;
    el.innerHTML = h`<section class="panel" style="margin-top:30px"><div class="empty"><strong>Something went wrong</strong><p>${e.message}</p><button class="btn" data-action="retry">Try again</button></div></section>`.s;
  }
}
on('click', 'retry', route);
window.addEventListener('hashchange', route);

// ---------------- status & notifications ----------------
async function ping() {
  const box = $('#system-status'); if (!box) return;
  try { await api.get('/health'); box.classList.remove('down'); box.querySelector('span').textContent = 'All systems operational'; }
  catch (_) { box.classList.add('down'); box.querySelector('span').textContent = 'Server unreachable'; }
}
async function checkBell() {
  try {
    const { activities } = await api.get('/activity?limit=1');
    const seen = localStorage.getItem('codepulse.seen');
    $('#bell-dot').hidden = !(activities[0] && (!seen || activities[0].createdAt > seen));
  } catch (_) { /* ignore */ }
}
window.addEventListener('hashchange', () => { if (location.hash.startsWith('#/activity')) $('#bell-dot').hidden = true; else if (state.user) checkBell(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });
$('#modal').addEventListener('mousedown', (e) => { if (e.target.id === 'modal') closeModal(); });
setInterval(ping, 30000); ping();

// ---------------- boot ----------------
(async function boot() {
  if (!session.token) return showAuth('login');
  try { const { user } = await api.get('/auth/me'); state.user = user; await enter(); }
  catch (e) { if (e.status === 0) { showAuth('login'); } else showAuth('login'); }
})();
