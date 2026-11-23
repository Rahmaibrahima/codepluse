import { api, download, saveBlob } from '../api.js';
import { h, raw, on, $, busy, toast, fmtDate, esc } from '../ui.js';
import { state, refreshProjects, projectPicker, emptyProjects, lastProject } from '../common.js';
import { createUml } from '../uml.js';

const DEFAULT_VIEW = { focus: [], depth: 1, hideAttributes: false, hideMethods: false, hideAccessors: false, hideDependencies: false, hideExternal: false, relationTypes: null, kinds: null };
const U = { analysisId: null, projectName: '', model: null, patterns: [], view: { ...DEFAULT_VIEW }, ctl: null, msg: '' };

const LEG = {
  generalization: ['Inheritance', '<line x1="2" y1="7" x2="36" y2="7"/><path d="M36,2 L45,7 L36,12 z" fill="#0a0c1a"/>'],
  realization: ['Implements interface', '<line x1="2" y1="7" x2="36" y2="7" stroke-dasharray="5 3"/><path d="M36,2 L45,7 L36,12 z" fill="#0a0c1a"/>'],
  composition: ['Composition (owns)', '<path d="M2,7 L9,3 L16,7 L9,11 z" fill="#8e86b8"/><line x1="16" y1="7" x2="45" y2="7"/>'],
  aggregation: ['Aggregation (has)', '<path d="M2,7 L9,3 L16,7 L9,11 z" fill="#0a0c1a"/><line x1="16" y1="7" x2="45" y2="7"/>'],
  association: ['Association (uses)', '<line x1="2" y1="7" x2="44" y2="7"/><path d="M36,2 L44,7 L36,12" fill="none"/>'],
  dependency: ['Dependency', '<line x1="2" y1="7" x2="44" y2="7" stroke-dasharray="4 3"/><path d="M36,2 L44,7 L36,12" fill="none"/>'],
};
const legend = () => h`${Object.entries(LEG).map(([k, [label, svg]]) => h`<div class="legend-line"><svg viewBox="0 0 48 14" fill="none" stroke="#8e86b8" stroke-width="1.4" stroke-linejoin="round">${raw(svg)}</svg>${label}</div>`)}`;

const chip = (key, label, invert = true) => { const on_ = invert ? !U.view[key] : U.view[key]; return h`<button class="chip ${on_ ? 'on' : ''}" data-action="uml-toggle" data-key="${key}" data-invert="${invert ? 1 : 0}" aria-pressed="${on_}">${label}</button>`; };

function toolbar() {
  const v = U.view;
  return h`${chip('hideAttributes', 'Attributes')}${chip('hideMethods', 'Methods')}${chip('hideAccessors', 'Getters / setters')}${chip('hideDependencies', 'Dependencies')}${chip('hideExternal', 'External parents')}
    ${v.focus.length ? h`<button class="chip on" data-action="uml-clear-focus" title="Show everything again">Focus: ${v.focus.join(', ')} ✕</button>` : ''}`;
}

