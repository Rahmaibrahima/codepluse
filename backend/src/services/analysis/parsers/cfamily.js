'use strict';
const { codeLinesIn, lineIndex, matchBrace, splitTopLevel, stripAngles } = require('../util');

const NOT_MAGIC = new Set([0, 1, 2, -1, 10, 100]);
const MOD_RE = /^\s*(public|protected|private|internal|static|abstract|final|virtual|override|sealed|async|extern|readonly|const|constexpr|inline|explicit|synchronized|native|default|new|unsafe|partial|volatile|friend|mutable|transient|strictfp|export|required|implicit|event|noexcept|\[\[\w+\]\])\b/;
const SKIP_START = /^\s*(using|typedef|import|package|static_assert|goto|return|delete|throw|else|delegate|#)/;
const KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'sizeof', 'else', 'foreach', 'using', 'lock', 'new', 'delete', 'throw', 'typeof', 'nameof']);
const CONTROL_RE = /^\s*(?:else\b|(?:if|for|foreach|while|switch|try|catch|finally|do|using|lock|synchronized|unsafe|checked|fixed)\b)/;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function analyzeBodyText(text, lang) {
  let cc = 1;
  const re = lang === 'csharp'
    ? /\b(?:if|for|foreach|while|case|catch)\b|&&|\|\||\?\?|(?<=[\s)\]])\?(?![?.\[])/g
    : /\b(?:if|for|while|case|catch)\b|&&|\|\||(?<=[\s)\]])\?(?![?.\[])/g;
  const matches = text.match(re);
  if (matches) cc += matches.length;

  let depth = 0; let max = 0; let paren = 0; let lastB = -1;
  const stack = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '(') paren++;
    else if (c === ')') paren = Math.max(0, paren - 1);
    else if (c === '{') {
      const ctl = CONTROL_RE.test(text.slice(lastB + 1, i));
      stack.push(ctl);
      if (ctl) { depth++; if (depth > max) max = depth; }
      lastB = i;
    } else if (c === '}') { if (stack.pop()) depth--; lastB = i; paren = 0; }
    else if (c === ';' && paren === 0) lastB = i;
  }

  let magic = 0;
  for (const line of text.split('\n')) {
    if (/\b(const|final|static|readonly|constexpr|enum)\b/.test(line)) continue;
    for (const m of line.matchAll(/(?<![\w.])(\d+\.?\d*(?:[eE][+-]?\d+)?)[fFdDlLuU]{0,2}(?![\w.])/g)) if (!NOT_MAGIC.has(parseFloat(m[1]))) magic++;
  }
  const creates = new Set();
  for (const m of text.matchAll(/\bnew\s+([A-Z]\w*)/g)) creates.add(m[1]);
  for (const m of text.matchAll(/make_(?:shared|unique)\s*<\s*(?:[\w:]+::)?(\w+)/g)) creates.add(m[1]);
  return { complexity: cc, maxNesting: max, magic, creates: [...creates] };
}

function classify(rhs, ctorParams) {
  const r = (rhs || '').trim();
  if (!r) return 'none';
  if (/\bnew\b|make_unique|make_shared/.test(r)) return 'new';
  if (ctorParams && ctorParams.includes(r.replace(/^std::move\(|\)$/g, '').trim())) return 'param';
  return 'literal';
}

function inferInits(cls, ctors, onlyUnset) {
  const assigns = new Map();
  for (const c of ctors) {
    const params = c.params.map((p) => p.name);
    for (const m of (c._body || '').matchAll(/(?:\bthis\s*(?:\.|->)\s*)?\b([A-Za-z_]\w*)\s*=\s*([^;=][^;]*);/g)) assigns.set(m[1], { rhs: m[2], params });
    for (const m of (c._initList || '').matchAll(/\b([A-Za-z_]\w*)\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g)) assigns.set(m[1], { rhs: m[2], params });
  }
  for (const a of cls.attributes) {
    if (onlyUnset && a.init !== 'none') continue;
    const bare = a.name.replace(/^(m_|_)/, '').replace(/_$/, '');
    const as = assigns.get(a.name) || assigns.get(bare) || assigns.get(`_${bare}`);
    if (as) { const k = classify(as.rhs, as.params); if (k !== 'none') a.init = k; }
  }
}

