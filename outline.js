// The outline of a source: its units, so that two versions of a file can be compared unit by unit (touched.js; SPEC R10.d), and so that what
// Chromium says of a built page finds its unit (test/page/cover.cjs). A unit is one of these:
//   module    the code of the file that stands outside any other unit. It runs when the file is loaded;
//   function  a function, also one with no name of its own: then its label says what it is handed to, like `x.addEventListener("click")`;
//   value     a constant or variable whose first value is only made, by no call: `const MAX = 5`, `const { a } = require('./a.js')`;
//   export    one name of `module.exports = { ... }`;
//   rule      a rule of the look: its selector, and the @media around it. A value of the look, like `--edge`, is a `value`.
// The text of a unit is its tokens without those of the units in it, so a comment or a line break changes none. A unit that is only declared
// (a function or value with a name, an export) leaves no trace in the unit around it: it does nothing until something uses its name.
//
// Node has no public parser. The one that node carries (acorn) is there with --expose-internals, so the work is done in a node of its own.
'use strict';
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const PARSER = 'internal/deps/acorn/acorn/dist/acorn';
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);

// { name: text } -> { name: units }. A unit: { name, kind, up (the place of the unit around it, -1 for the module), hash, deep (with all
// that is in it), uses, props, loads, binds (the names that it gives a meaning itself), from, start, end }. The name of a text ends in .js, .css or .html; any other text is one unit.
function outlines(texts) {
  if (!Object.keys(texts).length) return {};
  const r = spawnSync(process.execPath, ['--expose-internals', __filename], { input: JSON.stringify(texts), encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, NODE_OPTIONS: '' } });
  if (r.status !== 0) throw new Error(`tests: the sources cannot be read as code: ${(r.stderr || String(r.error)).split('\n').find((l) => /^\w*Error: /.test(l)) || r.stderr}; expected the parser that node 22 carries, and sources without a mistake; remedy: use node 22, and run node --check on the changed files`);
  return JSON.parse(r.stdout);
}

