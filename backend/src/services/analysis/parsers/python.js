'use strict';
const { codeLinesIn, splitTopLevel, visibilityFromName } = require('../util');

const CONTROL = /^(if|elif|else|for|while|try|except|finally|with|match|case|async\s+for|async\s+with)\b/;
const BRANCH_WORDS = /\b(if|elif|for|while|except|and|or|case)\b/g;
const NOT_MAGIC = new Set(['0', '1', '2', '-1', '10', '100']);

function indentOf(line) {
  let n = 0;
  for (const ch of line) { if (ch === ' ') n++; else if (ch === '\t') n += 4; else break; }
  return n;
}

function parsePython(src, filePath, kinds, masked) {
  const raw = src.split('\n');
  const mk = masked.split('\n');
  const N = raw.length;
  const classes = [];
  const functions = [];

  const isBlank = (i) => !mk[i].trim();
  // end line (index, inclusive) of a block that starts at header line `start` with indent `ind`
  function blockEnd(start, ind) {
    let last = start;
    for (let i = start + 1; i < N; i++) {
      if (isBlank(i)) continue;
      if (indentOf(mk[i]) <= ind) break;
      last = i;
    }
    return last;
  }
  // join a header that may span several lines (balanced parentheses) -> {text(raw), masked, endIdx}
  function readHeader(i) {
    let txt = raw[i]; let mtxt = mk[i]; let j = i;
    const bal = (s) => { let b = 0; for (const c of s) { if ('([{'.includes(c)) b++; else if (')]}'.includes(c)) b--; } return b; };
    while (bal(mtxt) > 0 && j + 1 < N) { j++; txt += ` ${raw[j].trim()}`; mtxt += ` ${mk[j].trim()}`; }
    return { text: txt, masked: mtxt, endIdx: j };
  }

  function typeFromAnnotation(a) { return (a || '').trim().replace(/^["']|["']$/g, ''); }

  function parseParams(text) {
    const params = [];
    for (const p of splitTopLevel(text)) {
      let s = p.trim();
      if (!s || s === '*' || s === '/') continue;
      s = s.replace(/^\*{1,2}/, '');
      const eq = s.indexOf('=');
      const noDefault = eq === -1 ? s : s.slice(0, eq);
      const [name, ...rest] = noDefault.split(':');
      params.push({ name: name.trim(), type: typeFromAnnotation(rest.join(':')) });
    }
    return params;
  }

  function analyzeBody(from, to, baseIndent) {
    // from/to are line indices (inclusive) of the body
    let cc = 1; let max = 0; let magic = 0;
    const stack = [];
    const creates = new Set();
    for (let i = from; i <= to; i++) {
      const m = mk[i];
      if (!m.trim()) continue;
      const ind = indentOf(m);
      const t = m.trim();
      while (stack.length && stack[stack.length - 1] >= ind) stack.pop();
      if (CONTROL.test(t)) stack.push(ind);
      if (stack.length > max) max = stack.length;
      const words = t.match(BRANCH_WORDS);
      if (words) cc += words.length;
      for (const c of raw[i].matchAll(/\b([A-Z][A-Za-z0-9_]*)\s*\(/g)) creates.add(c[1]);
      if (!/^\s*[A-Z_][A-Z0-9_]*\s*=/.test(m)) {
        for (const n of t.matchAll(/(?<![\w.])-?\d+(?:\.\d+)?(?![\w.])/g)) if (!NOT_MAGIC.has(n[0])) magic++;
      }
    }
    return { complexity: cc, maxNesting: max, creates: [...creates], magic };
  }

  function parseDef(i, className, decorators, decoStart) {
    const hdr = readHeader(i);
    const m = /^(\s*)(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/.exec(hdr.masked);
    if (!m) return null;
    const ind = m[1].length;
    const open = hdr.text.indexOf('(', hdr.text.indexOf('def'));
    let depth = 0; let close = -1;
    for (let k = open; k < hdr.masked.length; k++) {
      if ('([{'.includes(hdr.masked[k])) depth++;
      else if (')]}'.includes(hdr.masked[k])) { depth--; if (depth === 0) { close = k; break; } }
    }
    const params = parseParams(hdr.text.slice(open + 1, close));
    const after = hdr.text.slice(close + 1);
    const ret = /->\s*([^:]+):/.exec(after);
    const end = blockEnd(hdr.endIdx, ind);
    const name = m[2];
    const body = analyzeBody(hdr.endIdx + 1, end, ind);
    const decos = decorators.map((d) => d.replace(/^@/, '').split('(')[0].trim());
    const isStatic = decos.includes('staticmethod');
    const isClassMethod = decos.includes('classmethod');
    const isProp = decos.includes('property');
    const isSetter = decos.some((d) => d.endsWith('.setter'));
    const isAbstract = decos.includes('abstractmethod') || (() => {
      const bodyTxt = mk.slice(hdr.endIdx + 1, end + 1).join('\n').trim();
      const rawBody = raw.slice(hdr.endIdx + 1, end + 1).join('\n');
      return /^(pass|\.\.\.)?$/.test(bodyTxt) && /NotImplemented|abstract|^\s*(pass|\.\.\.)\s*$/m.test(rawBody) && className && /NotImplementedError/.test(rawBody);
    })() || /raise\s+NotImplementedError/.test(raw.slice(hdr.endIdx + 1, end + 1).join('\n'));
    const method = {
      name, kind: name === '__init__' ? 'constructor' : isProp ? 'getter' : isSetter ? 'setter' : className ? 'method' : 'function',
      visibility: name.startsWith('__') && name.endsWith('__') ? '+' : visibilityFromName(name),
      isStatic: isStatic || isClassMethod, isAbstract, className: className || undefined,
      returnType: ret ? typeFromAnnotation(ret[1]) : '',
      params: params.filter((p, idx) => !(className && idx === 0 && !isStatic && ['self', 'cls'].includes(p.name))),
      line: (decoStart === undefined ? i : decoStart) + 1, endLine: end + 1,
      complexity: body.complexity, maxNesting: body.maxNesting, creates: body.creates, magic: body.magic,
    };
    method.loc = codeLinesIn(kinds, method.line, method.endLine);
    return { method, endIdx: end, bodyFrom: hdr.endIdx + 1, bodyTo: end };
  }

  function parseClass(i) {
    const hdr = readHeader(i);
    const m = /^(\s*)class\s+([A-Za-z_]\w*)\s*(?:\((.*)\))?\s*:/.exec(hdr.masked);
    if (!m) return null;
    const ind = m[1].length;
    const end = blockEnd(hdr.endIdx, ind);
    const name = m[2];
    const baseText = hdr.text.slice(hdr.text.indexOf('(') + 1, hdr.text.lastIndexOf(')'));
    let bases = m[3] !== undefined ? splitTopLevel(baseText).filter((b) => !b.includes('=')).map((b) => b.trim().split('.').pop().replace(/\[.*$/, '')) : [];
    let kind = 'class'; let isAbstract = false;
    if (bases.includes('ABC') || bases.includes('ABCMeta')) isAbstract = true;
    if (bases.includes('Protocol')) kind = 'interface';
    if (bases.some((b) => ['Enum', 'IntEnum', 'StrEnum', 'Flag', 'IntFlag'].includes(b))) kind = 'enum';
    bases = bases.filter((b) => !['object', 'ABC', 'ABCMeta', 'Protocol', 'Generic', 'Enum', 'IntEnum', 'StrEnum', 'Flag', 'IntFlag', 'NamedTuple', 'TypedDict'].includes(b));
    const cls = {
      name, kind, isAbstract, extends: bases, implements: [], attributes: [], methods: [],
      file: filePath, line: i + 1, endLine: end + 1,
    };
    // body indent
    let bodyInd = null;
    for (let k = hdr.endIdx + 1; k <= end; k++) if (!isBlank(k)) { bodyInd = indentOf(mk[k]); break; }
    const attrs = new Map();
    let decorators = []; let decoStart;
    const methodRanges = [];
    for (let k = hdr.endIdx + 1; k <= end; k++) {
      if (isBlank(k)) continue;
      const ind2 = indentOf(mk[k]);
      if (ind2 !== bodyInd) continue;
      const t = mk[k].trim();
      if (t.startsWith('@')) { if (!decorators.length) decoStart = k; decorators.push(raw[k].trim()); continue; }
      if (/^(async\s+)?def\s/.test(t)) {
        const r = parseDef(k, name, decorators, decorators.length ? decoStart : undefined);
        decorators = [];
        if (r) { cls.methods.push(r.method); methodRanges.push(r); k = r.endIdx; }
        continue;
      }
      if (/^class\s/.test(t)) { const inner = parseClass(k); if (inner) { classes.push(inner.cls); k = inner.endIdx; } decorators = []; continue; }
      decorators = [];
      // masked line has comments blanked but keeps its length, so this cuts a trailing "# comment" and keeps string values
      const code = raw[k].slice(0, mk[k].trimEnd().length).trim();
      const a = /^([A-Za-z_]\w*)\s*(?::\s*([^=]+?))?\s*(?:=\s*(.*))?$/.exec(code);
      if (a && !/^(pass|return|raise|import|from|del|global|nonlocal|assert|yield|print)\b/.test(a[1]) && (a[2] || a[3] !== undefined)) {
        let type = typeFromAnnotation(a[2]) || inferFromValue(a[3]);
        // `x: int` (annotated, not ClassVar) declares an instance field, as in dataclasses / NamedTuple / pydantic;
        // only plain assignments (`x = 1`) and ClassVar[...] are class (static) attributes
        const classVar = /^(typing\.)?ClassVar\b/.test(type);
        if (classVar) type = type.replace(/^(typing\.)?ClassVar\s*\[\s*(.*)\s*\]$/, '$2') || type;
        const isStatic = kind === 'enum' || !a[2] || classVar;
        const att = { name: a[1], type, visibility: visibilityFromName(a[1]), isStatic, init: classInit(a[3]), multiplicity: '' };
        if (kind === 'enum') att.isEnumValue = true;
        attrs.set(a[1], att);
      }
    }
    // instance attributes: self.x = ...
    for (const r of methodRanges) {
      const ctorParams = {};
      if (r.method.kind === 'constructor') for (const p of r.method.params) ctorParams[p.name] = p.type;
      for (let k = r.bodyFrom; k <= r.bodyTo; k++) {
        const mm = /^\s*self\.([A-Za-z_]\w*)\s*(?::\s*([^=]+?))?\s*=(?!=)\s*(.*)$/.exec(raw[k]);
        if (!mm) continue;
        const nm = mm[1];
        const rhs = (mm[3] || '').trim();
        const att = { name: nm, type: typeFromAnnotation(mm[2]), visibility: visibilityFromName(nm), isStatic: false, init: 'none', multiplicity: '' };
        const call = /^([A-Z][A-Za-z0-9_]*)\s*\(/.exec(rhs);
        if (call) { att.init = 'new'; if (!att.type) att.type = call[1]; }
        else if (/^(\[|list\(|set\(|dict\(|\{|deque\()/.test(rhs)) { att.init = 'literal'; if (!att.type) att.type = /^\[|list\(/.test(rhs) ? 'list' : /^set\(/.test(rhs) ? 'set' : 'dict'; att.multiplicity = '*'; }
        else if (/^[A-Za-z_]\w*$/.test(rhs) && rhs in ctorParams && r.method.kind === 'constructor') { att.init = 'param'; if (!att.type) att.type = ctorParams[rhs]; }
        else if (/^(\d|"|'|True|False|None|-)/.test(rhs)) { att.init = 'literal'; if (!att.type) att.type = inferFromValue(rhs); }
        const prev = attrs.get(nm);
        if (!prev || prev.isStatic || (prev.init === 'none' && att.init !== 'none')) attrs.set(nm, { ...att });
      }
    }
    cls.attributes = [...attrs.values()];
    return { cls, endIdx: end };
  }

  function inferFromValue(v) {
    if (v === undefined) return '';
    const s = v.trim();
    if (/^["']/.test(s)) return 'str';
    if (/^-?\d+$/.test(s)) return 'int';
    if (/^-?\d*\.\d+$/.test(s)) return 'float';
    if (/^(True|False)$/.test(s)) return 'bool';
    if (/^\[/.test(s)) return 'list';
    if (/^\{/.test(s)) return 'dict';
    return '';
  }
  function classInit(v) { return v === undefined ? 'none' : 'literal'; }

  // ---- top level scan ----
  let decorators = []; let decoStart;
  for (let i = 0; i < N; i++) {
    if (isBlank(i)) continue;
    if (indentOf(mk[i]) !== 0) continue;
    const t = mk[i].trim();
    if (t.startsWith('@')) { if (!decorators.length) decoStart = i; decorators.push(raw[i].trim()); continue; }
    if (/^class\s/.test(t)) {
      const r = parseClass(i);
      if (r) { classes.push(r.cls); i = r.endIdx; }
    } else if (/^(async\s+)?def\s/.test(t)) {
      const r = parseDef(i, null, decorators, decorators.length ? decoStart : undefined);
      if (r) { functions.push(r.method); i = r.endIdx; }
    }
    decorators = [];
  }
  return { classes, functions };
}

module.exports = { parsePython };
