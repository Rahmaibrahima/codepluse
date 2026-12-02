'use strict';
const acorn = require('acorn');
const { codeLinesIn } = require('../util');

const NOT_MAGIC = new Set([0, 1, 2, -1, 10, 100]);
const FN = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);

function children(node) {
  const out = [];
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'start' || key === 'end') continue;
    const v = node[key];
    if (Array.isArray(v)) { for (const x of v) if (x && typeof x.type === 'string') out.push(x); }
    else if (v && typeof v.type === 'string') out.push(v);
  }
  return out;
}

/** Cyclomatic complexity, nesting depth, created classes and magic numbers for one function body. */
function analyzeBody(fn) {
  const st = { cc: 1, max: 0, news: new Set(), magic: 0, calls: 0 };
  const walk = (node, depth, inConst) => {
    if (!node) return;
    let d = depth;
    const bump = () => { d = depth + 1; if (d > st.max) st.max = d; };
    switch (node.type) {
      case 'IfStatement':
        st.cc++; bump();
        walk(node.test, d, inConst); walk(node.consequent, d, inConst);
        if (node.alternate) walk(node.alternate, node.alternate.type === 'IfStatement' ? depth : d, inConst);
        return;
      case 'ForStatement': case 'ForInStatement': case 'ForOfStatement': case 'WhileStatement': case 'DoWhileStatement':
        st.cc++; bump(); break;
      case 'SwitchStatement': bump(); break;
      case 'SwitchCase': if (node.test) st.cc++; break;
      case 'CatchClause': st.cc++; bump(); break;
      case 'TryStatement': break;
      case 'ConditionalExpression': st.cc++; break;
      case 'LogicalExpression': st.cc++; break;
      case 'AssignmentExpression': if (['||=', '&&=', '??='].includes(node.operator)) st.cc++; break;
      case 'NewExpression': {
        const n = exprName(node.callee); if (n) st.news.add(n); break;
      }
      case 'CallExpression': st.calls++; break;
      case 'Literal':
        if (typeof node.value === 'number' && !NOT_MAGIC.has(node.value) && !inConst) st.magic++;
        return;
      case 'FunctionExpression': case 'ArrowFunctionExpression': bump(); break;
      case 'FunctionDeclaration': case 'ClassDeclaration': case 'ClassExpression': return; // separate units
      case 'VariableDeclaration': if (node.kind === 'const') { for (const c of children(node)) walk(c, d, true); return; } break;
      case 'MemberExpression': if (node.computed) { walk(node.object, d, inConst); return; } break;
      default: break;
    }
    for (const c of children(node)) walk(c, d, inConst);
  };
  const body = fn.body;
  if (body) walk(body, 0, false);
  return { complexity: st.cc, maxNesting: st.max, creates: [...st.news], magic: st.magic };
}

function exprName(e) {
  if (!e) return '';
  if (e.type === 'Identifier') return e.name;
  if (e.type === 'MemberExpression') return e.property && (e.property.name || e.property.value) || '';
  if (e.type === 'CallExpression') return exprName(e.callee);
  return '';
}

function paramName(p) {
  switch (p.type) {
    case 'Identifier': return p.name;
    case 'AssignmentPattern': return paramName(p.left);
    case 'RestElement': return `...${paramName(p.argument)}`;
    case 'ObjectPattern': return '{…}';
    case 'ArrayPattern': return '[…]';
    default: return '?';
  }
}

