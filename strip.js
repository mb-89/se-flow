// Makes the bundle of flow.html smaller without changing what it does (SE's 500 KB limit for the page). For one
// module's source: drops the comments, the indentation, the trailing blanks and the empty lines. Strings, template
// literals (with their ${...} parts) and regular expression literals are copied as they are. Line breaks between
// statements stay, so automatic semicolons fall where they fell. build.js checks that each stripped module still
// parses.
'use strict';

// After one of these, a "/" starts a regular expression; after anything else it divides.
const BEFORE_REGEX = new Set('(,=:[!&|?{};+-*%<>~^'.split(''));
const REGEX_WORDS = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'instanceof', 'yield', 'await']);

function strip(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  // The last character of code written, and the word it ends, to tell a regular expression from a division.
  let last = '';
  let word = '';
  const emit = (s) => { out += s; };
  const code = (c) => {
    out += c;
    if (!/\s/.test(c)) {
      word = /[\w$]/.test(c) ? (/[\w$]/.test(last) ? word + c : c) : '';
      last = c;
    }
  };
  // A quoted string from i (at its quote); returns the index after it.
  function quoted(at) {
    const q = src[at];
    let k = at + 1;
    while (k < n && src[k] !== q) {
      if (src[k] === '\\') k++;
      else if (src[k] === '\n') throw new Error('strip: a line break in a string at ' + at);
      k++;
    }
    return k + 1;
  }
  // A template literal from at (at its backtick); returns the index after it.
  function template(at) {
    let k = at + 1;
    while (k < n && src[k] !== '`') {
      if (src[k] === '\\') k += 2;
      else if (src[k] === '$' && src[k + 1] === '{') k = expression(k + 2);
      else k++;
    }
    if (k >= n) throw new Error('strip: an open template literal at ' + at);
    return k + 1;
  }
  // The code of a ${...} part from at (after "${"); returns the index after its "}".
  function expression(at) {
    let k = at, depth = 0;
    while (k < n) {
      const c = src[k];
      if (c === '"' || c === "'") k = quoted(k);
      else if (c === '`') k = template(k);
      else if (c === '{') { depth++; k++; }
      else if (c === '}') { if (depth === 0) return k + 1; depth--; k++; }
      else k++;
    }
    throw new Error('strip: an open ${ at ' + at);
  }
  // A regular expression literal from at (at its "/"); returns the index after its flags.
  function regex(at) {
    let k = at + 1, cls = false;
    while (k < n) {
      const c = src[k];
      if (c === '\\') { k += 2; continue; }
      if (c === '\n') throw new Error('strip: a line break in a regular expression at ' + at);
      if (c === '[') cls = true;
      else if (c === ']') cls = false;
      else if (c === '/' && !cls) break;
      k++;
    }
    k++;
    while (k < n && /[a-z]/i.test(src[k])) k++;
    return k;
  }
  const newline = () => {
    out = out.replace(/[ \t]+$/, '');
    if (out !== '' && !out.endsWith('\n')) out += '\n';
  };
  while (i < n) {
    const c = src[i];
    if (c === '\n') { newline(); i++; while (i < n && (src[i] === ' ' || src[i] === '\t')) i++; continue; }
    if (c === '"' || c === "'") { const e = quoted(i); emit(src.slice(i, e)); last = c; word = ''; i = e; continue; }
    if (c === '`') { const e = template(i); emit(src.slice(i, e)); last = c; word = ''; i = e; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') {
      const e = src.indexOf('*/', i + 2);
      if (e < 0) throw new Error('strip: an open block comment at ' + i);
      // A comment that spans lines ends a line, as it did; else it is a blank.
      if (src.slice(i, e).includes('\n')) newline(); else if (out !== '' && !/[ \t\n]$/.test(out)) emit(' ');
      i = e + 2;
      // At the start of a line, the blanks after the comment are indentation too.
      if (out === '' || out.endsWith('\n')) while (i < n && (src[i] === ' ' || src[i] === '\t')) i++;
      continue;
    }
    if (c === '/' && (last === '' || BEFORE_REGEX.has(last) || REGEX_WORDS.has(word))) {
      const e = regex(i); emit(src.slice(i, e)); last = '/'; word = ''; i = e; continue;
    }
    code(c);
    i++;
  }
  newline();
  return out;
}

module.exports = { strip };