function parseCFamily(src, masked, lang, filePath, kinds) {
  const lineOf = lineIndex(src);
  const classes = [];
  const functions = [];
  const isJava = lang === 'java';
  const isCpp = lang === 'cpp';
  const isCs = lang === 'csharp';

  // ---------- splitting a scope into "items": header + optional {body} ----------
  function removeParens(s) { let o = ''; let d = 0; for (const c of s) { if (c === '(') d++; else if (c === ')') d--; else if (d === 0) o += c; } return o; }
  function splitItems(start, end) {
    const items = [];
    let i = start; let hs = start; let paren = 0; let bracket = 0;
    while (i < end) {
      const c = masked[i];
      if (c === '(') paren++;
      else if (c === ')') paren = Math.max(0, paren - 1);
      else if (c === '[') bracket++;
      else if (c === ']') bracket = Math.max(0, bracket - 1);
      else if (c === ';' && paren === 0) {
        items.push({ hs, header: masked.slice(hs, i), end: i, body: null });
        hs = i + 1; bracket = 0;
      } else if (c === '{' && paren === 0) {
        const header = masked.slice(hs, i);
        const close = matchBrace(masked, i, end);
        const flat = removeParens(header);
        const hasInit = /(^|[^=!<>+\-*/%&|^])=(?![=>])/.test(flat);
        let p = i - 1; while (p > hs && /\s/.test(masked[p])) p--;
        if (isCpp && /[\w>]/.test(masked[p]) && /\)\s*:(?!:)/.test(header)) { i = close + 1; continue; } // ctor init-list brace init
        if (hasInit) {
          let j = close + 1; let d = 0;
          while (j < end && !(masked[j] === ';' && d === 0)) { if ('{('.includes(masked[j])) d++; else if ('})'.includes(masked[j])) d--; j++; }
          items.push({ hs, header, end: j, body: null, init: true });
          hs = j + 1; i = j + 1; continue;
        }
        const item = { hs, header, end: close, body: [i + 1, close] };
        const tail = /^\s*=\s*[^;]*;/.exec(masked.slice(close + 1, Math.min(end, close + 400)));
        if (tail) { item.initRaw = src.slice(close + 1, close + 1 + tail[0].length).replace(/^\s*=\s*/, '').replace(/;$/, ''); i = close + tail[0].length; hs = i + 1; i++; items.push(item); continue; }
        items.push(item);
        hs = close + 1; i = close + 1; continue;
      }
      i++;
    }
    return items;
  }

  // ---------- header cleaning ----------
  function removeTemplatePrefix(h) {
    const m = /^\s*template\s*</.exec(h);
    if (!m) return h;
    let d = 0; let i = m[0].length - 1;
    for (; i < h.length; i++) { if (h[i] === '<') d++; else if (h[i] === '>') { d--; if (d === 0) break; } }
    return h.slice(i + 1);
  }
  function clean(h) {
    let s = h;
    s = removeTemplatePrefix(s);
    s = s.replace(/@(?!interface)[A-Za-z_][\w.]*(\s*\((?:[^()]|\([^()]*\))*\))?/g, ' ');       // Java annotations
    s = s.replace(/^\s*(\[[^\]]*\]\s*)+/, ' ');                                              // C# attributes
    s = s.replace(/\[\[[^\]]*\]\]/g, ' ').replace(/__declspec\s*\([^)]*\)/g, ' ').replace(/\b(Q_INVOKABLE|Q_OBJECT|Q_SIGNALS|Q_SLOTS)\b/g, ' ');
    return s;
  }

  // ---------- type declaration ----------
  function detectType(rawHeader) {
    let h = clean(rawHeader);
    const enumClass = /\benum\s+(?:class|struct)\s+([A-Za-z_]\w*)/.exec(h);
    let kw; let name; let kind;
    const parenAt = h.indexOf('(');
    if (enumClass) { kind = 'enum'; name = enumClass[1]; kw = enumClass; }
    else {
      kw = /\b(class|interface|enum|struct|record|union|@interface)\s+([A-Za-z_]\w*)/.exec(stripAngles(h));
      if (!kw) return null;
      if (kw[1] === 'record' && !isJava && !isCs) return null;
      kind = kw[1] === '@interface' ? 'interface' : kw[1] === 'record' ? 'class' : kw[1] === 'union' ? 'struct' : kw[1];
      name = kw[2];
      const idx = h.search(new RegExp(`\\b${kw[1] === '@interface' ? '@interface' : kw[1]}\\s+${name}\\b`));
      if (parenAt !== -1 && idx > parenAt && kw[1] !== 'record') return null;
    }
    const hs = stripAngles(h);
    const at = hs.search(new RegExp(`\\b${esc(name)}\\b`));
    const mods = hs.slice(0, Math.max(0, at));
    let after = hs.slice(at + name.length).replace(/\bwhere\b[\s\S]*$/, '').replace(/\bpermits\b[\s\S]*$/, '');
    const recordParams = kw && kw[1] === 'record' ? (/\(([^)]*)\)/.exec(after) || [])[1] : null;
    after = after.replace(/\([^)]*\)/g, '');
    const out = { name, kind, isAbstract: /\babstract\b/.test(mods), extends: [], implements: [], recordParams };
    const last = (n) => n.trim().split(/::|\./).pop().trim();
    if (isJava) {
      const ex = /\bextends\s+([^{]*?)(?=\bimplements\b|$)/.exec(after);
      const im = /\bimplements\s+([^{]*)/.exec(after);
      if (ex) out.extends = ex[1].split(',').map(last).filter(Boolean);
      if (im) out.implements = im[1].split(',').map(last).filter(Boolean);
    } else {
      const ci = after.search(/:(?!:)/);
      if (ci !== -1) {
        const names = after.slice(ci + 1).split(',').map((b) => last(b.replace(/\b(public|private|protected|virtual|final)\b/g, ''))).filter(Boolean);
        if (isCs && kind !== 'interface') {
          for (const n of names) { if (/^I[A-Z]/.test(n)) out.implements.push(n); else out.extends.push(n); }
        } else out.extends = names;
      }
    }
    return out;
  }

  // ---------- member parsing ----------
  function topLevelIndex(h, ch) {
    let d = 0;
    for (let i = 0; i < h.length; i++) {
      const c = h[i];
      if (c === '(' || c === '[') d++; else if (c === ')' || c === ']') d--;
      else if (d === 0 && c === ch) {
        if (ch === '=' && (h[i + 1] === '=' || h[i + 1] === '>' || '!<>+-*/%&|^'.includes(h[i - 1] || ''))) continue;
        return i;
      }
    }
    return -1;
  }
  function consumeMods(s, defaults) {
    const f = { visibility: defaults.visibility, isStatic: false, isAbstract: false, isConst: false, isVirtual: false };
    let m; let rest = s;
    while ((m = MOD_RE.exec(rest))) {
      const w = m[1];
      if (w === 'public') f.visibility = '+'; else if (w === 'private') f.visibility = '-'; else if (w === 'protected') f.visibility = '#'; else if (w === 'internal') f.visibility = '~';
      else if (w === 'static') f.isStatic = true; else if (w === 'abstract') f.isAbstract = true; else if (w === 'virtual') f.isVirtual = true;
      else if (w === 'const' || w === 'final' || w === 'readonly' || w === 'constexpr') f.isConst = true;
      rest = rest.slice(m[0].length);
    }
    return { f, rest: rest.trim() };
  }
  function parseParams(text) {
    const out = [];
    for (let p of splitTopLevel(text)) {
      p = p.replace(/@\w+(\([^)]*\))?/g, '').replace(/^\s*\[[^\]]*\]\s*/, '').trim();
      if (!p || p === 'void' || p === '...') continue;
      const eq = topLevelIndex(p, '=');
      if (eq !== -1) p = p.slice(0, eq).trim();
      p = p.replace(/\b(final|ref|out|in|params|this|const|volatile|register)\b/g, ' ').replace(/\s+/g, ' ').trim();
      const m = /^(.*?)([A-Za-z_]\w*)\s*((?:\[[^\]]*\])*)$/.exec(p);
      if (m && m[1].trim()) out.push({ name: m[2], type: (m[1].trim() + (m[3] ? '[]' : '')).trim() });
      else out.push({ name: '', type: p });
    }
    return out;
  }
  function parseMethod(h, it, cls, access) {
    const p = h.indexOf('(');
    const pre = h.slice(0, p).trim();
    const nameM = /(~?[A-Za-z_]\w*|operator\s*(?:\(\)|\[\]|[^\s\w(]+|\w+))\s*$/.exec(pre);
    if (!nameM) return null;
    const name = nameM[1].replace(/\s+/g, '');
    if (KEYWORDS.has(name)) return null;
    let before = pre.slice(0, nameM.index).trim();
    let qualifier = null;
    const q = /([A-Za-z_]\w*)\s*(?:<[^>]*>)?\s*::\s*$/.exec(before);
    if (q) { qualifier = q[1]; before = before.slice(0, q.index).trim(); }
    let depth = 0; let close = -1;
    for (let k = p; k < h.length; k++) { if (h[k] === '(') depth++; else if (h[k] === ')') { depth--; if (depth === 0) { close = k; break; } } }
    if (close === -1) return null;
    const paramText = h.slice(p + 1, close);
    const post = h.slice(close + 1);
    const { f, rest } = consumeMods(before, { visibility: access });
    const returnType = rest;
    const className = cls ? cls.name : qualifier;
    const isCtor = !returnType && (name === className || name === `~${className}`) ;
    if (!returnType && !isCtor) return null;                           // macro / unknown construct
    if (cls && it.header.includes('operator') && /operator\s*(implicit|explicit)/.test(it.header)) return null;
    const pure = /=\s*0\s*(?:$|;)/.test(post.trim());
    const bodyText = it.body ? masked.slice(it.body[0], it.body[1])
      : (/=>/.test(post) ? post.slice(post.indexOf('=>') + 2) : null);
    const kind = name.startsWith('~') ? 'destructor' : isCtor ? 'constructor' : 'method';
    const abstract = f.isAbstract || pure || (cls && cls.kind === 'interface' && !it.body && !/=>/.test(post) && !f.isStatic && !/\bdefault\b/.test(before));
    const pos = it.header.search(new RegExp(`(?<![\\w])${esc(name)}\\s*\\(`));
    const line = lineOf(it.hs + Math.max(0, pos));
    const endLine = it.body ? lineOf(it.body[1]) : line;
    const info = bodyText != null ? analyzeBodyText(bodyText, lang) : { complexity: null, maxNesting: 0, magic: 0, creates: [] };
    const initList = isCtor && it.body ? post.slice(0, post.length) : '';
    return {
      qualifier,
      method: {
        name, kind, visibility: f.visibility, isStatic: f.isStatic, isAbstract: !!abstract, isVirtual: f.isVirtual,
        returnType: kind === 'method' ? returnType : '', params: parseParams(paramText), className: className || undefined,
        line, endLine, loc: bodyText != null ? codeLinesIn(kinds, line, endLine) : 0,
        complexity: info.complexity, maxNesting: info.maxNesting, creates: info.creates, magic: info.magic,
        _body: bodyText || '', _initList: initList,
      },
    };
  }

  function parseField(h, it, cls, access, out) {
    const eqAt = topLevelIndex(h, '=');
    const arrow = h.indexOf('=>');
    let decl = arrow !== -1 && (eqAt === -1 || arrow < eqAt) ? h.slice(0, arrow) : h;
    const { f, rest } = consumeMods(decl, { visibility: access });
    const parts = splitTopLevel(rest);
    if (!parts.length) return;
    const initOf = (txt) => { const e = topLevelIndex(txt, '='); return e === -1 ? { left: txt, init: '' } : { left: txt.slice(0, e), init: txt.slice(e + 1) }; };
    const first = initOf(parts[0]);
    const m = /^(.*?[\w>\]*&])\s*([*&]*)\s*([A-Za-z_]\w*)\s*((?:\[[^\]]*\]\s*)*)$/.exec(first.left.trim());
    if (!m) return;
    let baseType = m[1].trim();
    if (!baseType || /^(class|struct|enum|union|typename|return)$/.test(baseType) || KEYWORDS.has(m[3])) return;
    const mk = (type, name, arr, initTxt, ptr) => ({
      name, type: (type + (ptr || '') + (arr ? '[]' : '')).trim(), visibility: f.visibility, isStatic: f.isStatic, isConst: f.isConst,
      isProperty: !!(it.body), initRaw: (initTxt || '').trim(), multiplicity: arr ? '*' : '',
    });
    out.push(mk(baseType, m[3], m[4], first.init || (it.initRaw || ''), m[2]));
    for (const extra of parts.slice(1)) {
      const e = initOf(extra);
      const mm = /^([*&\s]*)([A-Za-z_]\w*)\s*((?:\[[^\]]*\]\s*)*)$/.exec(e.left.trim());
      if (mm) out.push(mk(baseType, mm[2], mm[3], e.init, mm[1].replace(/\s/g, '')));
    }
  }

  function parseEnumBody(cls, start, end) {
    let i = start; let depth = 0; let cur = ''; const consts = [];
    for (; i < end; i++) {
      const c = masked[i];
      if ('({['.includes(c)) depth++; else if (')}]'.includes(c)) depth--;
      if (c === ';' && depth === 0) break;
      if (c === ',' && depth === 0) { consts.push(cur); cur = ''; } else if (depth === 0) cur += c;
    }
    consts.push(cur);
    for (const s of consts) {
      const m = /([A-Za-z_]\w*)/.exec(s.replace(/\[[^\]]*\]/g, ''));
      if (m) cls.attributes.push({ name: m[1], type: '', visibility: '+', isStatic: true, isEnumValue: true, init: 'none', multiplicity: '' });
    }
    return i < end ? i + 1 : end;
  }

  function parseType(it, outer) {
    const info = detectType(it.header);
    if (!info || !it.body) return null;
    const cls = {
      name: info.name, kind: info.kind, isAbstract: info.isAbstract, extends: info.extends, implements: info.implements,
      attributes: [], methods: [], file: filePath, outer: outer ? outer.name : undefined,
      line: lineOf(it.hs + Math.max(0, it.header.search(/\b(class|interface|enum|struct|record|union|@interface)\b/))), endLine: lineOf(it.body[1]),
    };
    const defaultAccess = isCpp ? (cls.kind === 'struct' ? '+' : '-') : isJava ? '~' : cls.kind === 'interface' ? '+' : '-';
    if (cls.kind === 'struct' && isCs) cls.kind = 'struct';
    classes.push(cls);
    let from = it.body[0];
    if (info.recordParams) for (const p of parseParams(info.recordParams)) cls.attributes.push({ name: p.name, type: p.type, visibility: '-', isStatic: false, init: 'param', multiplicity: '' });
    if (cls.kind === 'enum') { from = parseEnumBody(cls, from, it.body[1]); if (!isJava) return cls; }
    parseMembers(cls, from, it.body[1], defaultAccess);
    // C++: a class made only of pure virtual methods behaves as an interface
    if (isCpp && cls.methods.length && cls.attributes.length === 0 && cls.methods.every((m) => m.isAbstract || m.kind === 'destructor')) cls.kind = 'interface';
    if (isCpp && cls.methods.some((m) => m.isAbstract)) cls.isAbstract = true;
    finalizeInits(cls);
    return cls;
  }

  function parseMembers(cls, start, end, defaultAccess) {
    let access = defaultAccess;
    for (const it of splitItems(start, end)) {
      let header = it.header;
      let m;
      while ((m = /^\s*(public|private|protected)\s*(?:slots|signals)?\s*:(?!:)/.exec(header))) {
        access = m[1] === 'public' ? '+' : m[1] === 'private' ? '-' : '#';
        header = header.slice(m[0].length);
      }
      const h = clean(header).replace(/\s+/g, ' ').trim();
      if (!h || SKIP_START.test(h) || /^(namespace)\b/.test(h)) continue;
      if (/^(static|public|private|protected)?\s*$/.test(h) && it.body) continue;           // static / instance init block
      if (it.body && detectType(h)) { parseType({ ...it, header }, cls); continue; }
      if (!it.body && /\b(class|struct|enum|union)\s+\w+\s*$/.test(h) && !/[=(]/.test(h)) continue;       // forward decl / friend class
      const p = h.indexOf('(');
      const eq = topLevelIndex(h, '=');
      const arrow = h.indexOf('=>');
      const isFieldInit = eq !== -1 && (p === -1 || eq < p);
      if (p !== -1 && !isFieldInit && !(arrow !== -1 && arrow < p)) {
        const r = parseMethod(h, { ...it, header: h.length === it.header.length ? it.header : header }, cls, access);
        if (r) cls.methods.push(r.method);
        continue;
      }
      const attrs = [];
      parseField(h, it, cls, access, attrs);
      for (const a of attrs) cls.attributes.push(a);
    }
  }

  function finalizeInits(cls) {
    for (const a of cls.attributes) {
      if (a.init) continue;
      a.init = a.initRaw ? classify(a.initRaw, null) : 'none';
    }
    inferInits(cls, cls.methods.filter((m) => m.kind === 'constructor'), true);
    for (const a of cls.attributes) delete a.initRaw;
    for (const m of cls.methods) { delete m._body; delete m._initList; }
  }

  // ---------- top-level scan ----------
  function scanScope(start, end) {
    for (const it of splitItems(start, end)) {
      const h = clean(it.header).replace(/\s+/g, ' ').trim();
      if (!h) continue;
      if (it.body && (/^(inline\s+)?namespace\b/.test(h) || /^extern\s*"[^"]*"\s*$/.test(h) || /^extern\s*$/.test(h))) { scanScope(it.body[0], it.body[1]); continue; }
      if (it.body && detectType(h)) { parseType({ ...it, header: it.header }, null); continue; }
      if (it.body && h.includes('(') && isCpp) {
        const r = parseMethod(h, it, null, '+');
        if (!r) continue;
        const fn = r.method;
        if (r.qualifier) { fn.className = r.qualifier; fn.isImpl = true; fn.file = filePath; }
        else { fn.kind = 'function'; delete fn._body; delete fn._initList; }
        functions.push(fn);
      }
    }
  }

  scanScope(0, masked.length);
  return { classes, functions };
}

module.exports = { parseCFamily, inferInits };
