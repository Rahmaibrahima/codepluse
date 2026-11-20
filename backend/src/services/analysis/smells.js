'use strict';
const crypto = require('crypto');
const config = require('../../config');

const T = config.thresholds;
const over = (value, [medium, high]) => (value > high ? 'high' : value > medium ? 'medium' : null);
const makeId = (...parts) => crypto.createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 10);

function snippetOf(file, from, to, max = 14) {
  const end = Math.min(to || from, from + max - 1, file.lines.length);
  const code = file.lines.slice(Math.max(0, from - 1), end).join('\n');
  return { startLine: from, code: code.length > 1800 ? `${code.slice(0, 1800)}…` : code };
}

function detectSmells(files) {
  const smells = [];
  const push = (s) => smells.push({ id: makeId(s.type, s.file, s.line, s.entity || ''), ...s });
  const analysable = files.filter((f) => !f.isTest);

  for (const f of analysable) {
    // ---- file level ----
    const sev = over(f.counts.code, T.largeFileLoc);
    if (sev) push({ type: 'LARGE_FILE', severity: sev, file: f.path, line: 1, endLine: f.counts.total, entity: f.path, value: f.counts.code, threshold: T.largeFileLoc[0], snippet: snippetOf(f, 1, 8) });

    // ---- callable level ----
    const callables = [...f.functions.map((fn) => ({ fn, owner: null })), ...f.classes.flatMap((c) => c.methods.map((m) => ({ fn: m, owner: c })))];
    for (const { fn, owner } of callables) {
      if (fn.complexity == null || (fn.file && fn.file !== f.path)) continue;       // abstract / handled in the file that owns the body
      const entity = owner ? `${owner.name}.${fn.name}` : fn.name;
      const base = { file: f.path, line: fn.line, endLine: fn.endLine, entity, className: owner ? owner.name : undefined };
      let s;
      if ((s = over(fn.loc, T.longMethodLoc))) push({ ...base, type: 'LONG_METHOD', severity: s, value: fn.loc, threshold: T.longMethodLoc[0], snippet: snippetOf(f, fn.line, fn.endLine) });
      if ((s = over(fn.complexity, T.complexity))) push({ ...base, type: 'HIGH_COMPLEXITY', severity: s, value: fn.complexity, threshold: T.complexity[0], snippet: snippetOf(f, fn.line, fn.endLine) });
      if ((s = over(fn.params.length, T.params))) push({ ...base, type: 'LONG_PARAMETER_LIST', severity: s, value: fn.params.length, threshold: T.params[0], snippet: snippetOf(f, fn.line, fn.line + 2) });
      if ((s = over(fn.maxNesting, T.nesting))) push({ ...base, type: 'DEEP_NESTING', severity: s, value: fn.maxNesting, threshold: T.nesting[0], snippet: snippetOf(f, fn.line, fn.endLine) });
      if (fn.magic >= T.magicNumbersPerMethod) push({ ...base, type: 'MAGIC_NUMBERS', severity: 'low', value: fn.magic, threshold: T.magicNumbersPerMethod - 1, snippet: snippetOf(f, fn.line, fn.endLine) });
    }

    // ---- class level ----
    for (const c of f.classes) {
      if (c.kind === 'enum' || c.kind === 'interface') continue;
      const real = c.methods.filter((m) => m.kind !== 'constructor' && m.kind !== 'destructor' && !m.isAccessor);
      const wmc = c.methods.reduce((a, m) => a + (m.complexity || 0), 0);
      const attrs = c.attributes.filter((a) => !a.isEnumValue).length;
      const reasons = [];
      let high = false;
      if (real.length > T.godClassMethods[0]) { reasons.push(`${real.length} methods`); if (real.length > T.godClassMethods[1]) high = true; }
      if (attrs > T.godClassAttrs[0]) { reasons.push(`${attrs} attributes`); if (attrs > T.godClassAttrs[1]) high = true; }
      if (wmc > T.godClassWmc[0]) { reasons.push(`total complexity ${wmc}`); if (wmc > T.godClassWmc[1]) high = true; }
      if (reasons.length) {
        push({ type: 'GOD_CLASS', severity: high ? 'high' : 'medium', file: f.path, line: c.line, endLine: c.endLine, entity: c.name, className: c.name, value: real.length, threshold: T.godClassMethods[0], reasons, snippet: snippetOf(f, c.line, c.endLine, 10) });
      }
      if (attrs >= 3 && real.length === 0 && !c.isAbstract) {
        push({ type: 'DATA_CLASS', severity: 'low', file: f.path, line: c.line, endLine: c.endLine, entity: c.name, className: c.name, value: attrs, threshold: 3, snippet: snippetOf(f, c.line, c.endLine, 10) });
      }
    }

    // ---- empty catch blocks ----
    const catchRe = f.language === 'python' ? /\bexcept\b[^\n:]*:[ \t]*(?:\n[ \t]+pass[ \t]*(?=\n|$)|pass[ \t]*(?=\n|$))/g : /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/g;
    for (const m of f.masked.matchAll(catchRe)) {
      const line = f.masked.slice(0, m.index).split('\n').length;
      push({ type: 'EMPTY_CATCH', severity: 'medium', file: f.path, line, endLine: line, entity: `${f.path}:${line}`, value: 1, threshold: 0, snippet: snippetOf(f, Math.max(1, line - 2), line + 2, 5) });
    }

    // ---- commented-out code ----
    const marker = f.language === 'python' ? /^\s*#/ : /^\s*\/\//;
    const looksLikeCode = (t) => /[;{}]\s*$|^\s*(if|for|while|return|else|var|let|const|int|string|String|def|print|console\.|System\.|import|self\.)\b|\w+\s*\([^)]*\)\s*$|\w\s*=\s*[^=\s]/.test(t.replace(marker, '').trim()) && !/^\s*(\/\/|#)\s*(TODO|FIXME|NOTE|HACK|XXX)\b/i.test(t);
    let runStart = -1; let codey = 0;
    const flush = (end) => {
      const len = end - runStart;
      if (runStart >= 0 && len >= 3 && codey / len >= 0.6) {
        push({ type: 'COMMENTED_OUT_CODE', severity: 'low', file: f.path, line: runStart + 1, endLine: end, entity: `${f.path}:${runStart + 1}`, value: len, threshold: 2, snippet: snippetOf(f, runStart + 1, end, 8) });
      }
      runStart = -1; codey = 0;
    };
    for (let i = 0; i < f.lines.length; i++) {
      if (f.kinds[i] === 'c' && marker.test(f.lines[i])) { if (runStart < 0) runStart = i; if (looksLikeCode(f.lines[i])) codey++; }
      else if (runStart >= 0) flush(i);
    }
    if (runStart >= 0) flush(f.lines.length);
  }

  const dup = detectDuplicates(analysable);
  for (const d of dup.clusters) push(d);
  return { smells: sortSmells(smells), duplication: dup.stats };
}

