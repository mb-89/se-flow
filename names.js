// What a text of code gives a name, and where it uses one: for touched.js, which must not take a name of a function's inside for a name
// of the file. It reads the words and brackets of JavaScript, and the scopes: a parameter, a variable of a function, a loop or a catch
// belongs to what it stands in. A key, a method, a property after a dot, a text, a comment and a pattern are no use of a name; what
// stands in ${ } of a text is. A text that is no JavaScript is refused.
//   read(code) -> { list, leaves, uses, texts, own }
//   list: the items at the top, { t, v, at, end, kids }; t: id, num, text, re, p (a sign), ` or the bracket that opens (`$` for ${)
//   leaves: every word and sign without the comments, [{ at, v }]; texts: what stands in plain quotes
//   uses: [{ name, at, list, i, scope }], in the order of the text; useAt: the same by their place; bound(use): what gives it its meaning, { name, at, top, value }, or null
//   own: the names of the file, [{ name, at, top: true, value }]; value: { list, from, to } where a declaration gives one
'use strict';

const set = (s) => new Set(s.split(' '));
// Words that are no name; and of these, with some that can be a name elsewhere, the ones that an operand follows.
const WORDS = set('break case catch class const continue debugger default delete do else export extends finally for function if import in instanceof new return super switch this throw try typeof var void while with null true false let await yield');
const BEFORE = set('async await case class const default delete do else extends finally function in instanceof let new of return throw try typeof var void yield');
const BLOCK = set('do else finally try');
const BETWEEN = set('extends in instanceof of');
const CLOSES = { '(': ')', '[': ']', '{': '}', $: '}' };

const NUM = /(?:0[xXbBoO][\da-fA-F_]+|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?\d+)?)n?/y;
const WORD = /[#$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*/uy;
const SIGN = /=>|\.{3}|\?\.(?!\d)|\?\?=?|\+\+|--|[=!]==?|\*\*=?|&&=?|\|\|=?|<<=?|>>>?=?|[-+*/%&|^<>]=|[^]/y;
const REGEX = /\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\[\n])+\/\w*/y;
const QUOTED = /'(?:\\[^]|[^'\\\n])*'|"(?:\\[^]|[^"\\\n])*"/y;
const SPACE = /(?:\s|\/\/.*|\/\*[^]*?\*\/)+/y;

const is = (x, v) => !!x && x.t === 'p' && x.v === v;
const word = (list, i) => (list[i] && list[i].t === 'id' && !is(list[i - 1], '.') && !is(list[i - 1], '?.') ? list[i].v : '');
// Does an expression end with this item? Then a word after it begins something new, also where no `;` stands.
const operand = (list, i) => !!list[i] && list[i].t !== 'p' && !BEFORE.has(word(list, i));

function itemsOf(code) {
  const leaves = [], texts = [];
  let i = 0;
  const bad = (at, what) => new Error(`line ${code.slice(0, at).split('\n').length}: ${what}`);
  const take = (re) => { re.lastIndex = i; const m = re.exec(code); if (m) i = re.lastIndex; return m && m[0]; };
  // A `/` begins a pattern where no operand stands before it.
  const pattern = (list) => {
    const k = list.length - 1, x = list[k];
    if (!x) return true;
    if (x.t === '(') return ['if', 'while', 'for', 'with'].includes(word(list, k - 1));
    return x.t === '{' || (x.t === 'p' ? !['++', '--'].includes(x.v) : !operand(list, k));
  };
  function template(from) {
    const kids = [];
    let at = i;
    const text = () => { if (i > at) { kids.push({ t: 'text', v: code.slice(at, i), at, end: i }); leaves.push({ at, v: code.slice(at, i) }); } };
    for (; i < code.length; i++) {
      if (code[i] === '\\') i++;
      else if (code[i] === '`') { text(); i++; leaves.push({ at: i - 1, v: '`' }); return kids; }
      else if (code.startsWith('${', i)) { text(); const open = i; i += 2; leaves.push({ at: open, v: '${' }); kids.push({ t: '$', at: open, kids: group('$', open), end: i }); at = i--; }
    }
    throw bad(from, 'the text that begins with ` has no end');
  }
  function group(open, from) {
    const list = [];
    for (;;) {
      take(SPACE);
      if (i >= code.length) { if (open) throw bad(from, `the bracket ${open === '$' ? '${' : open} is not closed`); return list; }
      const at = i, c = code[i];
      const add = (t, v) => { list.push({ t, v, at, end: i }); leaves.push({ at, v }); };
      if (')]}'.includes(c)) {
        if (c !== CLOSES[open]) throw bad(at, `${c} closes no bracket`);
        i++; leaves.push({ at, v: c });
        return list;
      }
      if ('([{`'.includes(c)) {
        i++; leaves.push({ at, v: c });
        const x = { t: c, at };
        x.kids = c === '`' ? template(at) : group(c, at);
        x.end = i;
        list.push(x);
      } else if (c === '"' || c === "'") {
        const v = take(QUOTED);
        if (!v) throw bad(at, `the text that begins with ${c} has no end`);
        add('text', v); texts.push(v);
      } else if (/\d/.test(c) || (c === '.' && /\d/.test(code[i + 1] || ''))) add('num', take(NUM));
      else if (c === '/' && pattern(list)) { const v = take(REGEX); if (!v) throw bad(at, 'the pattern has no end'); add('re', v); }
      else { const v = take(WORD); if (v) add('id', v); else add('p', take(SIGN)); }
    }
  }
  if (code.startsWith('#!')) take(/.*/y);
  return { list: group('', 0), leaves, texts };
}

