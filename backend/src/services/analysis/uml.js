'use strict';

const RANK = { generalization: 6, realization: 6, composition: 5, aggregation: 4, association: 3, dependency: 1 };
const COLLECTION_RE = /\[\]|\b(List|Set|Array|ArrayList|LinkedList|Collection|Iterable|IEnumerable|ICollection|IList|HashSet|SortedSet|Queue|Stack|Deque|Vector|Dictionary|Map|HashMap|TreeMap|vector|deque|list|set|array|map|unordered_map|unordered_set|tuple|dict)\b/;

const baseName = (file) => file.split('/').pop().replace(/\.[^.]+$/, '');
const singular = (w) => (/ies$/i.test(w) ? w.replace(/ies$/i, 'y') : /(ss|us)$/i.test(w) ? w : /(ch|sh|x|z)es$/i.test(w) ? w.replace(/es$/i, '') : /s$/i.test(w) ? w.slice(0, -1) : w);

function buildUml(classes) {
  const nodes = [];
  const byName = new Map();
  const taken = new Set();
  for (const c of classes) {
    let id = c.name;
    if (taken.has(id)) id = `${c.name}@${baseName(c.file)}`;
    let n = 2; while (taken.has(id)) id = `${c.name}@${baseName(c.file)}${n++}`;
    taken.add(id);
    const wmc = c.methods.reduce((a, m) => a + (m.complexity || 0), 0);
    const node = {
      id, name: c.name, kind: c.kind, isAbstract: !!c.isAbstract && c.kind !== 'interface', external: false, language: c.language,
      stereotype: c.kind === 'interface' ? 'interface' : c.kind === 'enum' ? 'enumeration' : c.kind === 'struct' ? 'struct' : c.isAbstract ? 'abstract' : null,
      file: c.file, line: c.line, endLine: c.endLine,
      attributes: c.attributes.map((a) => ({ visibility: a.visibility || '+', name: a.name, type: a.type || '', isStatic: !!a.isStatic, isEnumValue: !!a.isEnumValue })),
      methods: c.methods.map((m) => ({
        visibility: m.visibility || '+', name: m.name, kind: m.kind, returnType: m.returnType || '', isStatic: !!m.isStatic, isAbstract: !!m.isAbstract,
        isAccessor: !!m.isAccessor, params: m.params.map((p) => ({ name: p.name, type: p.type })),
      })),
      metrics: { methods: c.methods.length, attributes: c.attributes.length, wmc },
    };
    nodes.push(node);
    if (!byName.has(c.name)) byName.set(c.name, node);
  }
  const names = new Set(byName.keys());
  // Several classes can share a name (e.g. Customer in a .js and a .cs file): prefer the one in the same file, then the same language.
  const sameName = new Map();
  for (const n of nodes) (sameName.get(n.name) || sameName.set(n.name, []).get(n.name)).push(n);
  const pick = (name, c) => { const list = sameName.get(name); if (!list) return null; return list.find((n) => n.file === c.file) || list.find((n) => n.language === c.language) || list[0]; };
  const lower = new Map([...names].map((n) => [n.toLowerCase(), n]));
  const rels = new Map();
  const addRel = (from, to, type, label = '', multiplicity = '') => {
    if (from === to && type === 'dependency') return;
    const key = `${from}>${to}`;
    const cur = rels.get(key);
    if (!cur) { rels.set(key, { from, to, type, label, multiplicity }); return; }
    if (RANK[type] > RANK[cur.type]) { cur.type = type; cur.multiplicity = multiplicity || cur.multiplicity; }
    if (label && !cur.label.split(', ').includes(label) && cur.label.split(', ').length < 3) cur.label = cur.label ? `${cur.label}, ${label}` : label;
    if (multiplicity && !cur.multiplicity) cur.multiplicity = multiplicity;
  };
  const refs = (t) => [...new Set(((t || '').match(/[A-Za-z_]\w*/g) || []).filter((x) => names.has(x)))];
  const external = new Map();
  const ensureExternal = (name) => {
    if (byName.has(name)) return byName.get(name);
    if (!external.has(name)) {
      external.set(name, { id: name, name, kind: 'class', isAbstract: false, external: true, stereotype: null, attributes: [], methods: [], metrics: { methods: 0, attributes: 0, wmc: 0 } });
    }
    return external.get(name);
  };

  for (const c of classes) {
    const me = byName.get(c.name) && byName.get(c.name).file === c.file ? byName.get(c.name) : nodes.find((n) => n.name === c.name && n.file === c.file);
    const isCpp = c.language === 'cpp' || c.language === 'c';
    // inheritance & realisation
    for (const base of [...c.extends, ...c.implements]) {
      if (!base || base === c.name) continue;
      const target = pick(base, c) || ensureExternal(base);
      const real = c.implements.includes(base) || (target.kind === 'interface' && c.kind !== 'interface');
      addRel(me.id, target.id, real ? 'realization' : 'generalization');
    }
    // attributes -> structural relations
    for (const a of c.attributes) {
      if (a.isEnumValue) continue;
      let targets = refs(a.type);
      const isColl = COLLECTION_RE.test(a.type || '') || a.multiplicity === '*';
      if (!targets.length && (!a.type || a.type === 'any' || /^(Array|list|dict|Object)$/i.test(a.type))) {
        const bare = a.name.replace(/^(#|_+|m_)/, '');
        const guess = lower.get(bare.toLowerCase()) || lower.get(singular(bare).toLowerCase());
        if (guess && guess !== c.name) targets = [guess];
      }
      for (const t of targets) {
        const target = pick(t, c);
        let type;
        const ty = a.type || '';
        if (isCpp) {
          if (/unique_ptr/.test(ty)) type = 'composition';
          else if (/\*|&|shared_ptr|weak_ptr/.test(ty)) type = a.init === 'new' ? 'composition' : a.init === 'param' ? 'aggregation' : 'association';
          else type = 'composition';
        } else if (a.init === 'new') type = isColl ? 'aggregation' : 'composition';
        else if (a.init === 'param') type = 'aggregation';
        else type = 'association';
        if (isColl && type === 'composition') type = 'aggregation';
        addRel(me.id, target.id, type, a.name, isColl ? '0..*' : '');
      }
    }
    // dependencies from method signatures and object creation
    for (const m of c.methods) {
      const used = new Set([...m.params.flatMap((p) => refs(p.type)), ...refs(m.returnType), ...(m.creates || []).filter((x) => names.has(x))]);
      for (const t of used) {
        if (t === c.name) continue;
        addRel(me.id, pick(t, c).id, 'dependency');
      }
    }
  }

  const all = [...nodes, ...external.values()];
  for (const r of rels.values()) if (r.type === 'generalization' || r.type === 'realization') { r.label = ''; r.multiplicity = ''; }
  const relations = [...rels.values()].filter((r) => all.some((n) => n.id === r.from) && all.some((n) => n.id === r.to));

  // metrics derived from the diagram
  const children = new Map(); const parents = new Map(); const coupled = new Map();
  for (const r of relations) {
    if (r.type === 'generalization' || r.type === 'realization') {
      (children.get(r.to) || children.set(r.to, []).get(r.to)).push(r.from);
      if (r.type === 'generalization') (parents.get(r.from) || parents.set(r.from, []).get(r.from)).push(r.to);
    }
    if (r.type !== 'generalization' && r.type !== 'realization') {
      (coupled.get(r.from) || coupled.set(r.from, new Set()).get(r.from)).add(r.to);
      (coupled.get(r.to) || coupled.set(r.to, new Set()).get(r.to)).add(r.from);
    }
  }
  const depth = (id, seen = new Set()) => {
    if (seen.has(id)) return 0; seen.add(id);
    const ps = parents.get(id) || [];
    return ps.length ? 1 + Math.max(...ps.map((p) => depth(p, seen))) : 0;
  };
  for (const n of nodes) {
    n.metrics.dit = depth(n.id);
    n.metrics.children = (children.get(n.id) || []).length;
    n.metrics.coupling = (coupled.get(n.id) || new Set()).size;
  }
  const counts = {};
  for (const r of relations) counts[r.type] = (counts[r.type] || 0) + 1;
  return { classes: all, relations, stats: { classes: nodes.length, external: external.size, relations: relations.length, byType: counts } };
}

// ---------------------------------------------------------------- exporters
const VIS = { '+': '+', '-': '-', '#': '#', '~': '~' };
const typeStr = (t) => (t || '').trim();
const sig = (m) => `${m.name}(${m.params.map((p) => (p.name && p.type ? `${p.name}: ${p.type}` : p.name || p.type)).join(', ')})${m.returnType ? `: ${m.returnType}` : ''}`;

function filterModel(uml, opts = {}) {
  let classes = uml.classes;
  if (opts.hideExternal) classes = classes.filter((c) => !c.external);
  const ids = new Set(classes.map((c) => c.id));
  return { classes, relations: uml.relations.filter((r) => ids.has(r.from) && ids.has(r.to) && !(opts.hideDependencies && r.type === 'dependency')) };
}

function toMermaid(uml, opts = {}) {
  const m = filterModel(uml, opts);
  const id = (s) => s.replace(/[^A-Za-z0-9_]/g, '_');
  const gen = (t) => typeStr(t).replace(/</g, '~').replace(/>/g, '~').replace(/[*&]/g, '').replace(/\s+/g, ' ');
  const out = ['classDiagram'];
  for (const c of m.classes) {
    out.push(`  class ${id(c.id)}["${c.name}"] {`);
    if (c.stereotype) out.push(`    <<${c.stereotype}>>`);
    if (!opts.hideMembers) {
      for (const a of c.attributes) out.push(`    ${VIS[a.visibility] || '+'}${gen(a.type) ? `${gen(a.type)} ` : ''}${a.name.replace(/[^\w]/g, '_')}${a.isStatic ? '$' : ''}`);
      for (const mm of c.methods) {
        if (opts.hideAccessors && mm.isAccessor) continue;
        const params = mm.params.map((p) => `${gen(p.type)} ${p.name}`.trim()).join(', ');
        out.push(`    ${VIS[mm.visibility] || '+'}${mm.name.replace(/[^\w~]/g, '_')}(${params})${mm.isStatic ? '$' : mm.isAbstract ? '*' : ''}${gen(mm.returnType) ? ` ${gen(mm.returnType)}` : ''}`);
      }
    }
    out.push('  }');
  }
  const arrow = { generalization: '<|--', realization: '<|..', composition: '*--', aggregation: 'o--', association: '-->', dependency: '..>' };
  for (const r of m.relations) {
    const label = r.label ? ` : ${r.label.replace(/[^\w, ]/g, '')}` : '';
    const mult = r.multiplicity ? ` "${r.multiplicity}"` : '';
    if (r.type === 'generalization' || r.type === 'realization') out.push(`  ${id(r.to)} ${arrow[r.type]} ${id(r.from)}`);
    else out.push(`  ${id(r.from)}${r.type === 'composition' || r.type === 'aggregation' ? '' : ''} ${arrow[r.type]}${mult} ${id(r.to)}${label}`);
  }
  return out.join('\n');
}

function toPlantUml(uml, opts = {}) {
  const m = filterModel(uml, opts);
  const id = (s) => s.replace(/[^A-Za-z0-9_]/g, '_');
  const out = ['@startuml', 'skinparam classAttributeIconSize 0', 'hide empty members'];
  for (const c of m.classes) {
    const kw = c.kind === 'interface' ? 'interface' : c.kind === 'enum' ? 'enum' : c.isAbstract ? 'abstract class' : 'class';
    out.push(`${kw} "${c.name}" as ${id(c.id)} {`);
    if (!opts.hideMembers) {
      for (const a of c.attributes) out.push(`  ${a.isEnumValue ? '' : `${VIS[a.visibility] || '+'}`}${a.isStatic && !a.isEnumValue ? '{static} ' : ''}${a.name}${a.type ? ` : ${typeStr(a.type)}` : ''}`);
      for (const mm of c.methods) {
        if (opts.hideAccessors && mm.isAccessor) continue;
        out.push(`  ${VIS[mm.visibility] || '+'}${mm.isStatic ? '{static} ' : ''}${mm.isAbstract ? '{abstract} ' : ''}${sig(mm)}`);
      }
    }
    out.push('}');
  }
  const arrow = { generalization: '<|--', realization: '<|..', composition: '*--', aggregation: 'o--', association: '-->', dependency: '..>' };
  for (const r of m.relations) {
    const label = r.label ? ` : ${r.label}` : '';
    if (r.type === 'generalization' || r.type === 'realization') out.push(`${id(r.to)} ${arrow[r.type]} ${id(r.from)}`);
    else out.push(`${id(r.from)} ${arrow[r.type]}${r.multiplicity ? ` "${r.multiplicity}"` : ''} ${id(r.to)}${label}`);
  }
  out.push('@enduml');
  return out.join('\n');
}

module.exports = { buildUml, toMermaid, toPlantUml };