function unitsOf(acorn, text) {
  const units = [], tokens = [];
  const ast = acorn.parse(text, { ecmaVersion: 'latest', allowReturnOutsideFunction: true, allowHashBang: true, onToken: tokens });
  const add = (name, kind, up, node, more = {}) => units.push({ name, kind, up, start: node.start, end: node.end, own: [node.start, node.end], cuts: [], marks: [], uses: new Set(), props: new Set(), loads: new Set(), binds: new Set(), ...more }) - 1;
  const isFn = (n) => !!n && /^(Function|ArrowFunction)/.test(n.type);
  const fileOf = (n) => (n && n.type === 'CallExpression' && n.callee.name === 'require' && n.arguments.length === 1 && typeof n.arguments[0].value === 'string' && n.arguments[0].value[0] === '.' ? n.arguments[0].value : null);
  const pure = (n) => {
    if (!n || isFn(n) || fileOf(n)) return true;
    switch (n.type) {
      case 'Literal': case 'Identifier': case 'ThisExpression': return true;
      case 'TemplateLiteral': return n.expressions.every(pure);
      case 'ArrayExpression': return n.elements.every((e) => !e || pure(e));
      case 'ObjectExpression': return n.properties.every(pure);
      case 'Property': return (!n.computed || pure(n.key)) && pure(n.value);
      case 'SpreadElement': case 'UnaryExpression': return n.operator !== 'delete' && pure(n.argument);
      case 'BinaryExpression': case 'LogicalExpression': return pure(n.left) && pure(n.right);
      case 'ConditionalExpression': return pure(n.test) && pure(n.consequent) && pure(n.alternate);
      case 'MemberExpression': return pure(n.object) && (!n.computed || pure(n.property));
      case 'NewExpression': return ['Set', 'Map'].includes(n.callee.name) && n.arguments.every(pure);
      default: return false;
    }
  };
  const isExports = (n) => n.type === 'MemberExpression' && n.object.name === 'module' && n.property.name === 'exports';
  const textOf = (n) => text.slice(n.start, n.end).replace(/\s+/g, ' ');
  const keyOf = (n) => (n.computed ? textOf(n) : String(n.name || n.value || ''));
  // What a function with no name is there for, from the node around it.
  const label = (n, over) => {
    if (n.id) return n.id.name;
    if (!over) return '';
    if (/^(Property|MethodDefinition|PropertyDefinition)$/.test(over.type)) return `.${keyOf(over.key)}`;
    if (over.type === 'AssignmentExpression') return `${textOf(over.left)} =`;
    if (/^(Call|New)Expression$/.test(over.type)) { const first = over.arguments[0]; return `${textOf(over.callee).slice(-60)}(${first && first.type === 'Literal' ? JSON.stringify(first.value) : ''})`; }
    return '';
  };
  // The names that a pattern gives a meaning: a parameter, or what stands left of the `=`.
  const bind = (at, p) => {
    if (!p) return;
    if (p.type === 'Identifier') units[at].binds.add(p.name);
    else for (const x of { ObjectPattern: (o) => o.properties.map((q) => q.value || q.argument), ArrayPattern: (o) => o.elements, AssignmentPattern: (o) => [o.left], RestElement: (o) => [o.argument] }[p.type](p)) bind(at, x);
  };
  const enter = (n, name, up) => { const at = add(name, 'function', up, n); for (const p of n.params) bind(at, p); within(n, at); };
  const children = (n) => Object.keys(n).filter((k) => k !== 'type').flatMap((k) => (Array.isArray(n[k]) ? n[k] : [n[k]])).filter((c) => c && typeof c.type === 'string');
  // `declared`: a unit that leaves no trace in the one around it.
  const cut = (at, node) => units[at].cuts.push([node.start, node.end]);
  function within(n, at) { for (const c of children(n)) visit(c, at, n); }
  function visit(n, at, over) {
    if (n.type === 'FunctionDeclaration') { cut(at, n); return void enter(n, n.id ? n.id.name : '', at); }
    if (isFn(n)) { cut(at, n); units[at].marks.push([n.start, `function ${label(n, over)}`]); return void enter(n, label(n, over), at); }
    if (n.type === 'VariableDeclaration') return declared(n, at, over);
    if (n.type === 'ExpressionStatement' && n.expression.type === 'AssignmentExpression' && isExports(n.expression.left) && units[at].kind === 'module') {
      const what = n.expression.right;
      if (what.type === 'ObjectExpression' && what.properties.every((p) => p.type === 'Property' && !p.computed && pure(p.value))) {
        cut(at, n);
        for (const p of what.properties) { const e = add(keyOf(p.key), 'export', at, p); isFn(p.value) ? visit(p.value, e, p) : visit(p.value, e, null); }
        return undefined;
      }
      if (pure(what)) { cut(at, n); visit(what, add('*', 'export', at, n), null); return undefined; }
    }
    if (n.type === 'CatchClause') bind(at, n.param);
    if (n.type === 'ClassDeclaration') bind(at, n.id);
    const f = fileOf(n);
    if (f) units[at].loads.add(f);
    if (n.type === 'Identifier') { units[at].uses.add(n.name); return undefined; }
    if (n.type === 'MemberExpression' && !n.computed) { visit(n.object, at, n); units[at].props.add(n.property.name); return undefined; }
    if (/^(Property|MethodDefinition|PropertyDefinition)$/.test(n.type) && !n.computed) { units[at].props.add(keyOf(n.key)); if (n.value) visit(n.value, at, n); return undefined; }
    return within(n, at);
  }
  function declared(n, at, over) {
    const loop = over && /^For/.test(over.type);
    let last = n.start;
    for (const d of n.declarations) {
      units[at].cuts.push([last, d.start]);
      last = d.end;
      const f = fileOf(d.init);
      const take = !loop && d.init !== undefined && pure(d.init);
      if (take && d.id.type === 'Identifier') {
        cut(at, d);
        if (isFn(d.init)) enter(d.init, d.id.name, at);
        else { const v = add(d.id.name, 'value', at, d, f ? { from: [f, '*'] } : {}); if (d.init && !f) visit(d.init, v, null); }
      } else if (take && f && d.id.type === 'ObjectPattern' && d.id.properties.every((p) => p.type === 'Property' && !p.computed && p.value.type === 'Identifier')) {
        cut(at, d);
        for (const p of d.id.properties) add(p.value.name, 'value', at, p, { from: [f, keyOf(p.key)] });
      } else { units[at].marks.push([d.start, n.kind]); bind(at, d.id); within(d, at); }
    }
    units[at].cuts.push([last, n.end]);
  }
  within(ast, add('', 'module', -1, { start: 0, end: text.length }));
  // Each token belongs to the innermost unit around it that does not cut it out.
  for (const u of units) {
    const cuts = u.cuts.sort((a, b) => a[0] - b[0]);
    const mine = [...u.marks];
    let c = 0;
    for (let k = first(tokens, u.start); k < tokens.length && tokens[k].start < u.end; k++) {
      while (c < cuts.length && cuts[c][1] <= tokens[k].start) c++;
      if (c < cuts.length && tokens[k].start >= cuts[c][0]) continue;
      if (tokens[k].type.label !== 'eof') mine.push([tokens[k].start, text.slice(tokens[k].start, tokens[k].end)]);
    }
    const words = mine.sort((a, b) => a[0] - b[0]).map((m) => m[1]);
    // The name of a function is no part of its text, so a function with a new name is found again.
    if (u.kind === 'function' && /^function$/.test(words.find((w) => w !== 'async')) && words.includes(u.name)) words.splice(words.indexOf(u.name), 1);
    if (u.kind === 'value' || u.kind === 'export') { if (words[0] === u.name) words.shift(); if (u.from) words.push(...u.from); }
    u.hash = sha(words.join('\n'));
  }
  const deep = units.map((u) => [u.hash]);
  for (let k = units.length - 1; k > 0; k--) deep[units[k].up].push(sha(deep[k].join()));
  return units.map((u, k) => ({ name: u.name, kind: u.kind, up: u.up, hash: u.hash, deep: sha(deep[k].join()), uses: [...u.uses], props: [...u.props], loads: [...u.loads], binds: [...u.binds], from: u.from, start: u.start, end: u.end }));
}
// The first token that starts at `at` or later.
function first(tokens, at) { let a = 0, b = tokens.length; while (a < b) { const m = (a + b) >> 1; if (tokens[m].start < at) a = m + 1; else b = m; } return a; }