function sidePanel(n) {
  const m = U.model;
  if (!n) {
    return h`<h3 style="margin:0 0 4px;font-size:13px">Class diagram</h3>
      <p class="panel-sub">${m.stats.classes} classes · ${m.stats.relations} relationships${m.stats.external ? ` · ${m.stats.external} external parents` : ''}. Click a class to see its details; drag to pan, scroll to zoom.</p>
      <h4 style="margin:16px 0 4px;font-size:10px;color:#bba4ff">Legend</h4>${legend()}
      ${U.patterns.length ? h`<h4 style="margin:16px 0 4px;font-size:10px;color:#bba4ff">Detected patterns</h4>${U.patterns.map((p) => h`<div class="pattern"><strong>${p.name} <span class="tag">${p.confidence}</span></strong>${p.classes.join(' → ')}</div>`)}` : ''}`;
  }
  const rel = m.relations.filter((r) => r.from === n.id || r.to === n.id);
  const name = (id) => (m.classes.find((c) => c.id === id) || {}).name || id;
  return h`<div class="row" style="justify-content:space-between"><h3 style="margin:0;font-size:14px;word-break:break-word">${n.name}</h3><span class="tag">${n.stereotype || n.kind}</span></div>
    ${n.external ? h`<p class="panel-sub">External class (not part of the uploaded code).</p>` : h`
    <p class="path" style="margin:6px 0">${n.file}:${n.line}</p>
    <div class="grid-2" style="gap:8px;margin:10px 0">${[['Methods', n.metrics.methods], ['Attributes', n.metrics.attributes], ['Complexity', n.metrics.wmc], ['Inherit. depth', n.metrics.dit], ['Subclasses', n.metrics.children], ['Coupling', n.metrics.coupling]].map(([k, v]) => h`<div class="kpi"><small>${k.toUpperCase()}</small><strong style="font-size:15px">${v}</strong></div>`)}</div>
    <button class="btn small" data-action="uml-focus" data-name="${n.name}">Focus on this class</button>
    ${n.attributes.length ? h`<h4 style="margin:14px 0 2px;font-size:10px;color:#bba4ff">Attributes</h4><ul class="member-list">${n.attributes.slice(0, 40).map((a) => h`<li><span class="vis">${a.isEnumValue ? '' : a.visibility}</span>${a.name}${a.type ? `: ${a.type}` : ''}</li>`)}</ul>` : ''}
    ${n.methods.length ? h`<h4 style="margin:10px 0 2px;font-size:10px;color:#bba4ff">Methods</h4><ul class="member-list">${n.methods.slice(0, 40).map((x) => h`<li><span class="vis">${x.visibility}</span>${x.name}(${x.params.map((p) => p.name).join(', ')})${x.returnType ? `: ${x.returnType}` : ''}</li>`)}</ul>` : ''}`}
    ${rel.length ? h`<h4 style="margin:10px 0 2px;font-size:10px;color:#bba4ff">Relationships</h4><ul class="member-list">${rel.map((r) => h`<li>${r.from === n.id ? `${r.type} → ${name(r.to)}` : `${name(r.from)} → ${r.type}`}${r.label ? ` (${r.label})` : ''}</li>`)}</ul>` : ''}`;
}

function redraw() {
  U.ctl.draw(U.model, U.view);
  $('#uml-toolbar').innerHTML = toolbar().s;
  const msg = $('#uml-msg'); msg.innerHTML = U.msg; msg.hidden = !U.msg;
}

export async function render({ el, id, alive }) {
  const projects = await refreshProjects(); if (!alive()) return;
  if (!projects.length) { el.innerHTML = emptyProjects('generate UML class diagrams').s; return; }
  const project = projects.find((p) => p.id === id);
  if (!project) { location.replace('#/uml'); return; }
  lastProject.id = project.id;
  if (!project.latest) { el.innerHTML = h`<section class="view-head"><h1>${project.name}</h1></section><section class="panel"><div class="empty"><strong>No analysis yet</strong><p>Upload code on the Code analysis page first.</p></div></section>`.s; return; }
  const data = await api.get(`/analyses/${project.latest.id}/uml`); if (!alive()) return;
  Object.assign(U, { analysisId: project.latest.id, projectName: project.name, model: data.uml, patterns: data.patterns, view: { ...DEFAULT_VIEW }, msg: '' });

  el.innerHTML = h`
  <section class="view-head">
    <div><div class="eyebrow"><span class="eyebrow-line"></span> UML STUDIO · ${fmtDate(project.latest.createdAt)}</div><h1>Class <span class="gradient-text">diagram</span></h1><p class="welcome-copy">Generated automatically from the structure of your code.</p></div>
    <div class="view-actions">${projectPicker(project.id, 'uml')}
      <select id="uml-export" data-change="uml-export" aria-label="Export diagram" style="width:150px"><option value="">⤓ Export…</option><option value="svg">SVG image</option><option value="png">PNG image</option><option value="mermaid">Mermaid (.mmd)</option><option value="plantuml">PlantUML (.puml)</option></select></div>
  </section>
  <section class="panel">
    <form class="ai-bar" data-submit="uml-ai"><span class="ai-spark">✦</span><input type="text" name="prompt" maxlength="300" placeholder='Ask the assistant: "focus on Order and its neighbours", "inheritance only", "hide attributes"…' aria-label="Describe the diagram you want"><button class="btn small" type="submit">Apply</button></form>
    <div class="uml-msg" id="uml-msg" hidden></div>
    <div class="uml-toolbar"><input type="search" data-input="uml-search" placeholder="Find a class…" aria-label="Find a class"><span id="uml-toolbar" class="chips"></span><button class="btn small right" data-action="uml-reset">Reset view</button></div>
    <div class="uml-layout"><div class="uml-canvas" id="uml-canvas"><div class="uml-zoom"><button data-action="uml-zoom-in" aria-label="Zoom in">+</button><button data-action="uml-zoom-out" aria-label="Zoom out">−</button><button data-action="uml-fit" aria-label="Fit to screen" title="Fit">⤢</button></div></div>
    <aside class="panel" id="uml-side" style="padding:16px;box-shadow:none">${sidePanel(null)}</aside></div>
  </section>`.s;
  U.ctl = createUml($('#uml-canvas'), { onSelect: (n) => { $('#uml-side').innerHTML = sidePanel(n).s; } });
  redraw();
}

