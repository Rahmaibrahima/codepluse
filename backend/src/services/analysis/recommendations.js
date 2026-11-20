'use strict';

const SEV_WEIGHT = { high: 3, medium: 2, low: 1 };

/**
 * Rule-based knowledge base. Every smell type maps to: what it is, why it hurts, which refactoring
 * techniques fix it, concrete steps (personalised with the entity name) and a before/after example.
 */
const CATALOGUE = {
  LONG_METHOD: {
    title: 'Long method',
    category: 'Readability',
    effort: 'medium',
    techniques: ['Extract Method', 'Replace Temp with Query', 'Decompose Conditional'],
    why: 'Long methods hide several responsibilities in one place. They are hard to read, hard to test in isolation and attract merge conflicts.',
    headline: (s) => `Split \`${s.entity}\` into smaller methods`,
    explain: (s) => `\`${s.entity}\` contains ${s.value} lines of code (recommended maximum: ${s.threshold}).`,
    steps: (s) => [
      `Read \`${s.entity}\` and mark the blocks that each do one job (validate, calculate, format, save…).`,
      'Extract every block into a private method whose name says what it does, not how it does it.',
      'Replace explanatory comments with those method names, and pass only the data each new method needs.',
      'Keep the original method as a short "table of contents" that calls the new ones in order.',
      'Re-run your tests after each extraction so you always know which step broke something.',
    ],
    example: {
      before: 'function checkout(cart) {\n  // validate\n  if (!cart.items.length) throw new Error("empty");\n  // total\n  let total = 0;\n  for (const i of cart.items) total += i.price * i.qty;\n  // save\n  db.save({ cart, total });\n}',
      after: 'function checkout(cart) {\n  validate(cart);\n  const total = calculateTotal(cart);\n  save(cart, total);\n}',
    },
  },
  HIGH_COMPLEXITY: {
    title: 'High cyclomatic complexity',
    category: 'Maintainability',
    effort: 'medium',
    techniques: ['Decompose Conditional', 'Replace Conditional with Polymorphism', 'Guard Clauses', 'Extract Method'],
    why: 'Every decision path is another case to test and another place for a bug. Above ~10 paths most developers can no longer hold the logic in their head.',
    headline: (s) => `Reduce the number of decision paths in \`${s.entity}\``,
    explain: (s) => `\`${s.entity}\` has a cyclomatic complexity of ${s.value} (recommended maximum: ${s.threshold}), meaning at least ${s.value} independent paths need testing.`,
    steps: (s) => [
      `Turn the deepest or longest conditions in \`${s.entity}\` into well-named boolean methods (e.g. \`isEligible()\`).`,
      'Replace "if / else" ladders that choose behaviour by type or status with a lookup table or polymorphism (Strategy pattern).',
      'Return early for invalid or trivial cases (guard clauses) so the main path is not indented.',
      'Move each remaining branch body into its own method and cover each with a unit test.',
    ],
    example: {
      before: 'if (type === "A") { ... } else if (type === "B") { ... } else if (type === "C") { ... }',
      after: 'const handlers = { A: handleA, B: handleB, C: handleC };\n(handlers[type] ?? handleDefault)(order);',
    },
  },
  LONG_PARAMETER_LIST: {
    title: 'Long parameter list',
    category: 'Design',
    effort: 'low',
    techniques: ['Introduce Parameter Object', 'Preserve Whole Object', 'Builder'],
    why: 'Many parameters are easy to pass in the wrong order and make every call site noisy. They usually signal that some values belong together.',
    headline: (s) => `Group the parameters of \`${s.entity}\` into an object`,
    explain: (s) => `\`${s.entity}\` takes ${s.value} parameters (recommended maximum: ${s.threshold}).`,
    steps: (s) => [
      `Find parameters of \`${s.entity}\` that travel together (e.g. street, city, zip → Address).`,
      'Create a small class/record/struct for each group and give it meaningful names and validation.',
      'Change the signature to accept the new object, then update every caller.',
      'If many parameters are optional, use a Builder or named/default parameters instead.',
    ],
    example: {
      before: 'createUser(name, email, street, city, zip, country, phone)',
      after: 'createUser(name, email, new Address(street, city, zip, country), phone)',
    },
  },
  DEEP_NESTING: {
    title: 'Deeply nested code',
    category: 'Readability',
    effort: 'low',
    techniques: ['Guard Clauses', 'Extract Method', 'Replace Nested Conditional with Guard Clauses'],
    why: 'Each extra nesting level multiplies what the reader has to remember. Deep arrows of if/for/while are a leading cause of misread logic.',
    headline: (s) => `Flatten the nesting in \`${s.entity}\``,
    explain: (s) => `\`${s.entity}\` nests control structures ${s.value} levels deep (recommended maximum: ${s.threshold}).`,
    steps: (s) => [
      `Invert conditions in \`${s.entity}\` and \`return\` / \`continue\` early instead of wrapping the rest of the code in an else block.`,
      'Extract the body of inner loops into a method named after what one iteration does.',
      'Combine conditions that share the same outcome (`if (a) { if (b) … }` → `if (a && b) …`).',
    ],
    example: {
      before: 'if (user) {\n  if (user.active) {\n    if (user.hasRole("admin")) { run(); }\n  }\n}',
      after: 'if (!user || !user.active) return;\nif (!user.hasRole("admin")) return;\nrun();',
    },
  },
  GOD_CLASS: {
    title: 'God class',
    category: 'Design',
    effort: 'high',
    techniques: ['Extract Class', 'Move Method', 'Single Responsibility Principle'],
    why: 'A class that knows and does too much is touched by every change, is almost impossible to test and creates merge conflicts for the whole team.',
    headline: (s) => `Break \`${s.entity}\` into focused classes`,
    explain: (s) => `\`${s.entity}\` is doing too much: ${(s.reasons || []).join(', ')}.`,
    steps: (s) => [
      `List what \`${s.entity}\` is responsible for in one sentence per responsibility. Each "and" is a candidate for a new class.`,
      'Group methods and attributes that use the same data; each group becomes its own class (Extract Class).',
      'Move methods that mostly use another class\'s data into that class (Move Method).',
      `Let \`${s.entity}\` delegate to the new classes, then slowly remove the delegating methods as callers are updated.`,
    ],
    example: {
      before: 'class OrderManager { calculateTotal() {} sendEmail() {} printInvoice() {} saveToDb() {} }',
      after: 'class Order { calculateTotal() {} }\nclass OrderMailer { send(order) {} }\nclass InvoicePrinter { print(order) {} }\nclass OrderRepository { save(order) {} }',
    },
  },
  LARGE_FILE: {
    title: 'Large file',
    category: 'Structure',
    effort: 'medium',
    techniques: ['Extract Class', 'Move to Module'],
    why: 'Very large files are slow to navigate and usually hold several unrelated concepts.',
    headline: (s) => `Split \`${s.file}\` into smaller files`,
    explain: (s) => `\`${s.file}\` has ${s.value} lines of code (recommended maximum: ${s.threshold}).`,
    steps: (s) => [
      `Open \`${s.file}\` and list the classes or groups of functions inside it.`,
      'Move each class (or cohesive group of functions) to its own file named after it.',
      'Keep related files together in a folder/package and update the imports.',
    ],
    example: { before: 'models.js  // User, Order, Invoice, Product …', after: 'models/User.js\nmodels/Order.js\nmodels/Invoice.js\nmodels/Product.js' },
  },
  DUPLICATE_CODE: {
    title: 'Duplicated code',
    category: 'Maintainability',
    effort: 'medium',
    techniques: ['Extract Method', 'Pull Up Method', 'Template Method'],
    why: 'When the same logic exists in several places every bug fix and every change must be repeated, and copies inevitably drift apart.',
    headline: (s) => `Remove the duplicated block in \`${s.file}\` (line ${s.line})`,
    explain: (s) => `${s.value} lines starting at line ${s.line} of \`${s.file}\` also appear ${s.others && s.others.length ? `in ${s.others.map((o) => `${o.file}:${o.line}`).join(', ')}` : 'elsewhere in the project'}.`,
    steps: () => [
      'Compare the copies and note exactly what differs (usually a few values).',
      'Extract the shared part into one method/function and turn the differences into parameters.',
      'If the copies live in sibling classes, move the shared method to their common parent or a helper class.',
      'Replace every copy with a call to the new method and run the tests.',
    ],
    example: {
      before: '// in A.js\nconst tax = price * 0.14; total = price + tax - discount;\n// in B.js\nconst tax = price * 0.14; total = price + tax - discount;',
      after: '// pricing.js\nexport const finalPrice = (price, discount) => price + price * TAX_RATE - discount;',
    },
  },
  MAGIC_NUMBERS: {
    title: 'Magic numbers',
    category: 'Readability',
    effort: 'low',
    techniques: ['Replace Magic Number with Named Constant'],
    why: 'Unexplained numbers hide intent. When the value must change nobody knows which of the identical numbers are the same concept.',
    headline: (s) => `Give the numbers in \`${s.entity}\` a name`,
    explain: (s) => `\`${s.entity}\` uses ${s.value} unexplained numeric literals.`,
    steps: (s) => [
      `List the literals in \`${s.entity}\` and decide what each one means (a limit, a rate, a status code…).`,
      'Declare each as a named constant (or enum) near the top of the file or class.',
      'Replace the literal with the constant so the code reads like a sentence.',
    ],
    example: { before: 'if (age > 18 && score >= 75) { fee = price * 0.14; }', after: 'const ADULT_AGE = 18, PASS_MARK = 75, TAX_RATE = 0.14;\nif (age > ADULT_AGE && score >= PASS_MARK) { fee = price * TAX_RATE; }' },
  },
  EMPTY_CATCH: {
    title: 'Swallowed exception',
    category: 'Reliability',
    effort: 'low',
    techniques: ['Handle or Propagate Errors', 'Logging'],
    why: 'An empty catch hides failures: the program keeps running in a broken state and the root cause disappears.',
    headline: (s) => `Handle the exception caught at ${s.file}:${s.line}`,
    explain: (s) => `The catch/except block at line ${s.line} of \`${s.file}\` is empty, so errors are silently ignored.`,
    steps: () => [
      'Decide what should happen when this operation fails: retry, fall back to a default, or tell the user.',
      'At minimum log the error with enough context to find it later.',
      'If the failure truly cannot matter, catch the narrowest exception type and add a comment that explains why it is ignored.',
      'If this method cannot recover, let the exception propagate to a caller that can.',
    ],
    example: { before: 'try { save(order); } catch (e) { }', after: 'try { save(order); } catch (e) {\n  logger.error("Could not save order", { id: order.id, e });\n  throw new OrderNotSavedError(order.id, { cause: e });\n}' },
  },
  COMMENTED_OUT_CODE: {
    title: 'Commented-out code',
    category: 'Readability',
    effort: 'low',
    techniques: ['Delete Dead Code', 'Version Control'],
    why: 'Dead code confuses readers ("is this needed?") and goes stale. Version control already remembers old code.',
    headline: (s) => `Delete the commented-out code at ${s.file}:${s.line}`,
    explain: (s) => `${s.value} consecutive comment lines in \`${s.file}\` (from line ${s.line}) look like disabled code.`,
    steps: () => [
      'If the code is obsolete, delete it. Git history can bring it back at any time.',
      'If it is a plan for later, turn it into a TODO with an issue number instead of leaving the code.',
    ],
    example: { before: '// total = price * qty;\n// log(total);', after: '(removed. See git history)' },
  },
  DATA_CLASS: {
    title: 'Data class',
    category: 'Design',
    effort: 'low',
    techniques: ['Move Method', 'Encapsulate Field'],
    why: 'A class that only stores values pushes its behaviour into other classes, which then reach into its data (feature envy). It is fine for DTOs but a smell for domain objects.',
    headline: (s) => `Move behaviour into \`${s.entity}\``,
    explain: (s) => `\`${s.entity}\` has ${s.value} attributes but no behaviour of its own.`,
    steps: (s) => [
      `Look at the code that reads \`${s.entity}\` fields: calculations and validations on that data should live inside \`${s.entity}\`.`,
      'Move those methods into the class and make the fields private.',
      'If it is purely a transfer object (DTO / API model), leave it as is and mark it clearly as such.',
    ],
    example: { before: 'total = item.price * item.qty;   // computed outside Item', after: 'class Item { total() { return this.price * this.qty; } }' },
  },
};

function buildRecommendations(smells) {
  const list = smells.map((s) => {
    const c = CATALOGUE[s.type];
    const overshoot = Math.min(3, (s.value || 1) / (s.threshold || 1));
    return {
      id: s.id, smellId: s.id, type: s.type, typeTitle: c.title, severity: s.severity, category: c.category, effort: c.effort,
      title: c.headline(s), explanation: c.explain(s), why: c.why, techniques: c.techniques, steps: c.steps(s), example: c.example,
      file: s.file, line: s.line, endLine: s.endLine, entity: s.entity,
      priority: Math.round(SEV_WEIGHT[s.severity] * (1 + overshoot) * 10) / 10,
    };
  });
  return list.sort((a, b) => b.priority - a.priority);
}

const SMELL_TITLES = Object.fromEntries(Object.entries(CATALOGUE).map(([k, v]) => [k, v.title]));

module.exports = { buildRecommendations, SMELL_TITLES, CATALOGUE };
