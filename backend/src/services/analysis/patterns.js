'use strict';

/** Heuristic design-pattern / architecture detection on top of the UML model. */
function detectPatterns(uml, rawClasses) {
  const found = [];
  const nodes = uml.classes.filter((n) => !n.external);
  const rawByName = new Map(rawClasses.map((c) => [c.name, c]));
  const incoming = (id, types) => uml.relations.filter((r) => r.to === id && types.includes(r.type));
  const outgoing = (id, types) => uml.relations.filter((r) => r.from === id && types.includes(r.type));
  const byId = new Map(uml.classes.map((n) => [n.id, n]));
  const add = (name, confidence, classes, evidence) => found.push({ name, confidence, classes, evidence });

  for (const n of nodes) {
    if (n.kind === 'enum') continue;
    const raw = rawByName.get(n.name);
    const methods = n.methods;
    const mName = (re) => methods.filter((m) => re.test(m.name));

    // Singleton
    const privCtor = methods.some((m) => m.kind === 'constructor' && m.visibility === '-');
    const staticSelfAttr = n.attributes.some((a) => a.isStatic && (a.type === n.name || /^_?_?instance$/i.test(a.name)));
    const getInstance = methods.some((m) => m.isStatic && (/^(get)?_?instance$/i.test(m.name) || m.returnType === n.name));
    const pyNew = methods.some((m) => m.name === '__new__');
    if ((privCtor && (staticSelfAttr || getInstance)) || (staticSelfAttr && (getInstance || pyNew))) add('Singleton', privCtor && staticSelfAttr ? 'high' : 'medium', [n.name], 'Hides its constructor and keeps one shared static instance.');

    // Factory
    const creators = mName(/^(create|make|build|new|get)[A-Z_]\w*$/);
    if (/Factory$/.test(n.name) || (creators.length >= 2 && raw && raw.methods.some((m) => (m.creates || []).length))) add('Factory', /Factory$/.test(n.name) ? 'high' : 'medium', [n.name], 'Creates and returns objects through dedicated creation methods.');

    // Builder
    const fluent = methods.filter((m) => m.returnType === n.name);
    if (/Builder$/.test(n.name) || (methods.some((m) => /^build$/i.test(m.name)) && (fluent.length >= 2 || mName(/^(with|set|add)[A-Z]/).length >= 2))) add('Builder', /Builder$/.test(n.name) ? 'high' : 'medium', [n.name], 'Assembles a complex object step by step and finishes with build().');

    // Observer / Subject
    const sub = mName(/^(subscribe|attach|addObserver|addListener|register\w*|on|addEventListener|add_observer)$/i).length;
    const notify = mName(/^(notify\w*|emit|fire\w*|publish|dispatch)$/i).length;
    if (sub && notify) add('Observer', 'high', [n.name], 'Keeps a list of subscribers and notifies them of changes.');

    // Adapter
    if (/Adapter$/.test(n.name)) add('Adapter', 'medium', [n.name], 'Named as an adapter that converts one interface to another.');

    // Decorator / Proxy: implements or extends X and holds an X
    const parents = outgoing(n.id, ['generalization', 'realization']).map((r) => r.to);
    const holds = outgoing(n.id, ['aggregation', 'composition', 'association']).map((r) => r.to);
    const wrapped = parents.filter((p) => holds.includes(p));
    if (wrapped.length) {
      const nm = /Proxy$/.test(n.name) ? 'Proxy' : 'Decorator';
      add(nm, /(Decorator|Proxy)$/.test(n.name) ? 'high' : 'medium', [n.name, byId.get(wrapped[0]).name], `Implements ${byId.get(wrapped[0]).name} and wraps another ${byId.get(wrapped[0]).name}.`);
    }
  }

  // Strategy: interface/abstract with >= 2 implementations, used by some other class
  for (const n of nodes) {
    if (!(n.kind === 'interface' || n.isAbstract)) continue;
    const impls = incoming(n.id, ['realization', 'generalization']).map((r) => byId.get(r.from));
    const users = uml.relations.filter((r) => r.to === n.id && ['aggregation', 'composition', 'association'].includes(r.type)).map((r) => byId.get(r.from)).filter((u) => u && !impls.includes(u));
    if (impls.length >= 2 && users.length) add('Strategy', 'medium', [users[0].name, n.name, ...impls.slice(0, 3).map((i) => i.name)], `${users[0].name} delegates to interchangeable ${n.name} implementations.`);
  }

  // Architecture hints from naming
  const has = (re) => nodes.some((n) => re.test(n.name));
  if (has(/Controller$/) && (has(/Model$/) || has(/View$/))) add('MVC', 'medium', nodes.filter((n) => /(Controller|Model|View)$/.test(n.name)).slice(0, 6).map((n) => n.name), 'Controller, Model and/or View classes are present.');
  if (has(/Controller$/) && has(/Service$/) && has(/(Repository|DAO)$/)) add('Layered architecture', 'medium', nodes.filter((n) => /(Controller|Service|Repository|DAO)$/.test(n.name)).slice(0, 6).map((n) => n.name), 'Controller → Service → Repository naming convention.');

  // merge duplicates by name+class
  const seen = new Set();
  return found.filter((f) => { const k = `${f.name}:${f.classes[0]}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

module.exports = { detectPatterns };