const SKIP_LINE = /^(import|using|#include|package|from\s+\S+\s+import|require\(|export\s+\{|namespace)\b|^[{}()\[\];,]*$|^(end|else|\)\s*;?|\}\s*(else|catch|finally)?\s*\{?)$/;

function detectDuplicates(files) {
  const W = T.duplicateWindow;
  const prepared = files.map((f) => {
    const idx = []; const text = [];
    for (let i = 0; i < f.lines.length; i++) {
      if (f.kinds[i] !== 'k') continue;
      const t = f.lines[i].trim().replace(/\s+/g, ' ');
      if (t.length < 3 || SKIP_LINE.test(t)) continue;
      idx.push(i + 1); text.push(t);
    }
    return { f, idx, text };
  });
  const windows = new Map();
  prepared.forEach((p, fi) => {
    for (let i = 0; i + W <= p.text.length; i++) {
      const slice = p.text.slice(i, i + W);
      if (slice.join('').length < 100) continue;
      const key = slice.join('\n');
      if (!windows.has(key)) windows.set(key, []);
      windows.get(key).push({ fi, i });
    }
  });
  const marked = prepared.map((p) => new Array(p.text.length).fill(null));
  for (const [key, occ] of windows) {
    if (occ.length < 2) continue;
    // ignore windows that only repeat inside one place with overlap
    const distinct = occ.filter((o, k) => occ.findIndex((x) => x.fi === o.fi && Math.abs(x.i - o.i) < W) === k);
    if (distinct.length < 2) continue;
    for (const o of distinct) for (let k = 0; k < W; k++) if (!marked[o.fi][o.i + k]) marked[o.fi][o.i + k] = key.slice(0, 60) + key.length;
  }
  let dupLines = 0; let totalCode = 0;
  const clusters = [];
  prepared.forEach((p, fi) => {
    totalCode += p.f.counts.code;
    let i = 0;
    while (i < p.text.length) {
      if (!marked[fi][i]) { i++; continue; }
      let j = i;
      while (j + 1 < p.text.length && marked[fi][j + 1]) j++;
      const len = j - i + 1;
      dupLines += len;
      const from = p.idx[i]; const to = p.idx[j];
      // find where else this block appears
      const firstKey = p.text.slice(i, i + W).join('\n');
      const others = (windows.get(firstKey) || []).filter((o) => !(o.fi === fi && Math.abs(o.i - i) < W)).slice(0, 3)
        .map((o) => ({ file: prepared[o.fi].f.path, line: prepared[o.fi].idx[o.i] }));
      const severity = len >= 30 ? 'high' : len >= 15 ? 'medium' : 'low';
      clusters.push({
        id: makeId('DUPLICATE_CODE', p.f.path, from), type: 'DUPLICATE_CODE', severity, file: p.f.path, line: from, endLine: to,
        entity: `${p.f.path}:${from}`, value: len, threshold: W - 1, others, snippet: snippetOf(p.f, from, to),
      });
      i = j + 1;
    }
  });
  clusters.sort((a, b) => b.value - a.value);
  return { clusters: clusters.slice(0, 60), stats: { duplicatedLines: dupLines, percent: totalCode ? Math.round((dupLines / totalCode) * 1000) / 10 : 0 } };
}

const SEV_RANK = { high: 0, medium: 1, low: 2 };
function sortSmells(list) {
  return list.sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity] || (b.value / (b.threshold || 1)) - (a.value / (a.threshold || 1)));
}

module.exports = { detectSmells };