const plainUnit = (name, kind, text, start = 0, end = text.length) => ({ name, kind, up: kind === 'module' ? -1 : 0, hash: sha(text), deep: sha(text), uses: [], props: [], loads: [], binds: [], start, end });

// The look: one unit for each rule and each value. A value (`--edge: ...`) stands apart from the rule that holds it.
function rulesOf(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, (c) => ' '.repeat(c.length));
  const units = [plainUnit('', 'module', '')], flat = (t) => t.trim().replace(/\s+/g, ' ');
  const words = (t) => [...new Set(t.match(/-{0,2}[A-Za-z_][\w-]*/g) || [])];
  // The end of what starts at `i`: the place of the `;`, `{` or `}` that ends it, or the end of the text.
  const stop = (i) => { let depth = 0; for (; i < text.length; i++) { const c = text[i]; if (c === '\\') i++; else if (c === '"' || c === "'") { for (i++; i < text.length && text[i] !== c; i++) if (text[i] === '\\') i++; } else if ('(['.includes(c)) depth++; else if (')]'.includes(c)) depth--; else if (depth <= 0 && ';{}'.includes(c)) return i; } return i; };
  const closing = (i) => { for (let depth = 1; ; i++) { i = stop(i); if (i >= text.length) return i; if (text[i] === '{') depth++; else if (text[i] === '}' && !--depth) return i; } };
  const unit = (name, kind, start, end, own, over) => { const u = plainUnit(name, kind, `${over}\n${own}`, start, end); u.uses = words(own); units.push(u); };
  const block = (from, to, over) => {
    for (let i = from; i < to;) {
      const start = i + text.slice(i, to).search(/\S/), at = stop(i);
      if (start < i || at >= to) return;
      if (text[at] !== '{') { i = at + 1; continue; }
      const head = flat(text.slice(start, at)), end = Math.min(closing(at + 1), to);
      if (/^@(media|supports|layer|container)\b/.test(head)) block(at + 1, end, `${over}${head} `);
      else if (/^@(-\w+-)?keyframes\b/.test(head)) unit(head.split(' ')[1], 'value', start, end + 1, flat(text.slice(at + 1, end)), over);
      else {
        const own = [];
        for (let k = at + 1; k < end;) {
          const e = Math.min(stop(k), end), part = flat(text.slice(k, e)), value = /^(--[\w-]+)\s*:\s*(.*)$/.exec(part);
          if (value) unit(value[1], 'value', k + text.slice(k, e).search(/\S/), e, value[2], `${over}${head}`); else if (part) own.push(part.replace(/\s*:\s*/, ': '));
          k = e + 1;
        }
        unit(`${over}${head}`, 'rule', start, end + 1, own.join(';\n'), '');
      }
      i = end + 1;
    }
  };
  block(0, text.length, '');
  return units;
}
// The markup of the page without its look, which rulesOf reads. A text for agents (a script that no browser runs) is a unit of its own.
function markupOf(text) {
  const forAgents = [];
  const rest = text.replace(/<style>[\s\S]*?<\/style>|<script\b[^>]*\btype="text\/[\s\S]*?<\/script>|<!--(?!LOOK|LOADER)[\s\S]*?-->/g, (x) => { if (x.startsWith('<script')) forAgents.push(plainUnit((/\bid="([^"]*)"/.exec(x) || [])[1] || '', 'value', x)); return ''; });
  return [plainUnit('', 'module', rest.replace(/\s+/g, ' ')), ...forAgents];
}

