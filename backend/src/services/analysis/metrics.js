'use strict';
const { LANG_LABEL } = require('./fileLoader');

const round = (n, d = 1) => (n == null ? null : Math.round(n * 10 ** d) / 10 ** d);

function computeMetrics(files, classes, uml, duplication, smells) {
  const callables = [];
  for (const f of files) {
    for (const fn of f.functions) callables.push({ fn, file: f.path, test: f.isTest });
    for (const c of f.classes) for (const m of c.methods) callables.push({ fn: m, file: f.path, test: f.isTest });
  }
  const real = callables.filter((x) => x.fn.complexity != null && !x.test);
  const ccs = real.map((x) => x.fn.complexity);
  const locs = real.map((x) => x.fn.loc);
  const avg = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);

  const total = { total: 0, code: 0, comment: 0, blank: 0 };
  for (const f of files) for (const k of Object.keys(total)) total[k] += f.counts[k];

  const langs = new Map();
  for (const f of files) {
    const l = langs.get(f.language) || { language: f.language, label: LANG_LABEL[f.language], files: 0, loc: 0 };
    l.files++; l.loc += f.counts.code; langs.set(f.language, l);
  }
  const languages = [...langs.values()].sort((a, b) => b.loc - a.loc).map((l) => ({ ...l, percent: total.code ? round((l.loc / total.code) * 100) : 0 }));

  const bucket = (lo, hi) => ccs.filter((v) => v >= lo && v <= hi).length;
  const smellsByFile = {};
  for (const s of smells) smellsByFile[s.file] = (smellsByFile[s.file] || 0) + 1;

  const fileMetrics = files.map((f) => {
    const cc = [...f.functions, ...f.classes.flatMap((c) => c.methods)].map((m) => m.complexity).filter((v) => v != null);
    return {
      path: f.path, language: f.language, isTest: f.isTest, loc: f.counts, classes: f.classes.length,
      methods: f.classes.reduce((a, c) => a + c.methods.length, 0) + f.functions.length,
      avgComplexity: round(avg(cc), 2), maxComplexity: cc.length ? Math.max(...cc) : 0,
      smells: smellsByFile[f.path] || 0, parseError: f.parseError || null,
    };
  }).sort((a, b) => b.smells - a.smells || b.maxComplexity - a.maxComplexity);

  const umlById = new Map(uml.classes.map((n) => [n.name, n]));
  const classMetrics = classes.filter((c) => !c.isTest).map((c) => {
    const f = files.find((x) => x.path === c.file);
    const node = umlById.get(c.name);
    const codeLines = f ? f.kinds.slice(c.line - 1, c.endLine).filter((k) => k === 'k').length : 0;
    return {
      name: c.name, kind: c.kind, file: c.file, line: c.line, methods: c.methods.length, attributes: c.attributes.length, loc: codeLines,
      wmc: c.methods.reduce((a, m) => a + (m.complexity || 0), 0), dit: node ? node.metrics.dit : 0, coupling: node ? node.metrics.coupling : 0,
      children: node ? node.metrics.children : 0,
    };
  }).sort((a, b) => b.wmc - a.wmc);

  const userClasses = classes.filter((c) => !c.isTest);
  const sevCount = { high: 0, medium: 0, low: 0 };
  const typeCount = {};
  for (const s of smells) { sevCount[s.severity]++; typeCount[s.type] = (typeCount[s.type] || 0) + 1; }

  return {
    files: files.length, testFiles: files.filter((f) => f.isTest).length, lines: total, languages,
    classes: userClasses.filter((c) => c.kind === 'class' || c.kind === 'struct').length,
    interfaces: userClasses.filter((c) => c.kind === 'interface').length,
    enums: userClasses.filter((c) => c.kind === 'enum').length,
    methods: real.length, functions: real.filter((x) => !x.fn.className).length,
    avgComplexity: round(avg(ccs), 2), maxComplexity: ccs.length ? Math.max(...ccs) : 0,
    avgMethodLoc: round(avg(locs), 1), maxMethodLoc: locs.length ? Math.max(...locs) : 0,
    commentRatio: round((total.comment / Math.max(1, total.code + total.comment)) * 100, 1),
    duplication,
    complexityDistribution: [
      { label: '1–5', count: bucket(1, 5) }, { label: '6–10', count: bucket(6, 10) },
      { label: '11–20', count: bucket(11, 20) }, { label: '21+', count: bucket(21, Infinity) },
    ],
    smellsBySeverity: sevCount, smellsByType: typeCount,
    topClasses: classMetrics.slice(0, 10), classMetrics, fileMetrics,
    topMethods: real.sort((a, b) => b.fn.complexity - a.fn.complexity).slice(0, 10).map((x) => ({
      name: x.fn.className ? `${x.fn.className}.${x.fn.name}` : x.fn.name, file: x.fn.file || x.file, line: x.fn.line, complexity: x.fn.complexity, loc: x.fn.loc, nesting: x.fn.maxNesting,
    })),
  };
}

module.exports = { computeMetrics };
