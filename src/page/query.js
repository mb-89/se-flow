// The filter language of a list: words, name: value, and, or, not, brackets, * for any text, "a phrase" and /pattern/ (with
// /pattern/c the case counts). Two terms side by side are "and"; a minus before a term is "not"; case is ignored.
// From obs-html (https://github.com/mb-89/obs-html, a03a2b0, src/obs_html/query.js; MIT, the same owner).
// Changed: a CommonJS module; a record is its text and its fields, by their names in lower case; the case folding needs no
// table; a text that cannot be read says what is missing. Left out: the marks of a note, the places that a term matched, and
// the drill-down into a figure.
//
//   compile(text) -> { match(record) }, or an Error that says what it cannot read
//   record: { text: what a term with no name looks in, fields: { name: text } }; a field that has nothing is not there
'use strict';

const incomplete = (what) => new Error(`${what} is missing`);
const cannot = (text) => new Error(`cannot read "${text}"`);

// Two letters are one when their capitals are: "ß" is "ss", and a sigma is a sigma. Only the "ı" stays apart from the "i", as in
// Unicode's table.
const fold = (text) => (/^[\0-\x7f]*$/.test(text) ? text.toLowerCase() : Array.from(text, (c) => (c === 'ı' ? c : c.toLowerCase().toUpperCase().toLowerCase())).join(''));

function lex(source) {
  const tokens = [];
  const signs = Array.from(source);
  let at = 0;
  while (at < signs.length) {
    const sign = signs[at];
    if (/\s/.test(sign)) at += 1;
    else if (sign === '(' || sign === ')' || sign === ':') { tokens.push({ kind: sign, text: sign }); at += 1; } else if (sign === '"') {
      let end = at + 1, text = '';
      while (end < signs.length && signs[end] !== '"') {
        if (signs[end] === '\\' && ['\\', '"'].includes(signs[end + 1])) end += 1;
        text += signs[end];
        end += 1;
      }
      if (end >= signs.length) throw incomplete('the second "');
      tokens.push({ kind: 'quoted', text });
      at = end + 1;
    } else if (sign === '/') {
      let end = at + 1;
      while (end < signs.length && signs[end] !== '/') end += signs[end] === '\\' ? 2 : 1;
      if (end >= signs.length) throw incomplete('the second /');
      const matchCase = signs[end + 1] === 'c' && (end + 2 >= signs.length || /[\s()]/.test(signs[end + 2]));
      tokens.push({ kind: 'regex', text: signs.slice(at + 1, end).join(''), matchCase });
      at = end + (matchCase ? 2 : 1);
    } else {
      let end = at;
      while (end < signs.length && !/[\s():"]/.test(signs[end])) end += 1;
      const text = signs.slice(at, end).join('');
      const word = text.toLowerCase();
      tokens.push({ kind: ['and', 'or', 'not'].includes(word) ? word : 'word', text });
      at = end;
    }
  }
  return tokens;
}

const VALUE = ['word', 'quoted', 'regex'];
const quote = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The test of one text against a value. Without the case, an expression looks at the text and at its folding.
function test({ kind, text, matchCase }) {
  if (kind !== 'regex' && !text.includes('*')) { const needle = fold(text); return (t) => fold(t).includes(needle); }
  let expression;
  try { expression = new RegExp(kind === 'regex' ? text : text.split('*').map((part) => quote(fold(part))).join('.*'), matchCase ? '' : 'i'); } catch (e) { throw cannot(`/${text}/`); }
  return (t) => expression.test(t) || (!matchCase && expression.test(fold(t)));
}

function clause(name, value) {
  const hit = test(value);
  const field = name && name.toLowerCase();
  return (record) => { const t = field ? record.fields[field] : record.text; return t !== undefined && hit(String(t)); };
}

// or, and, not, then a term or a bracket: each answers a function of the record.
function parse(tokens) {
  let at = 0;
  const peek = () => (tokens[at] || {}).kind;
  function or() {
    const parts = [and()];
    while (peek() === 'or') { at += 1; parts.push(and()); }
    return (record) => parts.some((p) => p(record));
  }
  function and() {
    const parts = [not()];
    while (peek() === 'and' || [...VALUE, '(', 'not'].includes(peek())) { if (peek() === 'and') at += 1; parts.push(not()); }
    return (record) => parts.every((p) => p(record));
  }
  function not() {
    if (peek() !== 'not') return term();
    at += 1;
    const child = not();
    return (record) => !child(record);
  }
  function term() {
    const first = tokens[at];
    if (!first) throw incomplete('a word at the end');
    if (first.kind !== '(' && !VALUE.includes(first.kind)) throw cannot(first.text);
    at += 1;
    if (first.kind === '(') {
      const inner = or();
      if (peek() !== ')') throw peek() ? cannot(tokens[at].text) : incomplete('the second bracket');
      at += 1;
      return inner;
    }
    const minus = first.kind === 'word' && first.text.length > 1 && first.text.startsWith('-');
    const word = minus ? { ...first, text: first.text.slice(1) } : first;
    let one;
    if (first.kind !== 'regex' && peek() === ':') {
      at += 1;
      const value = tokens[at];
      if (!value || !VALUE.includes(value.kind)) throw incomplete(`the value after "${first.text}:"`);
      at += 1;
      one = clause(word.text, value);
    } else one = clause('', word);
    return minus ? (record) => !one(record) : one;
  }
  const root = or();
  if (at < tokens.length) throw cannot(tokens[at].text);
  return root;
}

function compile(text) {
  const tokens = lex(text);
  return { match: tokens.length ? parse(tokens) : () => true };
}

module.exports = { compile };