on('click', 'uml-toggle', (b) => { const k = b.dataset.key; U.view[k] = !U.view[k]; U.msg = ''; redraw(); });
on('click', 'uml-reset', () => { U.view = { ...DEFAULT_VIEW }; U.msg = ''; U.ctl.setSearch(''); const s = $('[data-input="uml-search"]'); if (s) s.value = ''; redraw(); $('#uml-side').innerHTML = sidePanel(null).s; });
on('click', 'uml-clear-focus', () => { U.view.focus = []; U.view.depth = 1; U.msg = ''; redraw(); });
on('click', 'uml-focus', (b) => { U.view.focus = [b.dataset.name]; U.view.depth = 1; U.msg = esc(`Showing ${b.dataset.name} and its direct neighbours.`); redraw(); });
on('click', 'uml-fit', () => U.ctl.fit());
on('click', 'uml-zoom-in', () => U.ctl.zoomIn());
on('click', 'uml-zoom-out', () => U.ctl.zoomOut());
on('input', 'uml-search', (i) => U.ctl && U.ctl.setSearch(i.value));

on('change', 'uml-export', async (sel) => {
  const kind = sel.value; sel.value = '';
  if (!kind) return;
  const base = U.projectName.replace(/[^\w-]+/g, '_');
  const v = U.view;
  const q = `hideMembers=${v.hideAttributes && v.hideMethods ? 1 : 0}&hideAccessors=${v.hideAccessors ? 1 : 0}&hideDependencies=${v.hideDependencies ? 1 : 0}&hideExternal=${v.hideExternal ? 1 : 0}`;
  try {
    if (kind === 'svg') { if (!U.ctl.hasContent()) throw new Error('Nothing to export.'); saveBlob(U.ctl.svgBlob(), `${base}-class-diagram.svg`); }
    else if (kind === 'png') { if (!U.ctl.hasContent()) throw new Error('Nothing to export.'); saveBlob(await U.ctl.pngBlob(), `${base}-class-diagram.png`); }
    else await download(`/analyses/${U.analysisId}/uml?format=${kind}&${q}`, `${base}.${kind === 'mermaid' ? 'mmd' : 'puml'}`);
    toast('Diagram exported.');
  } catch (e) { toast(e.message, 'error'); }
});

on('submit', 'uml-ai', async (form) => {
  const prompt = form.elements.prompt.value.trim(); if (!prompt) return;
  const btn = form.querySelector('button'); busy(btn, true, 'Working…');
  try {
    const r = await api.post(`/analyses/${U.analysisId}/ai/uml`, { prompt });
    U.view = { ...DEFAULT_VIEW, ...r.view };
    U.msg = h`<span class="tag ${r.source === 'ai' ? 'ai' : ''}">${r.source === 'ai' ? 'Claude' : 'Built-in'}</span> ${r.message}${r.aiError ? ` (AI unavailable: ${r.aiError})` : ''}`.s;
    redraw();
  } catch (e) { toast(e.message, 'error'); }
  busy(btn, false);
});
