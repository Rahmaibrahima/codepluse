'use strict';
/**
 * AI layer. Uses the Anthropic (Claude) API when ANTHROPIC_API_KEY is set; otherwise every feature
 * falls back to the built-in rule-based engine, so the app is fully usable offline.
 * Only metrics, class names and short code snippets of the *selected* issue are ever sent.
 */
const config = require('../config');

const enabled = () => !!config.ai.apiKey;

async function complete(system, prompt, maxTokens = 1400) {
  if (!enabled()) throw new Error('AI is not configured');
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': config.ai.apiKey, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: config.ai.model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: prompt }] }),
    signal: AbortSignal.timeout(config.ai.timeoutMs),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`AI request failed (${res.status}) ${t.slice(0, 160)}`);
  }
  const data = await res.json();
  return (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n');
}

function extractJson(text) {
  const a = text.indexOf('{'); const b = text.lastIndexOf('}');
  if (a === -1 || b <= a) throw new Error('AI returned no JSON');
  return JSON.parse(text.slice(a, b + 1));
}

async function askJson(system, prompt, maxTokens) {
  return extractJson(await complete(`${system}\nRespond with a single JSON object only. No markdown fences, no commentary.`, prompt, maxTokens));
}

// ---------------------------------------------------------------- project review
function offlineReview(analysis, d) {
  const m = d.metrics; const h = analysis.health;
  const strengths = []; const risks = [];
  if (m.avgComplexity <= 4) strengths.push(`Methods are simple on average (cyclomatic complexity ${m.avgComplexity}).`);
  if (m.duplication.percent < 3) strengths.push(`Very little duplicated code (${m.duplication.percent}%).`);
  if (m.commentRatio >= 10) strengths.push(`Healthy documentation level (${m.commentRatio}% comment lines).`);
  if (!d.smells.some((s) => s.severity === 'high')) strengths.push('No high-severity code smells were detected.');
  if (m.testFiles > 0) strengths.push(`${m.testFiles} test file(s) found.`);
  const t = m.smellsByType;
  if (t.GOD_CLASS) risks.push(`${t.GOD_CLASS} oversized class(es) concentrate too many responsibilities.`);
  if (t.HIGH_COMPLEXITY) risks.push(`${t.HIGH_COMPLEXITY} method(s) have very high cyclomatic complexity.`);
  if (m.duplication.percent >= 5) risks.push(`${m.duplication.percent}% of the code is duplicated.`);
  if (t.EMPTY_CATCH) risks.push(`${t.EMPTY_CATCH} exception(s) are silently swallowed.`);
  if (m.commentRatio < 3) risks.push('Almost no comments or documentation.');
  if (!m.testFiles) risks.push('No test files were found in the upload.');
  const priorities = d.recommendations.slice(0, 3).map((r) => ({ title: r.title, why: r.explanation, effort: r.effort }));
  return {
    summary: `The project scores ${h.overall}/100 (${h.status}). It has ${m.files} files, ${m.lines.code} lines of code, ${m.classes} classes and ${d.smells.length} detected issues.`,
    strengths, risks, priorities,
  };
}

async function review(analysis, d) {
  const fallback = offlineReview(analysis, d);
  if (!enabled()) return { ...fallback, source: 'offline' };
  try {
    const ctx = {
      health: analysis.health, summary: analysis.summary, patterns: d.patterns.map((p) => `${p.name}: ${p.classes.join(', ')}`),
      topSmells: d.smells.slice(0, 12).map((s) => ({ type: s.type, severity: s.severity, entity: s.entity, file: s.file, value: s.value })),
      topClasses: d.metrics.topClasses.slice(0, 6), relationCounts: d.uml.stats.byType,
    };
    const out = await askJson(
      'You are a senior software engineer reviewing the static-analysis results of a student or small-team project. Be specific, practical and concise.',
      `Analysis data:\n${JSON.stringify(ctx)}\n\nReturn JSON: {"summary": string (2-3 sentences), "strengths": string[] (max 4), "risks": string[] (max 4), "priorities": [{"title": string, "why": string, "effort": "low"|"medium"|"high"}] (max 4, ordered by importance)}`,
    );
    return { ...fallback, ...out, source: 'ai' };
  } catch (e) { return { ...fallback, source: 'offline', aiError: e.message }; }
}