// Where the expression that begins at `i` ends: at a comma, a `;`, the `:` of what stands around it, or a word that begins something new.
function exprEnd(list, i, to = list.length) {
  let asks = 0;
  for (let k = i; k < to; k++) {
    if (is(list[k], ',') || is(list[k], ';') || (is(list[k], ':') && !asks--)) return k;
    if (is(list[k], '?')) asks++;
    if (k > i && begins(list, k)) return k;
  }
  return to;
}
const begins = (list, k) => { const w = word(list, k); return !!w && !BETWEEN.has(w) && operand(list, k - 1); };

function stmtEnd(list, i) {
  const w = word(list, i);
  if (!list[i] || list[i].t === '{') return i + 1;
  if (['if', 'while', 'for', 'with', 'switch'].includes(w)) {
    const after = stmtEnd(list, i + (word(list, i + 1) === 'await' ? 3 : 2));
    return w === 'if' && word(list, after) === 'else' ? stmtEnd(list, after + 1) : after;
  }
  if (w === 'do') return stmtEnd(list, stmtEnd(list, i + 1)); // `while (x);` reads as a loop with no body
  if (w === 'try') {
    let k = i + 2;
    if (word(list, k) === 'catch') k += list[k + 1].t === '(' ? 3 : 2;
    return word(list, k) === 'finally' ? k + 2 : k;
  }
  for (let k = i; k < list.length; k++) if (is(list[k], ';')) return k + 1; else if (k > i && begins(list, k)) return k;
  return list.length;
}

