// UML class diagram renderer: layered auto-layout + SVG drawing with proper UML notation.
const NS = 'http://www.w3.org/2000/svg';
const C = {
  bg: '#0a0c1a', box: '#141730', stroke: '#6f5bc4', strokeSel: '#c3a8ff', text: '#e9e6fb', dim: '#8b8da8', line: '#8e86b8',
  head: { class: '#2b2160', interface: '#173a66', enum: '#4a3516', struct: '#1c4a43', abstract: '#34205a', external: '#202236' },
};
const FONT = "'DM Mono', ui-monospace, Menlo, Consolas, monospace";
const CH = 6.7, LH = 17, PADX = 11;
const MAX_ATTR = 14, MAX_METH = 16, MAX_CHARS = 46;

const clip = (s, n = MAX_CHARS) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const el = (name, attrs = {}, parent) => {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
};

const sigText = (m) => `${m.visibility}${m.name}(${m.params.map((p) => (p.type ? `${p.name ? `${p.name}: ` : ''}${p.type}` : p.name)).join(', ')})${m.returnType ? `: ${m.returnType}` : ''}`;
const attrText = (a) => `${a.isEnumValue ? '' : a.visibility}${a.name}${a.type ? `: ${a.type}` : ''}`;

/** Apply a view (filters from the toolbar or the AI assistant) to the model. */
export function applyView(model, view) {
  let nodes = model.classes.filter((n) => !(view.hideExternal && n.external));
  if (view.kinds && view.kinds.length) nodes = nodes.filter((n) => view.kinds.includes(n.kind));
  let rels = model.relations.filter((r) => !(view.hideDependencies && r.type === 'dependency') && !(view.relationTypes && !view.relationTypes.includes(r.type)));
  if (view.focus && view.focus.length) {
    const start = nodes.filter((n) => view.focus.includes(n.name)).map((n) => n.id);
    const keep = new Set(start);
    let frontier = new Set(start);
    for (let d = 0; d < (view.depth || 1); d++) {
      const next = new Set();
      for (const r of rels) {
        if (frontier.has(r.from) && !keep.has(r.to)) next.add(r.to);
        if (frontier.has(r.to) && !keep.has(r.from)) next.add(r.from);
      }
      next.forEach((x) => keep.add(x)); frontier = next;
    }
    nodes = nodes.filter((n) => keep.has(n.id));
  }
  const ids = new Set(nodes.map((n) => n.id));
  rels = rels.filter((r) => ids.has(r.from) && ids.has(r.to));
  return { nodes, relations: rels };
}

function measure(n, view) {
  const showA = !view.hideAttributes; const showM = !view.hideMethods;
  let attrs = showA ? n.attributes.map(attrText) : [];
  let meths = showM ? n.methods.filter((m) => !(view.hideAccessors && m.isAccessor)).map((m) => ({ t: sigText(m), s: m.isStatic, a: m.isAbstract })) : [];
  const moreA = Math.max(0, attrs.length - MAX_ATTR); const moreM = Math.max(0, meths.length - MAX_METH);
  attrs = attrs.slice(0, MAX_ATTR); meths = meths.slice(0, MAX_METH);
  const stereo = n.stereotype ? `«${n.stereotype}»` : '';
  const headH = stereo ? 42 : 30;
  const widest = Math.max(n.name.length * 8 + 26, ...attrs.map((a) => clip(a).length * CH + PADX * 2), ...meths.map((m) => clip(m.t).length * CH + PADX * 2), 110);
  const aH = attrs.length || moreA ? (attrs.length + (moreA ? 1 : 0)) * LH + 10 : (showA || showM ? 8 : 0);
  const mH = meths.length || moreM ? (meths.length + (moreM ? 1 : 0)) * LH + 10 : (showM && showA ? 8 : 0);
  n._l = { attrs, meths, moreA, moreM, stereo, headH, aH, mH, w: Math.min(360, Math.ceil(widest)), h: headH + aH + mH };
}

