'use strict';
const { SMELL_TITLES } = require('./analysis/recommendations');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function renderReportHtml(project, analysis, d) {
  const m = d.metrics; const h = analysis.health;
  const rows = (arr, cols) => arr.map((r) => `<tr>${cols.map((c) => `<td>${esc(c(r))}</td>`).join('')}</tr>`).join('');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(project.name)}: CodePulse report</title>
<style>body{font:14px/1.5 system-ui,Segoe UI,sans-serif;max-width:900px;margin:32px auto;padding:0 20px;color:#1b1d2e}h1{margin-bottom:0}h2{margin-top:32px;border-bottom:1px solid #ddd;padding-bottom:4px}
table{border-collapse:collapse;width:100%;font-size:13px}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #eee;vertical-align:top}th{background:#f5f3ff}
.score{display:inline-block;font-size:40px;font-weight:800;color:#6a42d8}.pill{padding:2px 8px;border-radius:12px;background:#eee;font-size:12px}.high{background:#ffd9df}.medium{background:#ffefd1}.low{background:#e4f7ee}
pre{background:#f6f6fb;padding:10px;overflow:auto;font-size:12px}small{color:#666}</style></head><body>
<h1>${esc(project.name)}</h1><small>CodePulse report · analysed ${esc(new Date(analysis.createdAt).toLocaleString())}</small>
<h2>Project health</h2><div class="score">${h.overall}</div> / 100 (${esc(h.status)})
<table><tr><th>Code quality</th><th>Maintainability</th><th>Reliability</th></tr><tr><td>${h.codeQuality}</td><td>${h.maintainability}</td><td>${h.reliability}</td></tr></table>
<h2>Metrics</h2><table><tr><th>Files</th><th>Lines of code</th><th>Classes / interfaces</th><th>Methods</th><th>Avg complexity</th><th>Comments</th><th>Duplication</th></tr>
<tr><td>${m.files}</td><td>${m.lines.code}</td><td>${m.classes} / ${m.interfaces}</td><td>${m.methods}</td><td>${m.avgComplexity}</td><td>${m.commentRatio}%</td><td>${m.duplication.percent}%</td></tr></table>
<h2>Languages</h2><table><tr><th>Language</th><th>Files</th><th>Lines</th><th>Share</th></tr>${rows(m.languages, [(l) => l.label, (l) => l.files, (l) => l.loc, (l) => `${l.percent}%`])}</table>
<h2>Detected issues (${d.smells.length})</h2><table><tr><th>Severity</th><th>Issue</th><th>Where</th><th>Detail</th></tr>
${d.smells.slice(0, 100).map((s) => `<tr><td><span class="pill ${s.severity}">${esc(s.severity)}</span></td><td>${esc(SMELL_TITLES[s.type] || s.type)}</td><td>${esc(s.file)}:${s.line}</td><td>${esc(s.entity)}</td></tr>`).join('')}</table>
<h2>Recommendations</h2>${d.recommendations.slice(0, 25).map((r) => `<h3>${esc(r.title)}</h3><p>${esc(r.explanation)}</p><ol>${r.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>`).join('')}
<h2>Design patterns</h2>${d.patterns.length ? `<ul>${d.patterns.map((p) => `<li><b>${esc(p.name)}</b>: ${esc(p.classes.join(', '))}. ${esc(p.evidence)}</li>`).join('')}</ul>` : '<p>None detected.</p>'}
<h2>Class diagram (Mermaid source)</h2><pre>${esc(require('./analysis/uml').toMermaid(d.uml, { hideExternal: true }))}</pre>
</body></html>`;
}

module.exports = { renderReportHtml };