function parseJs(src, filePath, kinds) {
  const comments = [];
  const opts = {
    ecmaVersion: 'latest', locations: true, allowHashBang: true, allowReturnOutsideFunction: true,
    allowAwaitOutsideFunction: true, allowImportExportEverywhere: true,
    onComment: (block, text, start, end) => { if (block && text.startsWith('*')) comments.push({ text, start, end }); },
  };
  let ast;
  try { ast = acorn.parse(src, { ...opts, sourceType: 'module' }); }
  catch (e1) {
    comments.length = 0;
    try { ast = acorn.parse(src, { ...opts, sourceType: 'script' }); }
    catch (e2) { const err = new Error(`Syntax error: ${e1.message}`); err.parse = true; throw err; }
  }

  const jsdoc = (node) => {
    let lo = 0; let hi = comments.length - 1; let found = null;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (comments[mid].end <= node.start) { found = comments[mid]; lo = mid + 1; } else hi = mid - 1; }
    if (!found || src.slice(found.end, node.start).trim() !== '') return { params: {}, returns: '', type: '' };
    const params = {}; let returns = ''; let type = '';
    for (const m of found.text.matchAll(/@param\s+\{([^}]+)\}\s+\[?(\w+)/g)) params[m[2]] = m[1].trim();
    const r = /@returns?\s+\{([^}]+)\}/.exec(found.text); if (r) returns = r[1].trim();
    const t = /@type\s+\{([^}]+)\}/.exec(found.text); if (t) type = t[1].trim();
    return { params, returns, type };
  };

  const classes = [];
  const functions = [];
  const unit = (node, name, extra = {}) => {
    const body = analyzeBody(node);
    const doc = jsdoc(extra.docNode || node);
    const startLine = (extra.lineNode || node).loc.start.line;
    const endLine = node.loc.end.line;
    return {
      name, kind: 'function', visibility: '+', isStatic: false, isAbstract: false,
      returnType: doc.returns || (node.async ? 'Promise' : ''),
      params: node.params.map((p) => ({ name: paramName(p), type: doc.params[paramName(p)] || '' })),
      line: startLine, endLine, loc: codeLinesIn(kinds, startLine, endLine),
      complexity: body.complexity, maxNesting: body.maxNesting, creates: body.creates, magic: body.magic,
      ...extra.fields,
    };
  };

  const isNotImplemented = (fn) => {
    const b = fn.body && fn.body.body;
    if (!b || b.length !== 1 || b[0].type !== 'ThrowStatement') return false;
    const arg = b[0].argument;
    const msg = arg && arg.arguments && arg.arguments[0] && arg.arguments[0].value;
    return typeof msg === 'string' && /not implemented|abstract|must (be )?(implement|override)|override/i.test(msg);
  };

  function inferAttr(name, right, paramTypes, doc) {
    const a = { name, type: 'any', visibility: name.startsWith('#') || name.startsWith('_') ? '-' : '+', isStatic: false, init: 'none', multiplicity: '' };
    if (doc && doc.type) a.type = doc.type;
    if (!right) return a;
    if (right.type === 'NewExpression') {
      const n = exprName(right.callee);
      a.type = a.type === 'any' ? n : a.type; a.init = ['Map', 'Set', 'Date', 'Error', 'WeakMap', 'WeakSet', 'Promise', 'RegExp'].includes(n) ? 'builtin' : 'new';
      if (n === 'Map' || n === 'Set') a.multiplicity = '*';
    } else if (right.type === 'ArrayExpression') { if (a.type === 'any') a.type = 'Array'; a.multiplicity = '*'; a.init = 'literal'; }
    else if (right.type === 'ObjectExpression') { if (a.type === 'any') a.type = 'Object'; a.init = 'literal'; }
    else if (right.type === 'Literal') { if (a.type === 'any') a.type = right.regex ? 'RegExp' : right.value === null ? 'null' : typeof right.value; a.init = 'literal'; }
    else if (right.type === 'TemplateLiteral') { if (a.type === 'any') a.type = 'string'; a.init = 'literal'; }
    else if (right.type === 'Identifier' && paramTypes && right.name in paramTypes) {
      a.init = 'param'; a.paramName = right.name; if (a.type === 'any' && paramTypes[right.name]) a.type = paramTypes[right.name];
    } else if (right.type === 'LogicalExpression' && right.left.type === 'Identifier' && paramTypes && right.left.name in paramTypes) {
      a.init = 'param'; a.paramName = right.left.name; if (a.type === 'any' && paramTypes[right.left.name]) a.type = paramTypes[right.left.name];
    }
    return a;
  }

  function collectThisAssignments(fnNode, attrs, paramTypes) {
    const visit = (n) => {
      if (n.type === 'AssignmentExpression' && n.operator === '=' && n.left.type === 'MemberExpression'
        && n.left.object.type === 'ThisExpression' && !n.left.computed) {
        const nm = n.left.property.type === 'PrivateIdentifier' ? `#${n.left.property.name}` : n.left.property.name;
        if (nm && !attrs.has(nm)) attrs.set(nm, inferAttr(nm, n.right, paramTypes, jsdoc(n)));
        else if (nm && attrs.get(nm).init === 'none') attrs.set(nm, inferAttr(nm, n.right, paramTypes, jsdoc(n)));
      }
      if (FN.has(n.type) && n !== fnNode && n.type === 'FunctionDeclaration') return;
      for (const c of children(n)) visit(c);
    };
    if (fnNode.body) visit(fnNode.body);
  }

  function extractClass(node, hint) {
    const name = (node.id && node.id.name) || hint || 'AnonymousClass';
    const cls = {
      name, kind: 'class', isAbstract: false, extends: [], implements: [], attributes: [], methods: [],
      file: filePath, line: node.loc.start.line, endLine: node.loc.end.line,
    };
    if (node.superClass) { const s = exprName(node.superClass); if (s) cls.extends.push(s); }
    const attrs = new Map();
    for (const el of node.body.body) {
      if (el.type === 'MethodDefinition') {
        const keyName = el.key.type === 'PrivateIdentifier' ? `#${el.key.name}` : (el.key.name || String(el.key.value));
        const kind = el.kind === 'constructor' ? 'constructor' : el.kind === 'get' ? 'getter' : el.kind === 'set' ? 'setter' : 'method';
        const m = unit(el.value, keyName, {
          lineNode: el, docNode: el,
          fields: {
            kind, isStatic: el.static, visibility: keyName.startsWith('#') || keyName.startsWith('_') ? '-' : '+',
            className: name, isAbstract: isNotImplemented(el.value),
          },
        });
        cls.methods.push(m);
        if (m.isAbstract) cls.isAbstract = true;
        const paramTypes = {};
        for (const p of m.params) paramTypes[p.name] = p.type;
        if (kind === 'constructor') {
          const b = el.value.body && el.value.body.body;
          if (b && b.some((s) => s.type === 'IfStatement' && /new\.target/.test(src.slice(s.start, s.end)) && /throw/.test(src.slice(s.start, s.end)))) cls.isAbstract = true;
        }
        collectThisAssignments(el.value, attrs, kind === 'constructor' ? paramTypes : null);
      } else if (el.type === 'PropertyDefinition') {
        const nm = el.key.type === 'PrivateIdentifier' ? `#${el.key.name}` : (el.key.name || String(el.key.value));
        const a = inferAttr(nm, el.value, null, jsdoc(el));
        a.isStatic = el.static; a.line = el.loc.start.line;
        if (el.value && FN.has(el.value.type)) {
          cls.methods.push(unit(el.value, nm, { lineNode: el, fields: { kind: 'method', isStatic: el.static, className: name, visibility: a.visibility } }));
        } else attrs.set(nm, a);
      }
    }
    cls.attributes = [...attrs.values()];
    return cls;
  }

  // ---- collect top-level units (classes, functions, legacy constructor functions) ----
  const protoMethods = new Map();      // ClassName -> [ {name, node} ]
  const candidateFns = [];             // function declarations that might be legacy "classes"

  function addFunction(fnNode, name, lineNode) {
    candidateFns.push({ fnNode, name, lineNode: lineNode || fnNode });
  }

  function collect(node) {
    if (!node) return;
    switch (node.type) {
      case 'ClassDeclaration': classes.push(extractClass(node)); return;
      case 'FunctionDeclaration': if (node.id) addFunction(node, node.id.name); return;
      case 'ExportNamedDeclaration': case 'ExportDefaultDeclaration':
        if (node.declaration) {
          if (node.declaration.type === 'ClassDeclaration' || node.declaration.type === 'ClassExpression') classes.push(extractClass(node.declaration, 'DefaultExport'));
          else collect(node.declaration);
        }
        return;
      case 'VariableDeclaration':
        for (const d of node.declarations) {
          if (!d.init) continue;
          if (d.id.type === 'Identifier') {
            if (d.init.type === 'ClassExpression') classes.push(extractClass(d.init, d.id.name));
            else if (FN.has(d.init.type)) addFunction(d.init, d.id.name, d);
            else if (d.init.type === 'CallExpression' && FN.has(d.init.callee.type)) collect(d.init.callee.body);
            else if (d.init.type === 'ObjectExpression') objectMethods(d.init, d.id.name);
          }
        }
        return;
      case 'ExpressionStatement': {
        const e = node.expression;
        if (e.type === 'AssignmentExpression') {
          const l = e.left;
          // Foo.prototype.bar = function() {}
          if (l.type === 'MemberExpression' && l.object.type === 'MemberExpression' && l.object.property && l.object.property.name === 'prototype' && FN.has(e.right.type)) {
            const cn = exprNameRoot(l.object.object);
            if (!protoMethods.has(cn)) protoMethods.set(cn, []);
            protoMethods.get(cn).push({ name: l.property.name || String(l.property.value), node: e.right, line: node.loc.start.line });
          } else if (e.right.type === 'ClassExpression') classes.push(extractClass(e.right, exprName(l)));
          else if (FN.has(e.right.type)) addFunction(e.right, exprName(l), node);
          else if (e.right.type === 'ObjectExpression') objectMethods(e.right, exprName(l));
        } else if (e.type === 'CallExpression') {
          const c = e.callee;
          if (FN.has(c.type) && c.body) collect(c.body);               // IIFE
          else if (c.type === 'MemberExpression' && c.object.type === 'FunctionExpression') collect(c.object.body);
        }
        return;
      }
      case 'BlockStatement': case 'Program': for (const s of node.body) collect(s); return;
      case 'IfStatement': collect(node.consequent); collect(node.alternate); return;
      case 'TryStatement': collect(node.block); return;
      default: return;
    }
  }
  function exprNameRoot(e) { return e.type === 'Identifier' ? e.name : exprName(e); }
  function objectMethods(obj, owner) {
    for (const p of obj.properties) {
      if (p.type !== 'Property' || !p.value) continue;
      if (FN.has(p.value.type)) {
        const nm = p.key.name || String(p.key.value);
        functions.push(unit(p.value, owner ? `${owner}.${nm}` : nm, { lineNode: p }));
      }
    }
  }
  collect(ast);

  // Decide which functions are legacy constructor-style classes
  for (const f of candidateFns) {
    const hasProto = protoMethods.has(f.name);
    const thisAttrs = new Map();
    if (/^[A-Z]/.test(f.name) && f.fnNode.type !== 'ArrowFunctionExpression') {
      const paramTypes = {};
      for (const p of f.fnNode.params) paramTypes[paramName(p)] = jsdoc(f.fnNode).params[paramName(p)] || '';
      collectThisAssignments(f.fnNode, thisAttrs, paramTypes);
    }
    if (hasProto || thisAttrs.size > 0) {
      const cls = {
        name: f.name, kind: 'class', isAbstract: false, extends: [], implements: [], attributes: [...thisAttrs.values()],
        methods: [], file: filePath, line: f.lineNode.loc.start.line, endLine: f.fnNode.loc.end.line,
      };
      cls.methods.push(unit(f.fnNode, 'constructor', { lineNode: f.lineNode, fields: { kind: 'constructor', className: f.name } }));
      for (const pm of protoMethods.get(f.name) || []) {
        cls.methods.push(unit(pm.node, pm.name, { fields: { kind: 'method', className: f.name, visibility: pm.name.startsWith('_') ? '-' : '+' } }));
      }
      classes.push(cls);
    } else {
      functions.push(unit(f.fnNode, f.name, { lineNode: f.lineNode }));
    }
  }
  return { classes, functions };
}

module.exports = { parseJs };