function read(code) {
  const { list: top, leaves, texts } = itemsOf(code);
  const uses = [];
  const scopeIn = (up, isFunction) => { const s = { up, names: new Map() }; s.home = isFunction || !up ? s : up.home; return s; };
  const root = scopeIn(null);
  const give = (scope, x) => {
    const b = scope.names.get(x.v);
    if (b) { b.times++; return b; }
    const n = { name: x.v, at: x.at, top: scope === root, times: 1 };
    scope.names.set(x.v, n);
    return n;
  };
  const use = (list, i, scope) => { uses.push({ name: list[i].v, at: list[i].at, list, i, scope }); };

  // Items from..to of a list, one after the other. asExpr: the first one begins an expression, no statement.
  function walk(list, scope, asExpr = false, from = 0, to = list.length) {
    // `{` begins an object, and `function` and `class` give no name to the scope, where an expression begins.
    const inExpr = (i) => {
      if (i === from) return asExpr;
      const p = list[i - 1];
      if (is(p, ':')) {
        for (let k = i - 2; k >= from; k--) { if (is(list[k], '?')) return true; if (is(list[k], ';') || ['case', 'default'].includes(word(list, k))) return false; }
        return false;
      }
      if (p.t === 'p') return p.v !== ';';
      const w = word(list, i - 1);
      return BEFORE.has(w) && !BLOCK.has(w);
    };
    let i = from;
    while (i < to) {
      const x = list[i], w = word(list, i);
      if (is(list[i + 1], '=>') && (w || x.t === '(')) i = arrow(list, i, scope, to);
      else if (x.t === '`') { for (const k of x.kids) if (k.t === '$') walk(k.kids, scope, true); i++; }
      else if (x.t === '{') { if (inExpr(i)) members(x.kids, scope, false); else walk(x.kids, scopeIn(scope)); i++; }
      else if (x.kids) { walk(x.kids, scope, true); i++; }
      else if (!w) i++;
      else if (w === 'const' || w === 'var' || (w === 'let' && list[i + 1] && (list[i + 1].t === '[' || list[i + 1].t === '{' || (word(list, i + 1) && !BETWEEN.has(list[i + 1].v))))) i = declare(list, i, scope, to);
      else if (w === 'function') i = fn(list, i, scope, inExpr(word(list, i - 1) === 'async' && i > from ? i - 1 : i));
      else if (w === 'class') i = klass(list, i, scope, inExpr(i));
      else if (w === 'catch' && list[i + 1].t === '(') { const s = scopeIn(scope); several(list[i + 1].kids, s, s); walk(list[i + 2].kids, s); i += 3; }
      else if (w === 'for') i = loop(list, i, scope);
      else if ((w === 'break' || w === 'continue') && word(list, i + 1) && !code.slice(x.end, list[i + 1].at).includes('\n')) i += 2;
      else {
        const joins = (w === 'async' && list[i + 1] && (word(list, i + 1) || (list[i + 1].t === '(' && is(list[i + 2], '=>')))) || (w === 'of' && operand(list, i - 1));
        const label = is(list[i + 1], ':') && !inExpr(i) && !(i > from && word(list, i - 1) === 'case');
        if (!WORDS.has(w) && !joins && !label) use(list, i, scope);
        i++;
      }
    }
  }
  function arrow(list, i, scope, to) {
    const s = scopeIn(scope, true);
    if (list[i].t === '(') several(list[i].kids, s, s); else give(s, list[i]);
    const body = list[i + 2];
    if (body && body.t === '{') { walk(body.kids, s); return i + 3; }
    const end = exprEnd(list, i + 2, to);
    walk(list, s, true, i + 2, end);
    return end;
  }
  // From the bracket of the parameters on: `(a, b) { }`.
  function call(list, k, s) {
    if (list[k]) several(list[k].kids || [], s, s);
    if (list[k + 1]) walk(list[k + 1].kids || [], s);
    return k + 2;
  }
  function fn(list, i, scope, inExpr) {
    const s = scopeIn(scope, true);
    let k = i + 1;
    if (is(list[k], '*')) k++;
    if (word(list, k)) give(inExpr ? s : scope, list[k++]);
    return call(list, k, s);
  }
  function klass(list, i, scope, inExpr) {
    const s = scopeIn(scope);
    let k = i + 1;
    if (word(list, k) && word(list, k) !== 'extends') give(inExpr ? s : scope, list[k++]);
    const from = k + 1;
    while (k < list.length && list[k].t !== '{') k++;
    if (k > from) walk(list, scope, true, from, k);
    if (list[k]) members(list[k].kids, s, true);
    return k + 1;
  }
  // What stands in the brackets of an object or a class.
  function members(list, scope, ofClass) {
    const value = (k) => { const e = exprEnd(list, k); walk(list, scope, true, k, e); return e; };
    for (let k = 0; k < list.length;) {
      if (is(list[k], ',') || is(list[k], ';')) { k++; continue; }
      if (is(list[k], '...')) { k = value(k + 1); continue; }
      while (is(list[k], '*') || (['async', 'get', 'set', 'static'].includes(word(list, k)) && list[k + 1] && list[k + 1].t !== '(' && (list[k + 1].t !== 'p' || is(list[k + 1], '*')))) k++;
      if (list[k].t === '{') { walk(list[k++].kids, scopeIn(scope, true)); continue; } // static { }
      const key = k++;
      if (list[key].t === '[') walk(list[key].kids, scope, true);
      if (list[k] && list[k].t === '(') { k = call(list, k, scopeIn(scope, true)); continue; }
      if (!ofClass && word(list, key) && !is(list[k], ':')) use(list, key, scope);
      if (is(list[k], ':') || is(list[k], '=')) k = value(k + 1);
    }
  }
  // One name, or names taken apart with { } or [ ]. to: the scope that gets them; scope: where their defaults are read.
  function names(x, to, scope) {
    if (!x) return null;
    if (x.t === 'id') return give(to, x);
    if (x.t === '[') several(x.kids, to, scope);
    if (x.t !== '{') return null;
    for (let k = 0; k < x.kids.length;) {
      const l = x.kids;
      if (is(l[k], ',') || is(l[k], '...')) { k++; continue; }
      if (l[k].t === '[') walk(l[k].kids, scope, true);
      if (is(l[k + 1], ':')) k += 2;
      k = withDefault(l, k, to, scope).end;
    }
    return null;
  }
  function withDefault(list, k, to, scope) {
    const name = names(list[k], to, scope);
    if (!is(list[k + 1], '=')) return { name, end: k + 1 };
    const end = exprEnd(list, k + 2);
    walk(list, scope, true, k + 2, end);
    return { name, end, value: { list, from: k + 2, to: end } };
  }
  function several(list, to, scope) {
    for (let k = 0; k < list.length;) k = is(list[k], ',') || is(list[k], '...') ? k + 1 : withDefault(list, k, to, scope).end;
  }
  function declare(list, i, scope, to) {
    const home = word(list, i) === 'var' ? scope.home : scope;
    let k = i + 1;
    for (;;) {
      const d = withDefault(list, k, home, scope);
      if (d.name && d.value) d.name.value = d.value;
      k = d.end;
      if (k >= to || !is(list[k], ',')) return k;
      k++;
    }
  }
  function loop(list, i, scope) {
    const s = scopeIn(scope);
    const k = i + (word(list, i + 1) === 'await' ? 2 : 1);
    walk(list[k].kids, s);
    const end = stmtEnd(list, k + 1);
    walk(list, s, false, k + 1, end);
    return end;
  }

  walk(top, root);
  uses.sort((a, b) => a.at - b.at);
  return { list: top, leaves, texts, uses, useAt: new Map(uses.map((u) => [u.at, u])), own: [...root.names.values()].sort((a, b) => a.at - b.at) };
}

function bound(use) {
  for (let s = use.scope; s; s = s.up) if (s.names.has(use.name)) return s.names.get(use.name);
  return null;
}

module.exports = { read, bound, exprEnd };