// ---------------------------------------------------------------- refactoring deep-dive
async function refactor(rec, smell) {
  const fallback = { explanation: `${rec.explanation} ${rec.why}`, steps: rec.steps, example: rec.example.after, caveats: [], techniques: rec.techniques };
  if (!enabled()) return { ...fallback, source: 'offline' };
  try {
    const out = await askJson(
      'You are an expert refactoring coach. Explain issues for students in plain language, then show a concrete improved version of the provided code in the same language.',
      `Issue: ${rec.title}\nDetails: ${rec.explanation}\nFile: ${smell.file} (line ${smell.line})\nCode:\n${smell.snippet.code}\n\nReturn JSON: {"explanation": string, "steps": string[] (3-6), "example": string (refactored code, same language as the input), "caveats": string[] (0-3), "techniques": string[]}`,
      1800,
    );
    return { ...fallback, ...out, source: 'ai' };
  } catch (e) { return { ...fallback, source: 'offline', aiError: e.message }; }
}

// ---------------------------------------------------------------- UML view assistant
const DEFAULT_VIEW = { focus: [], depth: 1, hideAttributes: false, hideMethods: false, hideAccessors: false, hideDependencies: false, hideExternal: false, relationTypes: null, kinds: null };

function offlineUmlView(prompt, uml) {
  const p = prompt.toLowerCase();
  const view = { ...DEFAULT_VIEW };
  const names = uml.classes.filter((c) => !c.external).map((c) => c.name);
  const mentioned = names.filter((n) => new RegExp(`\\b${n.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(p));
  if (mentioned.length) view.focus = mentioned;
  const dm = /(\d)\s*(level|hop|step|degree)/.exec(p); if (dm) view.depth = Math.min(4, +dm[1]);
  if (/\b(no|hide|without)\b.*\b(attribute|field|propert)/.test(p)) view.hideAttributes = true;
  if (/\b(no|hide|without)\b.*\bmethod/.test(p)) view.hideMethods = true;
  if (/\b(no|hide|without)\b.*\b(getter|setter|accessor)/.test(p)) view.hideAccessors = true;
  if (/\b(no|hide|without)\b.*\bdepend/.test(p)) view.hideDependencies = true;
  if (/\b(no|hide|without)\b.*\b(external|library|framework)/.test(p)) view.hideExternal = true;
  if (/\b(overview|high.?level|simple|compact|names only)\b/.test(p)) { view.hideAttributes = true; view.hideMethods = true; }
  if (/\b(inherit|hierarch|extends)/.test(p)) view.relationTypes = ['generalization', 'realization'];
  if (/\b(ownership|composition|aggregation|has-a|contain)/.test(p)) view.relationTypes = ['composition', 'aggregation'];
  if (/\binterfaces?\b/.test(p) && /\b(only|just)\b/.test(p)) view.kinds = ['interface'];
  const msg = [
    view.focus.length ? `Focused on ${view.focus.join(', ')}` : null,
    view.relationTypes ? `showing ${view.relationTypes.join(' & ')} only` : null,
    view.hideAttributes && view.hideMethods ? 'names only' : view.hideAttributes ? 'attributes hidden' : view.hideMethods ? 'methods hidden' : null,
    view.hideAccessors ? 'getters/setters hidden' : null,
  ].filter(Boolean).join(', ');
  return { view, message: msg || 'Showing the full diagram. Try "focus on Order", "hide attributes" or "inheritance only".' };
}

async function umlView(prompt, uml) {
  const fallback = offlineUmlView(prompt, uml);
  if (!enabled()) return { ...fallback, source: 'offline' };
  try {
    const classes = uml.classes.slice(0, 200).map((c) => `${c.name}${c.kind !== 'class' ? `(${c.kind})` : ''}`);
    const out = await askJson(
      'You turn natural-language requests into view settings for a UML class diagram viewer.',
      `Classes: ${classes.join(', ')}\nRelation types available: generalization, realization, composition, aggregation, association, dependency.\nRequest: "${prompt.slice(0, 400)}"\n\nReturn JSON: {"view": {"focus": string[] (class names from the list, [] = all), "depth": 1-4 (neighbourhood size around focus), "hideAttributes": bool, "hideMethods": bool, "hideAccessors": bool, "hideDependencies": bool, "hideExternal": bool, "relationTypes": string[] | null, "kinds": ("class"|"interface"|"enum"|"struct")[] | null}, "message": string (one short sentence describing what is shown)}`,
      700,
    );
    const known = new Set(uml.classes.map((c) => c.name));
    const view = { ...DEFAULT_VIEW, ...(out.view || {}) };
    view.focus = (view.focus || []).filter((n) => known.has(n));
    view.depth = Math.max(1, Math.min(4, Number(view.depth) || 1));
    return { view, message: String(out.message || fallback.message), source: 'ai' };
  } catch (e) { return { ...fallback, source: 'offline', aiError: e.message }; }
}

module.exports = { enabled, review, refactor, umlView };
