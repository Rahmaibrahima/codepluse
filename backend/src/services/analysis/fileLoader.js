'use strict';
const path = require('path');
const AdmZip = require('adm-zip');
const config = require('../../config');
const { httpError } = require('../../middleware/errors');

const LANG_BY_EXT = {
  '.js': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript',
  '.java': 'java', '.cs': 'csharp', '.py': 'python',
  '.cpp': 'cpp', '.cc': 'cpp', '.cxx': 'cpp', '.hpp': 'cpp', '.hh': 'cpp', '.hxx': 'cpp', '.h': 'cpp',
  '.c': 'c',
};
const LANG_LABEL = { javascript: 'JavaScript', java: 'Java', csharp: 'C#', python: 'Python', cpp: 'C++', c: 'C' };
const IGNORED_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'out', 'bin', 'obj', 'target', 'venv', '.venv', 'env', '__pycache__', '.idea',
  '.vscode', 'vendor', 'third_party', 'coverage', '.next', '.gradle', 'pods', 'site-packages', '__macosx', '.svn',
]);
const TEST_RE = /(^|\/)(tests?|__tests__|spec|specs|testing)\/|\.(test|spec)\.\w+$|Tests?\.(java|cs)$|(^|\/)test_[^/]*\.py$|_test\.(py|cpp|cc|c)$/i;
const CI_FILES = [
  [/^\.github\/workflows\/[^/]+\.ya?ml$/i, 'GitHub Actions'],
  [/^\.gitlab-ci\.ya?ml$/i, 'GitLab CI'],
  [/(^|\/)Jenkinsfile$/i, 'Jenkins'],
  [/^\.travis\.ya?ml$/i, 'Travis CI'],
  [/^azure-pipelines\.ya?ml$/i, 'Azure Pipelines'],
  [/^\.circleci\/config\.ya?ml$/i, 'CircleCI'],
  [/^bitbucket-pipelines\.ya?ml$/i, 'Bitbucket Pipelines'],
];

const SUPPORTED_EXTENSIONS = [...Object.keys(LANG_BY_EXT), '.zip'];

function looksBinary(buf) {
  const n = Math.min(buf.length, 8000);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return true;
  return false;
}
function decode(buf) {
  let s = buf.toString('utf8');
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  return s.replace(/\r\n?/g, '\n');
}
function safePath(p) {
  const norm = p.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!norm || norm.startsWith('/') || /^[a-zA-Z]:/.test(norm) || norm.split('/').includes('..')) return null;
  return norm;
}

/**
 * @param {{name:string, buffer:Buffer}[]} uploads  files exactly as received
 * @returns {{sources, skipped, ci, stats}}
 */
function loadSources(uploads) {
  const raw = []; // {path, getBuffer, size}
  const skipped = [];
  let totalBytes = 0;

  for (const up of uploads) {
    const ext = path.extname(up.name).toLowerCase();
    if (ext === '.zip') {
      if (!(up.buffer.length > 3 && up.buffer[0] === 0x50 && up.buffer[1] === 0x4b)) throw httpError(422, `"${up.name}" is not a valid ZIP archive.`);
      let zip;
      try { zip = new AdmZip(up.buffer); } catch (e) { throw httpError(422, `"${up.name}" could not be opened as a ZIP archive (${e.message}).`); }
      const entries = zip.getEntries();
      if (entries.length > config.limits.maxZipEntries) throw httpError(422, `The archive contains too many entries (${entries.length}). Maximum is ${config.limits.maxZipEntries}.`);
      let declared = 0;
      for (const e of entries) declared += e.header.size || 0;
      if (declared > config.limits.maxUncompressedMb * 1024 * 1024) throw httpError(422, `The archive is too large once extracted (limit ${config.limits.maxUncompressedMb} MB).`);
      for (const e of entries) {
        if (e.isDirectory) continue;
        const p = safePath(e.entryName);
        if (!p) { skipped.push({ path: e.entryName, reason: 'unsafe path' }); continue; }
        raw.push({ path: p, size: e.header.size || 0, getBuffer: () => e.getData() });
      }
    } else {
      const p = safePath(up.name);
      if (!p) { skipped.push({ path: up.name, reason: 'unsafe path' }); continue; }
      raw.push({ path: p, size: up.buffer.length, getBuffer: () => up.buffer });
    }
  }

  // drop a single shared top-level folder (e.g. "MyProject/src/...")
  const tops = new Set(raw.map((r) => r.path.split('/')[0]));
  if (tops.size === 1 && raw.every((r) => r.path.includes('/'))) for (const r of raw) r.path = r.path.split('/').slice(1).join('/');

  const sources = [];
  const ci = [];
  for (const r of raw) {
    const parts = r.path.split('/');
    const lowerParts = parts.slice(0, -1).map((x) => x.toLowerCase());
    const ciHit = CI_FILES.find(([re]) => re.test(r.path));
    if (ciHit) { ci.push({ provider: ciHit[1], path: r.path }); continue; }
    const ext = path.extname(r.path).toLowerCase();
    const language = LANG_BY_EXT[ext];
    if (!language) continue;                                                     // not a source file we analyse (silently ignored)
    if (lowerParts.some((d) => IGNORED_DIRS.has(d))) { skipped.push({ path: r.path, reason: 'ignored folder' }); continue; }
    if (/[.-]min\.js$/i.test(r.path)) { skipped.push({ path: r.path, reason: 'minified file' }); continue; }
    if (r.size > config.limits.maxSourceFileKb * 1024) { skipped.push({ path: r.path, reason: `larger than ${config.limits.maxSourceFileKb} KB` }); continue; }
    const buf = r.getBuffer();
    if (looksBinary(buf)) { skipped.push({ path: r.path, reason: 'binary content' }); continue; }
    const content = decode(buf);
    if (!content.trim()) { skipped.push({ path: r.path, reason: 'empty file' }); continue; }
    totalBytes += buf.length;
    sources.push({ path: r.path, language, content, isTest: TEST_RE.test(r.path) });
  }
  return { sources, skipped, ci, stats: { bytes: totalBytes, entries: raw.length } };
}

module.exports = { loadSources, LANG_LABEL, LANG_BY_EXT, SUPPORTED_EXTENSIONS };