function layout(nodes, relations) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out = new Map(nodes.map((n) => [n.id, []]));
  const degree = new Map(nodes.map((n) => [n.id, 0]));
  for (const r of relations) {
    if (r.from === r.to) continue;
    degree.set(r.from, degree.get(r.from) + 1); degree.set(r.to, degree.get(r.to) + 1);
    // parent above child; otherwise owner above part
    const [u, v] = r.type === 'generalization' || r.type === 'realization' ? [r.to, r.from] : [r.from, r.to];
    out.get(u).push(v);
  }
  // break cycles (DFS back edges)
  const state = new Map(); const dag = new Map(nodes.map((n) => [n.id, []]));
  const dfs = (u) => {
    state.set(u, 1);
    for (const v of out.get(u)) {
      if (state.get(v) === 1) continue;
      dag.get(u).push(v);
      if (!state.get(v)) dfs(v);
    }
    state.set(u, 2);
  };
  nodes.forEach((n) => { if (!state.get(n.id)) dfs(n.id); });
  const inDeg = new Map(nodes.map((n) => [n.id, 0]));
  for (const vs of dag.values()) for (const v of vs) inDeg.set(v, inDeg.get(v) + 1);

  // longest-path levels (Kahn)
  const level = new Map(); const indeg = new Map(inDeg);
  const queue = nodes.filter((n) => indeg.get(n.id) === 0).map((n) => n.id);
  queue.forEach((id) => level.set(id, 0));
  while (queue.length) {
    const u = queue.shift();
    for (const v of dag.get(u)) {
      level.set(v, Math.max(level.get(v) || 0, level.get(u) + 1));
      indeg.set(v, indeg.get(v) - 1);
      if (indeg.get(v) === 0) queue.push(v);
    }
  }
  const isolated = nodes.filter((n) => degree.get(n.id) === 0);
  const connected = nodes.filter((n) => degree.get(n.id) > 0);
  const levels = [];
  for (const n of connected) { const l = level.get(n.id) || 0; n._lvl = l; (levels[l] ||= []).push(n); }
  for (let i = 0; i < levels.length; i++) levels[i] = levels[i] || [];
  levels.forEach((row) => row.sort((a, b) => a.name.localeCompare(b.name)));

  // Long edges get an invisible waypoint ("dummy") in every level they cross, so the line is routed
  // beside the boxes of those levels instead of straight through them.
  const up = new Map(); const down = new Map();
  const link = (u, v) => { (down.get(u.id) || down.set(u.id, []).get(u.id)).push(v.id); (up.get(v.id) || up.set(v.id, []).get(v.id)).push(u.id); };
  const all = new Map(byId);
  let dummyNo = 0;
  for (const r of relations) {
    r._via = [];
    if (r.from === r.to) continue;
    const a = byId.get(r.from); const b = byId.get(r.to);
    if (!a || !b || a._lvl == null || b._lvl == null || a._lvl === b._lvl) continue;
    const [hi, lo] = a._lvl < b._lvl ? [a, b] : [b, a];
    let prev = hi; const chain = [];
    for (let l = hi._lvl + 1; l < lo._lvl; l++) {
      const d = { id: `__d${dummyNo++}`, name: '', dummy: true, _lvl: l, _l: { w: 18, h: 0 } };
      levels[l].push(d); all.set(d.id, d); link(prev, d); chain.push(d); prev = d;
    }
    link(prev, lo);
    r._via = a === hi ? chain : chain.reverse();
  }

  // barycentre ordering sweeps (reduces crossings)
  const pos = new Map();
  const reindex = () => levels.forEach((row) => row.forEach((n, i) => pos.set(n.id, i / Math.max(1, row.length - 1))));
  reindex();
  const bary = (n, neigh) => { const ps = (neigh || []).map((id) => pos.get(id)).filter((x) => x != null); return ps.length ? ps.reduce((p, q) => p + q, 0) / ps.length : pos.get(n.id); };
  for (let it = 0; it < 6; it++) {
    for (let l = 1; l < levels.length; l++) { levels[l].sort((a, b) => bary(a, up.get(a.id)) - bary(b, up.get(b.id))); reindex(); }
    for (let l = levels.length - 2; l >= 0; l--) { levels[l].sort((a, b) => bary(a, down.get(a.id)) - bary(b, down.get(b.id))); reindex(); }
  }

  // rows (very wide levels wrap onto extra rows)
  const GAPX = 56, GAPD = 26, GAPY = 90, SUBGAP = 50, MAXW = 1500;
  const gapOf = (a, b) => (a.dummy || b.dummy ? GAPD : GAPX);
  let y = 0; const rows = [];
  const placeRow = (list, gapAfter) => {
    let cur = []; let w = 0;
    const flush = () => {
      if (!cur.length) return;
      const h = Math.max(0, ...cur.map((n) => n._l.h));
      rows.push({ nodes: cur, y, h }); y += h + SUBGAP; cur = []; w = 0;
    };
    for (const n of list) {
      if (cur.length && w + n._l.w + GAPX > MAXW) flush();
      cur.push(n); w += n._l.w + GAPX;
    }
    flush(); y += gapAfter - SUBGAP;
  };
  levels.forEach((row) => row.length && placeRow(row, GAPY));
  const linkedRows = rows.length;
  if (isolated.length) placeRow(isolated.sort((a, b) => a.name.localeCompare(b.name)), 0);

  // x positions: start packed, then pull every box toward the boxes it is linked to (keeping order + gaps)
  const pack = (r) => { let x = 0; r.nodes.forEach((n, i) => { if (i) x += gapOf(r.nodes[i - 1], n); n.x = x; x += n._l.w; }); };
  rows.forEach(pack);
  const cx = (n) => n.x + n._l.w / 2;
  const settle = (r, want) => {
    const ns = r.nodes; const L = ns.length;
    const left = new Array(L); const right = new Array(L);
    for (let i = 0; i < L; i++) { const t = want(ns[i]) - ns[i]._l.w / 2; left[i] = i ? Math.max(t, left[i - 1] + ns[i - 1]._l.w + gapOf(ns[i - 1], ns[i])) : t; }
    for (let i = L - 1; i >= 0; i--) { const t = want(ns[i]) - ns[i]._l.w / 2; right[i] = i < L - 1 ? Math.min(t, right[i + 1] - ns[i]._l.w - gapOf(ns[i], ns[i + 1])) : t; }
    const mid = new Array(L);
    for (let i = 0; i < L; i++) mid[i] = (left[i] + right[i]) / 2;
    for (let i = 1; i < L; i++) mid[i] = Math.max(mid[i], mid[i - 1] + ns[i - 1]._l.w + gapOf(ns[i - 1], ns[i]));
    ns.forEach((n, i) => { n.x = mid[i]; });
  };
  const avg = (ids, n) => { const xs = (ids || []).map((id) => all.get(id)).filter(Boolean).map(cx); return xs.length ? xs.reduce((p, q) => p + q, 0) / xs.length : cx(n); };
  for (let it = 0; it < 8; it++) {
    for (let i = 1; i < linkedRows; i++) settle(rows[i], (n) => avg(up.get(n.id), n));
    for (let i = linkedRows - 2; i >= 0; i--) settle(rows[i], (n) => avg(down.get(n.id), n));
  }
  // normalise to x >= 0 and centre the unlinked row
  const placed = rows.slice(0, linkedRows).flatMap((r) => r.nodes);
  const minX = placed.length ? Math.min(...placed.map((n) => n.x)) : 0;
  placed.forEach((n) => { n.x -= minX; });
  const W0 = Math.max(0, ...placed.map((n) => n.x + n._l.w));
  for (let i = linkedRows; i < rows.length; i++) {
    const r = rows[i]; const w = r.nodes.at(-1).x + r.nodes.at(-1)._l.w; const shift = Math.max(0, (W0 - w) / 2);
    r.nodes.forEach((n) => { n.x += shift; });
  }
  rows.forEach((r) => r.nodes.forEach((n) => { n.y = r.y; if (n.dummy) n._l.h = r.h; }));
  const everything = rows.flatMap((r) => r.nodes);
  const W = Math.max(0, ...everything.map((n) => n.x + n._l.w));
  const H = Math.max(0, ...everything.map((n) => n.y + n._l.h));
  return { w: W, h: H, byId };
}

