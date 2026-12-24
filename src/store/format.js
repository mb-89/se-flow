// An issue as one text (SPEC R10.b): what a file of the folder holds, and what the memory of the browser keeps too, so no reader can
// tell the two apart. A person can read it, and may edit it. Shared: no node built-ins.
//
//   text(issue)   -> the text
//   parse(text)   -> the issue, without its version; a text that is no issue is refused
//
// The head has one line for each field. `%% text` begins the body, and `%% comment ...` each comment; a line of a body that begins
// with %% gets one % more. `%% end` ends the file, so a text that was cut off, or lost its last line, is seen. So each body comes back byte for byte:
// a yes holds its hash.
'use strict';

const ONE_LINE = /[\r\n]/;
const bad = (cause, remedy) => new Error(`${cause}; expected the text of an issue as the tool writes it; remedy: ${remedy || 'take back the last change of this file by hand'}`);
const line = (x, what) => { if (ONE_LINE.test(x)) throw new Error(`${what} has more than one line; expected one; remedy: write it in one line`); return x; };
const inside = (t) => t.split('\n').map((l) => (l.startsWith('%%') ? `%${l}` : l)).join('\n');
const outside = (ls) => ls.map((l) => (l.startsWith('%%%') ? l.slice(1) : l)).join('\n');

function text(i) {
  for (const l of i.labels) if (l.includes(',')) throw new Error(`the label "${l}" has a comma; expected none, for commas part the labels; remedy: take another name`);
  const head = [
    ['issue', i.number], ['title', i.title], ['state', i.state === 'closed' ? `closed (${i.reason || 'completed'})` : 'open'], ['labels', i.labels.join(', ')],
    ['blocked by', i.blockedBy.join(', ')], ['created', i.created], ['updated', i.updated], ...(i.closed ? [['closed', i.closed]] : []), ['last comment', i.last],
  ].map(([k, v]) => `${k}: ${line(String(v), k)}\n`).join('');
  const said = i.comments.map((c) => `%% comment ${c.id} | ${line(c.at, 'a time')} | by ${line(c.by, 'a name').replace(/\|/g, '/')} | from ${c.from}\n${inside(c.body)}\n`).join('');
  return `${head}%% text\n${inside(i.body)}\n${said}%% end\n`;
}

const COMMENT = /^%% comment (\d+) \| (\S+) \| by ([^]*) \| from (page|command|program)$/;
const NEEDS = ['issue', 'title', 'state', 'labels', 'blocked by', 'created', 'updated', 'last comment'];
const words = (v) => v.split(',').map((x) => x.trim()).filter(Boolean);

function parse(whole) {
  const lines = whole.replace(/^\uFEFF/, '').split('\n');
  const plain = (l) => l.replace(/\r$/, '');
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  if (!lines.length || plain(lines.pop()) !== '%% end') throw bad('the last line is not "%% end"', 'where nothing is cut off, write that line at the end');
  const f = {};
  let at = 0;
  for (; at < lines.length && !lines[at].startsWith('%%'); at += 1) {
    const l = plain(lines[at]);
    const m = /^([a-z ]+):(?: ([^]*))?$/.exec(l);
    if (!m && l.trim()) throw bad(`the line "${l.slice(0, 60)}" of the head is no field`);
    if (m) f[m[1]] = m[2] || '';
  }
  const lacks = NEEDS.filter((k) => f[k] === undefined);
  if (lacks.length) throw bad(`the head has no line "${lacks[0]}:"`);
  const state = /^(?:(open)|closed \((\w+)\))$/.exec(f.state.trim());
  if (!state) throw bad(`the state is "${f.state}"`, 'write open, closed (completed) or closed (not_planned)');
  for (const k of ['created', 'updated']) if (Number.isNaN(Date.parse(f[k]))) throw bad(`the time "${f[k]}" of ${k} is none`);
  const time = (t) => { if (Number.isNaN(Date.parse(t))) throw bad(`the time "${t}" of a comment is none`); return t; };
  const parts = [];
  for (; at < lines.length; at += 1) {
    if (!lines[at].startsWith('%%') || lines[at].startsWith('%%%')) { parts[parts.length - 1].lines.push(lines[at]); continue; }
    const m = COMMENT.exec(plain(lines[at]));
    if (parts.length ? !m : plain(lines[at]) !== '%% text') throw bad(`the line "${plain(lines[at]).slice(0, 60)}" begins neither the text nor a comment`, 'write %%% where a line of a text begins with %%');
    parts.push({ m, lines: [] });
  }
  if (!parts.length) throw bad('no line "%% text" begins the text');
  const [body, ...said] = parts;
  const number = Number(f.issue), blockedBy = words(f['blocked by']).map((x) => Number(x.replace(/^#/, '')));
  if (!Number.isInteger(number) || number < 1 || blockedBy.some((n) => !Number.isInteger(n) || n < 1)) throw bad('the number of the issue, or of one that it waits for, is none');
  return {
    number, title: f.title, state: state[1] || 'closed', reason: state[2] || null, labels: words(f.labels), blockedBy, created: f.created, updated: f.updated, closed: f.closed || null,
    last: Number(f['last comment']) || 0, body: outside(body.lines), comments: said.map(({ m, lines: ls }) => ({ id: Number(m[1]), at: time(m[2]), by: m[3], from: m[4], body: outside(ls) })),
  };
}

module.exports = { text, parse };