// The units of two versions of a file that are the same one: Map(place in `was` -> place in `now`). Of the units in one unit: first those with
// the same name and text, then those with the same name, then those with the same text and another name; else it is gone, or new.
function pair(was, now) {
  const to = new Map([[0, 0]]);
  const under = (units, up) => units.flatMap((u, k) => (u.up === up ? [k] : []));
  const go = (a, b) => {
    let left = under(was, a), right = under(now, b);
    for (const same of [(x, y) => x.name === y.name && x.deep === y.deep, (x, y) => x.name === y.name && x.hash === y.hash, (x, y) => x.name === y.name, (x, y) => x.kind === y.kind && x.deep === y.deep]) {
      left = left.filter((x) => {
        const k = right.findIndex((y) => same(was[x], now[y]));
        if (k < 0) return true;
        to.set(x, right[k]);
        go(x, right[k]);
        right.splice(k, 1);
        return false;
      });
    }
  };
  go(0, 0);
  return to;
}

module.exports = { outlines, pair, sha };
if (require.main === module) {
  const acorn = require(PARSER);
  const texts = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
  const one = (name, text) => (/\.c?js$/.test(name) ? unitsOf(acorn, text) : name.endsWith('.css') ? rulesOf(text) : name.endsWith('.html') ? markupOf(text) : [plainUnit('', 'module', text.trim())]);
  process.stdout.write(JSON.stringify(Object.fromEntries(Object.entries(texts).map(([name, text]) => {
    try { return [name, one(name, text)]; } catch (e) { throw new Error(`${name}: ${e.message}`); }
  }))));
}