function borderPoint(n, tx, ty) {
  const cx = n.x + n._l.w / 2; const cy = n.y + n._l.h / 2;
  const dx = tx - cx; const dy = ty - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  const sx = dx ? (n._l.w / 2) / Math.abs(dx) : Infinity; const sy = dy ? (n._l.h / 2) / Math.abs(dy) : Infinity;
  const s = Math.min(sx, sy);
  return { x: cx + dx * s, y: cy + dy * s };
}

function defs(svg) {
  const d = el('defs', {}, svg);
  const mk = (id, w, h, refX, path, fill, orient = 'auto') => {
    const m = el('marker', { id, markerWidth: w, markerHeight: h, refX, refY: h / 2, orient, markerUnits: 'userSpaceOnUse' }, d);
    el('path', { d: path, fill, stroke: C.line, 'stroke-width': 1.4, 'stroke-linejoin': 'round' }, m);
  };
  mk('cp-tri', 14, 12, 13, 'M1,1 L13,6 L1,11 z', C.bg);
  mk('cp-dia-f', 16, 10, 16, 'M1,5 L8,1 L15,5 L8,9 z', C.line, 'auto-start-reverse');
  mk('cp-dia-o', 16, 10, 16, 'M1,5 L8,1 L15,5 L8,9 z', C.bg, 'auto-start-reverse');
  const open = el('marker', { id: 'cp-open', markerWidth: 12, markerHeight: 10, refX: 11, refY: 5, orient: 'auto', markerUnits: 'userSpaceOnUse' }, d);
  el('path', { d: 'M1,1 L11,5 L1,9', fill: 'none', stroke: C.line, 'stroke-width': 1.4, 'stroke-linejoin': 'round' }, open);
}

