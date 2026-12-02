'use strict';

/**
 * Replace comments and the *contents* of string literals with spaces (same length, newlines kept),
 * so structural scanning (braces, keywords, regexes) can't be fooled by text inside them.
 */
function mask(src, lang) {
  const n = src.length;
  const out = src.split('');
  const isPy = lang === 'python';
  const preproc = lang === 'cpp' || lang === 'csharp';
  const blank = (a, b) => { for (let k = a; k < b; k++) if (out[k] !== '\n' && out[k] !== '\r') out[k] = ' '; };
  let i = 0;
  let lineStart = true;

  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '\n') { lineStart = true; i++; continue; }
    if (lineStart && (c === ' ' || c === '\t' || c === '\r')) { i++; continue; }

    if (lineStart && c === '#' && preproc) {
      let j = i;
      while (j < n && !(src[j] === '\n' && src[j - 1] !== '\\')) j++;
      blank(i, j); i = j; continue;
    }
    if (i === 0 && c === '#' && d === '!') {
      let j = 0; while (j < n && src[j] !== '\n') j++;
      blank(0, j); i = j; continue;
    }
    lineStart = false;

    if (isPy) {
      if (c === '#') { let j = i; while (j < n && src[j] !== '\n') j++; blank(i, j); i = j; continue; }
      if ((c === '"' || c === "'")) {
        const triple = src.startsWith(c.repeat(3), i);
        if (triple) {
          const end = src.indexOf(c.repeat(3), i + 3);
          const stop = end === -1 ? n : end;
          blank(i + 3, stop); i = end === -1 ? n : end + 3; continue;
        }
        i = skipString(src, out, i, c, true, false); continue;
      }
      i++; continue;
    }

    // C-like and JS
    if (c === '/' && d === '/') { let j = i; while (j < n && src[j] !== '\n') j++; blank(i, j); i = j; continue; }
    if (c === '/' && d === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end === -1 ? n : end + 2;
      blank(i, stop); i = stop; continue;
    }
    if (lang === 'cpp' && c === 'R' && d === '"') {           // raw string R"delim( ... )delim"
      const m = /^R"([^()\s]{0,16})\(/.exec(src.slice(i, i + 24));
      if (m) {
        const closer = `)${m[1]}"`;
        const end = src.indexOf(closer, i + m[0].length);
        const stop = end === -1 ? n : end;
        blank(i + m[0].length, stop); i = end === -1 ? n : end + closer.length; continue;
      }
    }
    if (lang === 'csharp' && (c === '@' || c === '$') && (d === '"' || ((d === '@' || d === '$') && src[i + 2] === '"'))) {
      const q = src.indexOf('"', i);                          // verbatim / interpolated: "" is an escaped quote
      let j = q + 1;
      while (j < n) {
        if (src[j] === '"') { if (src[j + 1] === '"') { j += 2; continue; } break; }
        j++;
      }
      blank(q + 1, j); i = j + 1; continue;
    }
    if (c === '"') {
      if ((lang === 'java' || lang === 'csharp') && src.startsWith('"""', i)) {
        const end = src.indexOf('"""', i + 3);
        const stop = end === -1 ? n : end;
        blank(i + 3, stop); i = end === -1 ? n : end + 3; continue;
      }
      i = skipString(src, out, i, '"', false, false); continue;
    }
    if (c === '`' && lang === 'javascript') { i = skipString(src, out, i, '`', true, false); continue; }
    if (c === "'") {
      if (lang === 'javascript') { i = skipString(src, out, i, "'", false, false); continue; }
      if (lang === 'cpp' && /[0-9a-fA-F]/.test(src[i - 1] || '') && /[0-9a-fA-F]/.test(d || '')) { i++; continue; } // 1'000
      // char literal
      let j = i + 1;
      while (j < n && j < i + 12 && src[j] !== "'" && src[j] !== '\n') { if (src[j] === '\\') j++; j++; }
      if (src[j] === "'") { blank(i + 1, j); i = j + 1; continue; }
      i++; continue;
    }
    i++;
  }
  return out.join('');
}

function skipString(src, out, i, quote, multiline, _raw) {
  const n = src.length;
  let j = i + 1;
  while (j < n) {
    const ch = src[j];
    if (ch === '\\') { j += 2; continue; }
    if (ch === quote) break;
    if (ch === '\n' && !multiline) break;
    j++;
  }
  for (let k = i + 1; k < Math.min(j, n); k++) if (out[k] !== '\n' && out[k] !== '\r') out[k] = ' ';
  return j + 1;
}

/** Classify every line: 'k' code, 'c' comment-only, 'b' blank. */
function lineKinds(src, masked) {
  const a = src.split('\n');
  const b = masked.split('\n');
  const kinds = new Array(a.length);
  for (let i = 0; i < a.length; i++) {
    if (!a[i].trim()) kinds[i] = 'b';
    else if (!b[i].trim()) kinds[i] = 'c';
    else kinds[i] = 'k';
  }
  return kinds;
}

function lineCounts(kinds) {
  const r = { total: kinds.length, code: 0, comment: 0, blank: 0 };
  for (const k of kinds) { if (k === 'k') r.code++; else if (k === 'c') r.comment++; else r.blank++; }
  return r;
}

/** Number of code lines in the 1-based inclusive range [from, to]. */
function codeLinesIn(kinds, from, to) {
  let n = 0;
  for (let i = Math.max(1, from); i <= Math.min(kinds.length, to); i++) if (kinds[i - 1] === 'k') n++;
  return n;
}

function lineIndex(src) {
  const starts = [0];
  for (let i = 0; i < src.length; i++) if (src[i] === '\n') starts.push(i + 1);
  return (pos) => {
    let lo = 0; let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= pos) lo = mid; else hi = mid - 1;
    }
    return lo + 1;
  };
}

function matchBrace(m, open, end = m.length) {
  const o = m[open];
  const c = o === '{' ? '}' : o === '(' ? ')' : ']';
  let depth = 0;
  for (let i = open; i < end; i++) {
    if (m[i] === o) depth++;
    else if (m[i] === c) { depth--; if (depth === 0) return i; }
  }
  return end - 1;
}

/** Split on top-level commas, ignoring commas inside (), [], {}, <>. */
function splitTopLevel(s, sep = ',') {
  const parts = [];
  let depth = 0; let angle = 0; let cur = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) depth--;
    else if (ch === '<') angle++;
    else if (ch === '>' && s[i - 1] !== '-' && s[i - 1] !== '=') angle = Math.max(0, angle - 1);
    if (ch === sep && depth === 0 && angle === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** Remove balanced <...> groups (generics / template args). */
function stripAngles(s) {
  let out = ''; let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '<') { depth++; continue; }
    if (ch === '>' && s[i - 1] !== '-' && depth > 0) { depth--; continue; }
    if (depth === 0) out += ch;
  }
  return out;
}

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

function visibilityFromName(name) {
  if (name.startsWith('__') && !name.endsWith('__')) return '-';
  if (name.startsWith('_')) return '#';
  return '+';
}

module.exports = {
  mask, lineKinds, lineCounts, codeLinesIn, lineIndex, matchBrace, splitTopLevel, stripAngles, cap, visibilityFromName,
};
