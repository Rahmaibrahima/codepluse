'use strict';
// Analysis engine: parsers (5 languages), UML relationships, smells, recommendations, health score.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
require('./helpers/env')();
const { analyzeUploads } = require('../src/services/analysis');
const { toMermaid, toPlantUml } = require('../src/services/analysis/uml');
const { CATALOGUE } = require('../src/services/analysis/recommendations');

const dir = path.join(__dirname, 'samples');
const samples = fs.readdirSync(dir).map((n) => ({ name: n, buffer: fs.readFileSync(path.join(dir, n)) }));
const file = (name, code) => ({ name, buffer: Buffer.from(code) });

describe('analysis engine', () => {
  const r = analyzeUploads(samples);
  const rel = (a, b, t) => r.details.uml.relations.some((x) => x.from === a && x.to === b && x.type === t);

  it('detects all five languages', () => {
    assert.deepEqual(r.summary.languages.map((l) => l.language).sort(), ['cpp', 'csharp', 'java', 'javascript', 'python']);
  });

  it('infers UML relationships across languages', () => {
    assert.ok(rel('Circle', 'Shape', 'generalization'), 'Java: Circle extends Shape');
    assert.ok(rel('Shape', 'Drawable', 'realization'), 'Java: Shape implements Drawable');
    assert.ok(rel('Circle', 'Point', 'composition'), 'Java: Circle owns Point');
    assert.ok(rel('Canvas', 'Shape', 'aggregation'), 'Java: Canvas has Shapes');
    assert.ok(rel('Car', 'Wheel', 'aggregation'), 'C++: Car -> Wheel via constructor pointer');
    assert.ok(rel('Car', 'Engine', 'generalization'), 'C++: Car extends Engine');
    assert.ok(rel('Dog', 'Animal', 'generalization'), 'Python inheritance');
    assert.ok(rel('PremiumCart', 'Cart', 'generalization'), 'JS inheritance');
    // two classes are named Customer (shop.js and Orders.cs): Cart must link to the JavaScript one in its own file
    const jsCustomer = r.details.uml.classes.find((c) => c.name === 'Customer' && c.language === 'javascript');
    assert.ok(jsCustomer && rel('Cart', jsCustomer.id, 'aggregation'), 'JS constructor-parameter aggregation (same-file Customer)');
    const csCustomer = r.details.uml.classes.find((c) => c.name === 'Customer' && c.language === 'csharp');
    assert.ok(csCustomer && rel('Order', csCustomer.id, 'aggregation'), 'C#: Order -> its own Customer');
    assert.ok(r.details.uml.relations.filter((x) => x.type === 'generalization').every((x) => !x.label));
  });

  it('exports Mermaid and PlantUML', () => {
    assert.ok(toMermaid(r.details.uml).startsWith('classDiagram'));
    assert.ok(toPlantUml(r.details.uml).includes('@startuml'));
  });

  it('produces a bounded health score with sub-scores', () => {
    for (const k of ['overall', 'codeQuality', 'maintainability', 'reliability']) {
      assert.ok(r.health[k] >= 0 && r.health[k] <= 100, k);
    }
    assert.ok(['healthy', 'attention', 'risk'].includes(r.health.status));
  });

  it('has exactly 11 smell types, each with a full recommendation template', () => {
    assert.equal(Object.keys(CATALOGUE).length, 11);
    for (const [k, c] of Object.entries(CATALOGUE)) {
      assert.ok(c.title && c.why && c.techniques.length && c.example.before && c.example.after, k);
    }
  });

  it('detects empty catch and deep nesting in the samples', () => {
    assert.ok(r.details.smells.some((s) => s.type === 'EMPTY_CATCH'));
    assert.ok(r.details.smells.some((s) => s.type === 'DEEP_NESTING'));
  });

  it('detects long methods, long parameter lists and magic numbers', () => {
    const body = Array.from({ length: 45 }, (_, i) => `    total += ${i + 7} * x;`).join('\n');
    const code = `public class Big {\n  public int calc(int a, int b, int c, int d, int e, int f) {\n    int total = 0; int x = a;\n${body}\n    return total;\n  }\n}`;
    const out = analyzeUploads([file('Big.java', code)]);
    const types = new Set(out.details.smells.map((s) => s.type));
    assert.ok(types.has('LONG_METHOD'), 'long method');
    assert.ok(types.has('LONG_PARAMETER_LIST'), 'long parameter list');
    assert.ok(types.has('MAGIC_NUMBERS'), 'magic numbers');
  });

  it('detects duplicated code blocks', () => {
    // detector needs >= 6 consecutive code lines totalling >= 100 characters (avoids flagging trivial lines)
    const block = ['const subtotal = order.items.reduce((sum, item) => sum + item.price * item.qty, 0);',
      'const discount = order.customer.isPremium ? subtotal * 0.1 : 0;',
      'const shipping = subtotal - discount > 100 ? 0 : 9.99;',
      'const tax = (subtotal - discount) * order.region.taxRate;',
      'const total = subtotal - discount + shipping + tax;',
      'console.log(`Order ${order.id}: ${total.toFixed(2)}`);',
      'return { subtotal, discount, shipping, tax, total };'].join('\n');
    const out = analyzeUploads([file('a.js', `function priceA(order) {\n${block}\n}\n`), file('b.js', `function priceB(order) {\n${block}\n}\n`)]);
    assert.ok(out.details.smells.some((s) => s.type === 'DUPLICATE_CODE'));
  });

  it('gives one recommendation per smell, ordered by priority', () => {
    assert.equal(r.details.recommendations.length, r.details.smells.length);
    const pr = r.details.recommendations.map((x) => x.priority);
    assert.deepEqual([...pr].sort((a, b) => b - a), pr);
  });

  it('ignores vendor folders and unsupported files', () => {
    const out = analyzeUploads([file('node_modules/lib/x.js', 'class X {}'), file('notes.txt', 'hi'), file('src/App.java', 'class App {}')]);
    assert.equal(out.summary.files, 1);
  });

  it('reports a clear error when nothing can be analysed', () => {
    assert.throws(() => analyzeUploads([file('readme.md', '# hi')]), (e) => e.status === 422);
  });

  it('keeps going when one file cannot be parsed', () => {
    const out = analyzeUploads([file('broken.js', 'class { this is not javascript ((('), file('Ok.java', 'class Ok { int x; }')]);
    assert.equal(out.summary.files, 2);
    assert.ok(out.details.warnings.length >= 1);
  });

  it('Python: strips trailing comments from field types and treats annotated fields as instance fields', () => {
    const code = [
      'from dataclasses import dataclass',
      'from typing import ClassVar',
      '',
      '@dataclass(frozen=True)',
      'class Model:',
      '    likelihoods: dict  # observation id -> Likelihood',
      '    label: str = "a#b"  # default keeps its hash',
      '    VERSION: ClassVar[int] = 2',
      '    count = 0',
      '',
      '    def total(self) -> int:',
      '        return len(self.likelihoods)',
    ].join('\n');
    const out = analyzeUploads([file('model.py', code)]);
    const cls = out.details.uml.classes.find((c) => c.name === 'Model');
    const at = Object.fromEntries(cls.attributes.map((a) => [a.name, a]));
    assert.equal(at.likelihoods.type, 'dict');
    assert.equal(at.likelihoods.isStatic, false);
    assert.equal(at.label.type, 'str');
    assert.equal(at.VERSION.type, 'int');
    assert.equal(at.VERSION.isStatic, true);
    assert.equal(at.count.isStatic, true);
  });
});