const STYLE = {
  generalization: { end: 'cp-tri' }, realization: { end: 'cp-tri', dash: '6 4' }, composition: { start: 'cp-dia-f' },
  aggregation: { start: 'cp-dia-o' }, association: { end: 'cp-open' }, dependency: { end: 'cp-open', dash: '5 4' },
};

export function createUml(container, { onSelect } = {}) {
  container.querySelectorAll('svg, .uml-empty').forEach((x) => x.remove());   // keep the zoom buttons that live in this box
  let svg; let vb = { x: 0, y: 0, w: 1000, h: 700 }; let bounds = { x: 0, y: 0, w: 1000, h: 700 };
  let current = null; let selected = null; let search = '';
  let nodeEls = new Map(); let edgeEls = [];

  function setVB() { if (svg) svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`); }
  function fit() {
    const pad = 40; const cw = container.clientWidth || 800; const ch = container.clientHeight || 600;
    const sc = Math.min((cw - 20) / (bounds.w + pad * 2), (ch - 20) / (bounds.h + pad * 2), 1.4);
    vb = { w: cw / sc, h: ch / sc, x: bounds.x + bounds.w / 2 - cw / sc / 2, y: bounds.y + bounds.h / 2 - ch / sc / 2 };
    setVB();
  }
  function zoom(f, cx, cy) {
    const px = cx ?? vb.x + vb.w / 2; const py = cy ?? vb.y + vb.h / 2;
    const nw = Math.max(120, Math.min(12000, vb.w / f)); const k = nw / vb.w;
    vb = { x: px - (px - vb.x) * k, y: py - (py - vb.y) * k, w: nw, h: vb.h * k };
    setVB();
  }
  function paint() {
    const q = search.trim().toLowerCase();
    const neighbours = new Set(selected ? [selected] : []);
    if (selected && current) for (const r of current.relations) { if (r.from === selected) neighbours.add(r.to); if (r.to === selected) neighbours.add(r.from); }
    nodeEls.forEach((g, id) => {
      const n = current.nodes.find((x) => x.id === id);
      const match = q && n.name.toLowerCase().includes(q);
      g.setAttribute('opacity', (selected && !neighbours.has(id)) || (q && !match) ? 0.22 : 1);
      g.querySelector('rect.frame').setAttribute('stroke', id === selected || match ? C.strokeSel : n.external ? '#4b4d68' : C.stroke);
      g.querySelector('rect.frame').setAttribute('stroke-width', id === selected || match ? 2.4 : 1.4);
    });
    edgeEls.forEach(({ g, r }) => g.setAttribute('opacity', selected ? (r.from === selected || r.to === selected ? 1 : 0.1) : q ? 0.35 : 1));
  }

  function draw(model, view) {
    const data = applyView(model, view);
    current = data;
    if (selected) { selected = null; onSelect && onSelect(null); }   // a redraw clears any stale selection
    container.querySelectorAll('svg, .uml-empty').forEach((x) => x.remove());
    if (!data.nodes.length) {
      const d = document.createElement('div'); d.className = 'uml-empty';
      d.textContent = model.classes.length ? 'No classes match the current filters.' : 'No classes were found in this analysis.'; container.appendChild(d); return;
    }
    data.nodes.forEach((n) => measure(n, view));
    const lay = layout(data.nodes, data.relations);
    bounds = { x: 0, y: 0, w: lay.w, h: lay.h };

    svg = el('svg', { xmlns: NS, preserveAspectRatio: 'xMidYMid meet', role: 'img', 'aria-label': 'UML class diagram' });
    container.insertBefore(svg, container.firstChild);
    defs(svg);
    const root = el('g', {}, svg);
    const edgeLayer = el('g', {}, root); const nodeLayer = el('g', {}, root);
    nodeEls = new Map(); edgeEls = [];

    // edges (drawn first so boxes sit on top)
    const pairKey = (r) => [r.from, r.to].sort().join('|');
    const pairCount = new Map();
    data.relations.forEach((r) => pairCount.set(pairKey(r), (pairCount.get(pairKey(r)) || 0) + 1));
    const pairSeen = new Map();
    for (const r of data.relations) {
      const a = lay.byId.get(r.from); const b = lay.byId.get(r.to);
      const g = el('g', {}, edgeLayer); const st = STYLE[r.type];
      if (a === b) {
        const x = a.x + a._l.w; const y = a.y + 16;
        const d = `M${x},${y} C${x + 46},${y - 6} ${x + 46},${y + 36} ${x},${y + 30}`;
        el('path', { d, fill: 'none', stroke: C.line, 'stroke-width': 1.4, ...(st.dash ? { 'stroke-dasharray': st.dash } : {}), ...(st.end ? { 'marker-end': `url(#${st.end})` } : {}), ...(st.start ? { 'marker-start': `url(#${st.start})` } : {}) }, g);
        if (r.label) el('text', { x: x + 50, y: y + 14, fill: C.dim, 'font-size': 10, 'font-family': FONT }, g).textContent = r.label;
        edgeEls.push({ g, r }); continue;
      }
      if (r._via && r._via.length) {
        const pts = [];
        const goingDown = a.y < b.y;
        for (const d of r._via) {
          const x = d.x + d._l.w / 2; const top = d.y; const bot = d.y + d._l.h;
          if (goingDown) pts.push({ x, y: top }, { x, y: bot }); else pts.push({ x, y: bot }, { x, y: top });
        }
        const s0 = borderPoint(a, pts[0].x, pts[0].y); const s1 = borderPoint(b, pts.at(-1).x, pts.at(-1).y);
        const P = [s0, ...pts, s1];
        const pathAttrs = { d: 'M' + P.map((p) => `${p.x},${p.y}`).join(' L'), fill: 'none', stroke: C.line, 'stroke-width': 1.4, 'stroke-linejoin': 'round' };
        if (st.dash) pathAttrs['stroke-dasharray'] = st.dash;
        if (st.end) pathAttrs['marker-end'] = `url(#${st.end})`;
        if (st.start) pathAttrs['marker-start'] = `url(#${st.start})`;
        el('path', pathAttrs, g);
        const labelAt = (p, q, t, dist) => { const lx = q.x - p.x, ly = q.y - p.y, ll = Math.hypot(lx, ly) || 1; return { x: p.x + lx * t - (ly / ll) * dist, y: p.y + ly * t + (lx / ll) * dist }; };
        const mi = Math.floor((P.length - 1) / 2);
        if (r.label) { const q = labelAt(P[mi], P[mi + 1], 0.5, 9); el('text', { x: q.x, y: q.y, fill: C.dim, 'font-size': 10, 'font-family': FONT, 'text-anchor': 'middle' }, g).textContent = r.label; }
        if (r.multiplicity) { const q = labelAt(P.at(-2), P.at(-1), 0.75, 10); el('text', { x: q.x, y: q.y, fill: '#b9a8ff', 'font-size': 10, 'font-family': FONT, 'text-anchor': 'middle' }, g).textContent = r.multiplicity; }
        edgeEls.push({ g, r }); continue;
      }
      const k = pairKey(r); const idx = pairSeen.get(k) || 0; pairSeen.set(k, idx + 1);
      const off = (idx - (pairCount.get(k) - 1) / 2) * 16;
      const ac = { x: a.x + a._l.w / 2, y: a.y + a._l.h / 2 }; const bc = { x: b.x + b._l.w / 2, y: b.y + b._l.h / 2 };
      const len = Math.hypot(bc.x - ac.x, bc.y - ac.y) || 1; const nx = -(bc.y - ac.y) / len; const ny = (bc.x - ac.x) / len;
      const p1 = borderPoint(a, bc.x + nx * off, bc.y + ny * off); const p2 = borderPoint(b, ac.x + nx * off, ac.y + ny * off);
      const attrs = { x1: p1.x + nx * off * 0.4, y1: p1.y + ny * off * 0.4, x2: p2.x + nx * off * 0.4, y2: p2.y + ny * off * 0.4, stroke: C.line, 'stroke-width': 1.4 };
      if (st.dash) attrs['stroke-dasharray'] = st.dash;
      if (st.end) attrs['marker-end'] = `url(#${st.end})`;
      if (st.start) attrs['marker-start'] = `url(#${st.start})`;
      // for generalisation / realisation the arrow head belongs on the parent (r.to) which is the line end
      el('line', attrs, g);
      const tx = (a, b, t) => a + (b - a) * t;
      if (r.label) el('text', { x: tx(attrs.x1, attrs.x2, 0.5) + nx * 9, y: tx(attrs.y1, attrs.y2, 0.5) + ny * 9, fill: C.dim, 'font-size': 10, 'font-family': FONT, 'text-anchor': 'middle' }, g).textContent = r.label;
      if (r.multiplicity) el('text', { x: tx(attrs.x1, attrs.x2, 0.88) + nx * 10, y: tx(attrs.y1, attrs.y2, 0.88) + ny * 10, fill: '#b9a8ff', 'font-size': 10, 'font-family': FONT, 'text-anchor': 'middle' }, g).textContent = r.multiplicity;
      edgeEls.push({ g, r });
    }

    // classes
    for (const n of data.nodes) {
      const L = n._l; const g = el('g', { transform: `translate(${n.x},${n.y})`, style: 'cursor:pointer' }, nodeLayer);
      const kindKey = n.external ? 'external' : n.stereotype === 'abstract' ? 'abstract' : n.kind;
      el('rect', { class: 'frame', width: L.w, height: L.h, rx: 7, fill: C.box, stroke: n.external ? '#4b4d68' : C.stroke, 'stroke-width': 1.4, ...(n.external ? { 'stroke-dasharray': '5 3' } : {}) }, g);
      el('path', { d: `M0,${L.headH} V7 a7,7 0 0 1 7,-7 H${L.w - 7} a7,7 0 0 1 7,7 V${L.headH} z`, fill: C.head[kindKey] || C.head.class }, g);
      let ty = L.stereo ? 16 : 20;
      if (L.stereo) el('text', { x: L.w / 2, y: 15, 'text-anchor': 'middle', fill: C.dim, 'font-size': 10, 'font-family': FONT }, g).textContent = L.stereo;
      el('text', { x: L.w / 2, y: L.stereo ? 33 : 20, 'text-anchor': 'middle', fill: C.text, 'font-size': 13, 'font-weight': 700, 'font-family': FONT, ...(n.isAbstract ? { 'font-style': 'italic' } : {}) }, g).textContent = clip(n.name, 40);
      let cy = L.headH;
      if (L.aH) {
        el('line', { x1: 0, x2: L.w, y1: cy, y2: cy, stroke: C.stroke, 'stroke-opacity': 0.6 }, g);
        L.attrs.forEach((t, i) => el('text', { x: PADX, y: cy + 17 + i * LH - 1, fill: C.text, 'font-size': 11, 'font-family': FONT }, g).textContent = clip(t));
        if (L.moreA) el('text', { x: PADX, y: cy + 17 + L.attrs.length * LH - 1, fill: C.dim, 'font-size': 10, 'font-family': FONT }, g).textContent = `… +${L.moreA} more`;
        cy += L.aH;
      }
      if (L.mH) {
        el('line', { x1: 0, x2: L.w, y1: cy, y2: cy, stroke: C.stroke, 'stroke-opacity': 0.6 }, g);
        L.meths.forEach((m, i) => {
          const t = el('text', { x: PADX, y: cy + 17 + i * LH - 1, fill: C.text, 'font-size': 11, 'font-family': FONT, ...(m.s ? { 'text-decoration': 'underline' } : {}), ...(m.a ? { 'font-style': 'italic' } : {}) }, g);
          t.textContent = clip(m.t);
        });
        if (L.moreM) el('text', { x: PADX, y: cy + 17 + L.meths.length * LH - 1, fill: C.dim, 'font-size': 10, 'font-family': FONT }, g).textContent = `… +${L.moreM} more`;
      }
      g.addEventListener('click', (e) => { e.stopPropagation(); selected = selected === n.id ? null : n.id; paint(); onSelect && onSelect(selected ? n : null); });
      nodeEls.set(n.id, g);
    }
    svg.addEventListener('click', () => { if (selected) { selected = null; paint(); onSelect && onSelect(null); } });
    wire(); fit(); paint();
  }

  // pan & zoom
  function wire() {
    let drag = null;
    svg.addEventListener('pointerdown', (e) => { if (e.target.closest('g[style*="cursor"]')) return; drag = { x: e.clientX, y: e.clientY, vx: vb.x, vy: vb.y }; container.classList.add('dragging'); svg.setPointerCapture(e.pointerId); });
    svg.addEventListener('pointermove', (e) => { if (!drag) return; const k = vb.w / container.clientWidth; vb.x = drag.vx - (e.clientX - drag.x) * k; vb.y = drag.vy - (e.clientY - drag.y) * k; setVB(); });
    const end = () => { drag = null; container.classList.remove('dragging'); };
    svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = svg.getBoundingClientRect(); const k = vb.w / r.width;
      zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, vb.x + (e.clientX - r.left) * k, vb.y + (e.clientY - r.top) * (vb.h / r.height));
    }, { passive: false });
  }

  function standaloneSvg() {
    const clone = svg.cloneNode(true);
    const pad = 30; const w = bounds.w + pad * 2; const h = bounds.h + pad * 2;
    clone.setAttribute('viewBox', `${-pad} ${-pad} ${w} ${h}`); clone.setAttribute('width', w); clone.setAttribute('height', h);
    clone.querySelectorAll('[opacity]').forEach((x) => x.removeAttribute('opacity'));
    const bg = document.createElementNS(NS, 'rect'); bg.setAttribute('x', -pad); bg.setAttribute('y', -pad); bg.setAttribute('width', w); bg.setAttribute('height', h); bg.setAttribute('fill', C.bg);
    clone.insertBefore(bg, clone.firstChild.nextSibling);
    return { xml: new XMLSerializer().serializeToString(clone), w, h };
  }

  return {
    draw, fit, zoomIn: () => zoom(1.25), zoomOut: () => zoom(1 / 1.25),
    setSearch(q) { search = q; if (current) paint(); },
    select(id) { selected = id; if (current) paint(); },
    hasContent: () => !!(current && current.nodes.length),
    svgBlob() { const { xml } = standaloneSvg(); return new Blob([xml], { type: 'image/svg+xml' }); },
    pngBlob() {
      return new Promise((resolve, reject) => {
        const { xml, w, h } = standaloneSvg(); const scale = Math.min(2, 8000 / Math.max(w, h));
        const img = new Image();
        img.onload = () => { const cv = document.createElement('canvas'); cv.width = w * scale; cv.height = h * scale; const ctx = cv.getContext('2d'); ctx.scale(scale, scale); ctx.drawImage(img, 0, 0, w, h); cv.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG export failed'))), 'image/png'); };
        img.onerror = () => reject(new Error('PNG export failed'));
        img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
      });
    },
  };
}
