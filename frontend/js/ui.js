// Small UI toolkit: safe HTML templating, formatting, toasts, modal and event delegation.
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

class Raw { constructor(s) { this.s = s; } }
export const raw = (s) => new Raw(s);
const toHtml = (v) => (v == null || v === false ? '' : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(toHtml).join('') : esc(v));
/** Tagged template: every interpolated value is HTML-escaped unless it is itself produced by h`` / raw(). */
export function h(strings, ...vals) {
  let out = '';
  strings.forEach((s, i) => { out += s; if (i < vals.length) out += toHtml(vals[i]); });
  return new Raw(out);
}
export const render = (el, r) => { el.innerHTML = r instanceof Raw ? r.s : esc(r); };
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ---------- formatting ----------
export const pad2 = (n) => String(n).padStart(2, '0');
export const num = (n) => (n == null ? '–' : Number(n).toLocaleString('en-US'));
export function fmtDate(iso, withTime = true) {
  if (!iso) return '–';
  const d = new Date(iso); const now = new Date();
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const day0 = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day0(now) - day0(d)) / 86400000);
  if (diff === 0) return withTime ? `Today, ${time}` : 'Today';
  if (diff === 1) return withTime ? `Yesterday, ${time}` : 'Yesterday';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' }) + (withTime ? `, ${time}` : '');
}
export function ago(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'now'; if (s < 3600) return `${Math.floor(s / 60)}m`; if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}
export function agoLong(iso) {
  const a = ago(iso); if (a === 'now') return 'just now';
  const u = a.slice(-1); const n = a.slice(0, -1);
  return `${n} ${{ m: 'min', h: 'hour', d: 'day' }[u]}${n === '1' ? '' : 's'} ago`;
}
export const initials = (name) => (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
export const duration = (s) => (s == null ? '–' : s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : s >= 60 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s` : `${s}s`);
export const statusOf = (score) => (score == null ? 'none' : score >= 80 ? 'healthy' : score >= 60 ? 'attention' : 'risk');
export const STATUS_LABEL = { healthy: 'Healthy', attention: 'Attention', risk: 'At risk', none: 'Not analysed' };
export const statusPill = (status) => h`<span class="status-pill ${status === 'none' ? 'none' : status}"><i></i> ${STATUS_LABEL[status]}</span>`;
export const LANG_DOT = { javascript: 'js-dot', cpp: 'cpp-dot', c: 'c-dot', csharp: 'cs-dot', java: 'java-dot', python: 'py-dot' };
export const langDot = (l) => LANG_DOT[l] || 'none-dot';
export const healthLabel = (s) => (s == null ? 'No data yet' : s >= 80 ? 'Looking good' : s >= 60 ? 'Needs attention' : 'At risk');

// ---------- toast / modal ----------
export function toast(message, type = 'ok') {
  const el = document.createElement('div');
  el.className = `toast ${type}`; el.textContent = message;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), type === 'error' ? 6000 : 3500);
}
let lastFocus = null;
export function openModal(content, { wide = false } = {}) {
  const m = $('#modal');
  lastFocus = document.activeElement;
  m.innerHTML = `<div class="modal${wide ? ' wide' : ''}" role="dialog" aria-modal="true">${content instanceof Raw ? content.s : esc(content)}</div>`;
  m.hidden = false;
  const first = m.querySelector('input,select,textarea,button'); if (first) first.focus();
  return m;
}
export function closeModal() { const m = $('#modal'); m.hidden = true; m.innerHTML = ''; if (lastFocus) lastFocus.focus?.(); }
export const busy = (btn, on, label) => { if (!btn) return; btn.disabled = on; if (on) { btn.dataset.label = btn.innerHTML; btn.innerHTML = `<span class="spinner"></span> ${esc(label || 'Working…')}`; } else if (btn.dataset.label) btn.innerHTML = btn.dataset.label; };

// ---------- event delegation (no inline handlers: the CSP forbids them) ----------
const handlers = { click: {}, change: {}, input: {}, submit: {} };
export const on = (type, name, fn) => { handlers[type][name] = fn; };
for (const type of Object.keys(handlers)) {
  document.addEventListener(type, (e) => {
    const el = e.target.closest(`[data-${type === 'click' ? 'action' : type}]`);
    if (!el) return;
    const name = el.dataset[type === 'click' ? 'action' : type];
    const fn = handlers[type][name];
    if (fn) { if (type === 'submit' || (type === 'click' && el.tagName === 'A' && el.getAttribute('href') === '#')) e.preventDefault(); fn(el, e); }
  });
}
