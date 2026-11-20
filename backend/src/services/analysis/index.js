'use strict';
const { mask, lineKinds, lineCounts } = require('./util');
const { loadSources, LANG_LABEL } = require('./fileLoader');
const { parseJs } = require('./parsers/javascript');
const { parsePython } = require('./parsers/python');
const { parseCFamily, inferInits } = require('./parsers/cfamily');
const { detectSmells } = require('./smells');
const { buildRecommendations } = require('./recommendations');
const { buildUml } = require('./uml');
const { detectPatterns } = require('./patterns');
const { computeMetrics } = require('./metrics');
const { computeHealth } = require('./health');
const { httpError } = require('../../middleware/errors');

const maskLang = (l) => (l === 'c' ? 'cpp' : l);

function parseOne(src) {
  const lang = maskLang(src.language);
  const masked = mask(src.content, lang);
  const kinds = lineKinds(src.content, masked);
  const file = {
    path: src.path, language: src.language, isTest: src.isTest, lines: src.content.split('\n'), masked, kinds,
    counts: lineCounts(kinds), classes: [], functions: [],
  };
  try {
    let r;
    if (lang === 'javascript') r = parseJs(src.content, src.path, kinds);
    else if (lang === 'python') r = parsePython(src.content, src.path, kinds, masked);
    else r = parseCFamily(src.content, masked, lang, src.path, kinds);
    file.classes = r.classes; file.functions = r.functions;
  } catch (e) {
    file.parseError = e.parse ? e.message : `Could not analyse structure (${e.message})`;
  }
  for (const c of file.classes) {
    c.file = src.path; c.language = src.language; c.isTest = src.isTest;
    for (const m of c.methods) { m.className = c.name; m.file = m.file || src.path; }
  }
  for (const fn of file.functions) fn.file = fn.file || src.path;
  return file;
}

/** C++: attach `Class::method() {}` bodies found in .cpp files to the class declared in a header. */
function linkImplementations(files) {
  const byName = new Map();
  for (const f of files) for (const c of f.classes) if (!byName.has(c.name)) byName.set(c.name, c);
  for (const f of files) {
    f.functions = f.functions.filter((fn) => {
      if (!fn.isImpl) return true;
      const cls = byName.get(fn.className);
      if (!cls) { fn.name = `${fn.className}::${fn.name}`; fn.className = undefined; return true; }
      const bare = fn.name;
      const m = cls.methods.find((x) => x.name === bare && x.params.length === fn.params.length && x.complexity == null)
        || cls.methods.find((x) => x.name === bare && x.complexity == null) || cls.methods.find((x) => x.name === bare && x.params.length === fn.params.length);
      if (m) {
        Object.assign(m, { line: fn.line, endLine: fn.endLine, loc: fn.loc, complexity: fn.complexity, maxNesting: fn.maxNesting, creates: fn.creates, magic: fn.magic, file: fn.file, isAbstract: false });
      } else { fn.file = f.path; fn.className = cls.name; cls.methods.push(fn); }
      if (fn.kind === 'constructor') inferInits(cls, [fn], true);
      return false;
    });
  }
  for (const f of files) for (const c of f.classes) for (const m of c.methods) { delete m._body; delete m._initList; delete m.isImpl; }
}

function flagAccessors(files) {
  for (const f of files) for (const c of f.classes) for (const m of c.methods) {
    m.isAccessor = m.kind === 'getter' || m.kind === 'setter' || (/^(get|set|is|has)[A-Z_]/.test(m.name) && (m.complexity || 1) <= 1 && (m.loc || 0) <= 3);
  }
}

function analyzeSources(sources, { ci = [], ciStats = null, skipped = [] } = {}) {
  if (!sources.length) {
    throw httpError(422, 'No supported source files were found. Upload a .zip or files in one of: JavaScript (.js), Java (.java), C# (.cs), C/C++ (.c .cpp .h .hpp), Python (.py).');
  }
  const files = sources.map(parseOne);
  linkImplementations(files);
  flagAccessors(files);

  const allClasses = files.flatMap((f) => f.classes);
  const umlClasses = allClasses.filter((c) => !c.isTest);
  const uml = buildUml(umlClasses);
  const patterns = detectPatterns(uml, umlClasses);
  const { smells, duplication } = detectSmells(files);
  const recommendations = buildRecommendations(smells);
  const metrics = computeMetrics(files, allClasses, uml, duplication, smells);
  const health = computeHealth(metrics, smells, ciStats);

  const primary = metrics.languages[0];
  const warnings = [
    ...files.filter((f) => f.parseError).map((f) => ({ path: f.path, message: f.parseError })),
  ];
  const summary = {
    language: primary.language, languageLabel: primary.label, languages: metrics.languages,
    files: metrics.files, loc: metrics.lines.code, classes: metrics.classes, interfaces: metrics.interfaces, methods: metrics.methods,
    avgComplexity: metrics.avgComplexity, commentRatio: metrics.commentRatio, duplicationPercent: duplication.percent,
    smells: smells.length, smellsBySeverity: metrics.smellsBySeverity, relations: uml.stats.relations,
    patterns: patterns.length, warnings: warnings.length, ciConfig: ci,
  };
  const detailFiles = metrics.fileMetrics;
  return {
    summary, health,
    details: { metrics, files: detailFiles, uml, smells, recommendations, patterns, warnings, skipped: skipped.slice(0, 200) },
  };
}

function analyzeUploads(uploads, ciStats) {
  const loaded = loadSources(uploads);
  return analyzeSources(loaded.sources, { ci: loaded.ci, skipped: loaded.skipped, ciStats });
}

module.exports = { analyzeUploads, analyzeSources, LANG_LABEL };
