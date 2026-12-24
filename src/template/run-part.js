// The part `### Run` of the Field report (SPEC R4.h): where the time of a build went, in shares of the run and never in minutes. The
// runner makes it from the stream of its agent, a session from its transcript (src/node/transcript.js). No file and no clock here.
//
//   measure(entries, { tokens })          { total, kinds, rows, tokens }, or null where nothing was measured
//   text(run, { most, isPath, minutes })  the part's lines: the split, then a row per step. minutes: with the minutes, for this machine alone
//   put(body, make)                       the body with the part before the Bottom line of its Field report, in the place of any other
//   timed(text)                           the measured time that the text names, or ''
//   timedRows(body)                       the rows of the Field report about the time that name one: [{ id, time }]
//   untimed(body)                         the body with "…" for each of these times: a run that is paid for goes back for no word
//
// entries: [{ at (ms), type, message }] in their order: `assistant` and `user` as Claude Code writes them, `start` for the start of the run.
// isPath(word): whether the word names a file or a folder of the project.
'use strict';
const B = require('../body.js');
const { chapters } = require('./work-item.js');
const { clean } = require('../private.js');

const REPORT = chapters.find((c) => c.generated);
const PART = REPORT.generated[0];
const MOST_ROWS = 100;
// GitHub takes no longer text of an issue.
const MOST_TEXT = 65536;

// The kinds of a second. A tool can shorten a wait; the work is the agent's own.
const KINDS = [
  { id: 'think', says: 'thinking and writing', work: true },
  { id: 'files', says: 'reading and editing', work: true },
  { id: 'tests', says: 'tests' }, { id: 'shell', says: 'shell' }, { id: 'agents', says: 'other agents' }, { id: 'tools', says: 'other tools' }, { id: 'message', says: 'messages' },
];
const SHELLS = ['Bash', 'PowerShell'];
const TOOLS = { files: ['Read', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Glob', 'Grep', 'LS'], agents: ['Agent', 'Task'] };
const TESTS = /(?:^|[\s;&|(])(?:se\s+test|go\s+test|pytest|(?:python3?\s+(?:-\S+\s+)*-m\s+)(?:pytest|unittest)|node\s+(?:-\S+\s+)*--test|npm\s+(?:run\s+)?test)(?![\w-])/;
function kindOf(name, input) {
  if (SHELLS.includes(name)) return TESTS.test(String(input.command || '')) ? 'tests' : 'shell';
  return Object.keys(TOOLS).find((k) => TOOLS[k].includes(name)) || 'tools';
}

const blocksOf = (m) => (m && Array.isArray(m.content) ? m.content : []);

// Each second counts once (the rule of SE's retro, se/internal/learn/retro/chat.go of mb-89/SE): it is the open call's that started first; with none
// open, it is a wait where a message comes next, else the agent's. A call with no result has no second.
function measure(entries, { tokens } = {}) {
  const rows = [], byId = new Map(), usage = new Map(), moments = [];
  let why = '';
  for (const e of entries) {
    if (!Number.isFinite(e.at)) continue;
    const blocks = blocksOf(e.message);
    const results = blocks.filter((b) => b.type === 'tool_result');
    if (e.type === 'assistant') {
      if (e.message.usage) usage.set(e.message.id || moments.length, e.message.usage);
      moments.push({ at: e.at });
      for (const b of blocks) {
        if (b.type === 'text' && b.text.trim()) why = b.text;
        if (b.type !== 'tool_use' || byId.has(b.id)) continue;
        const input = b.input || {};
        const row = { from: e.at, ms: 0, name: b.name, input, kind: kindOf(b.name, input), why: input.description || why };
        byId.set(b.id, row);
        rows.push(row);
        moments.push({ at: e.at, starts: row });
      }
    } else if (results.length) {
      why = '';
      for (const b of results) if (byId.has(b.tool_use_id)) { byId.get(b.tool_use_id).done = true; moments.push({ at: e.at, ends: byId.get(b.tool_use_id) }); }
    } else moments.push({ at: e.at, message: e.type === 'user' });
  }
  moments.sort((a, b) => a.at - b.at);
  const kinds = Object.fromEntries(KINDS.map((k) => [k.id, 0]));
  let open = [];
  moments.forEach((m, i) => {
    const ms = i ? m.at - moments[i - 1].at : 0;
    if (open.length) open[0].ms += ms;
    kinds[open.length ? open[0].kind : m.message ? 'message' : 'think'] += ms;
    if (m.starts && m.starts.done) open.push(m.starts);
    if (m.ends) open = open.filter((r) => r !== m.ends);
  });
  const total = moments.length ? moments[moments.length - 1].at - moments[0].at : 0;
  if (total <= 0) return null;
  for (const r of rows) r.from -= moments[0].at;
  return { total, kinds, rows, tokens: tokens || sum([...usage.values()]) };
}

// The tokens of a list of `usage` of the API: what the model read, from its cache too, and what it wrote.
function sum(usages) {
  const of = (...keys) => usages.reduce((s, u) => s + keys.reduce((n, k) => n + (Number(u[k]) || 0), 0), 0);
  return { read: of('input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens'), written: of('output_tokens') };
}

// Whole percents that add up to 100: the largest remainders get the missing points.
function percents(values, total) {
  const exact = values.map((v) => (100 * v) / total);
  const out = exact.map(Math.floor);
  const rest = exact.map((x, i) => [x - out[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 100 - out.reduce((a, b) => a + b, 0), i = 0; k > 0; k -= 1, i += 1) out[rest[i][1]] += 1;
  return out;
}

const count = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} million` : String(n >= 1000 ? Number(n.toPrecision(2)) : n).replace(/\B(?=(\d{3})+$)/g, ','));
const share = (ms, total) => { const p = (100 * ms) / total; return p < 1 ? '<1 %' : `${Math.round(p)} %`; };

function splitLine({ total, kinds, tokens }, say) {
  const p = percents(KINDS.map((k) => kinds[k.id]), total);
  const half = (work) => {
    const mine = KINDS.map((k, i) => ({ ...k, p: p[i] })).filter((k) => !!k.work === work && k.p > 0);
    const list = mine.map((k) => `${k.says} ${k.p} %${say(kinds[k.id])}`).join(', ');
    return `${work ? 'Work' : 'Waiting'} ${mine.reduce((s, k) => s + k.p, 0)} %${list ? `: ${list}` : ''}.`;
  };
  return `${half(true)} ${half(false)}${tokens.read + tokens.written ? ` Tokens: ${count(tokens.read)} read, ${count(tokens.written)} written.` : ''}`;
}

// ---------- the cells ----------

// A measured time, a time of day or a date: no issue holds one of a run (F57.h of mb-89/SE).
const TIME = /\b\d{4}-\d\d-\d\d(?:T[\d:.]+Z?)?\b|\b\d{1,2}:\d\d(?::\d\d)?\b|(?<![\w.-])\d[\d.,]*\s*(?:ms|s|secs?|seconds?|mins?|minutes?|h|hrs?|hours?)\b/i;
const timed = (text) => (TIME.exec(String(text || '')) || [''])[0];

// The rows of the Field report that say where the time went.
const ABOUT_TIME = ['F1', 'F5'];
const isTimed = (l) => l.row && !l.inert && ABOUT_TIME.includes(B.cells(l.text)[0]) && !!timed(l.text);
const timedRows = (body) => B.lines((B.chapter(body, REPORT.name) || {}).inner).filter(isTimed).map((l) => ({ id: B.cells(l.text)[0], time: timed(l.text), text: l.text }));
const untimed = (body) => (timedRows(body).length ? B.lines(body).map((l) => (isTimed(l) ? l.text.replace(new RegExp(TIME, 'gi'), '…') : l.text)).join('\n') : body);

const cut = (s, most) => ([...s].length > most ? `${[...s].slice(0, most - 1).join('').trimEnd()}…` : s);
// A text of the agent in a cell: it holds no private data and no time, it notifies nobody, and it links no issue and no page.
const words = (s) => clean(String(s)).replace(/\s+/g, ' ').replace(/\b[a-z]+:\/\/\S+/gi, '…').replace(new RegExp(TIME, 'gi'), '…')
  .replace(/@(?=\w)/g, '').replace(/#(?=\d)/g, '').replace(/</g, '‹').replace(/`/g, '\'').replace(/\|/g, '\\|').trim();
const firstSentence = (s) => (/^[\s\S]*?[.!?:](?=\s|$)/.exec(String(s).trim()) || [String(s)])[0];

// What stays of a command: the programs and the sub-commands of this list, flags with no value, and paths of the project. Everything else becomes
// "…": a list of secrets misses the one that it does not know.
const PROGRAMS = {
  git: 'add branch checkout cherry-pick clone commit config diff fetch grep init log ls-files merge merge-base pull push rebase reset restore rev-parse show stash status switch tag worktree',
  go: 'build env fmt generate get install list mod run test tool tidy version vet', npm: 'ci install run test build', npx: '', node: 'check push pull claim how template build new', se: 'check findings help next note push scripts state status step test trace',
  gh: 'api auth issue pr repo run workflow', cargo: 'build check clippy fmt run test', pip: 'install', uv: 'add pip run sync', docker: 'build compose ps run', make: 'build check test',
  ...Object.fromEntries('awk bash cat cd chmod cp curl cut date diff du echo env find gofmt grep head jq kill ls mkdir mv perl pgrep printf ps pwd pytest python python3 rg rm ruby sed sh sleep sort tail tar tee test touch tr uniq unzip wait wc wget which xargs yq'.split(' ').map((p) => [p, ''])),
};
// They stand before a program.
const BEFORE = ['do', 'then', 'else', 'if', 'while', 'until', 'time', 'sudo', 'exec', 'nohup', '!', '{', '('];

// The words of a command, and the operators between its parts; quotes and $(...) hold together. A here-document ends the reading: what follows is a text.
function wordsOf(command) {
  const out = [];
  let w = null, quote = '', depth = 0;
  const end = () => { if (w !== null) out.push({ word: w }); w = null; };
  const s = String(command);
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (quote) { if (c === quote) quote = ''; else if (c === '\\' && quote === '"') { i += 1; w += s[i] || ''; } else w += c; continue; }
    if (c === '\'' || c === '"') { quote = c; w = w || ''; continue; }
    if (c === '\\') { i += 1; if (s[i] !== '\n') w = (w || '') + (s[i] || ''); continue; }
    if (c === '$' && s[i + 1] === '(') { depth += 1; w = `${w || ''}$(`; i += 1; continue; }
    if (depth) { if (c === '(') depth += 1; if (c === ')') depth -= 1; w += c; continue; }
    if (c === '<' && s[i + 1] === '<') { end(); out.push({ word: '$' }); return out; }
    if (c === '#' && w === null) { while (i < s.length && s[i] !== '\n') i += 1; i -= 1; continue; }
    if (/[<>]/.test(c)) { if (/^\d$/.test(w || '')) w = null; end(); if (/[>&]/.test(s[i + 1] || '')) i += 1; out.push({ to: true }); continue; }
    if (/[;&|\n]/.test(c)) { end(); const two = /[&|]/.test(c) && s[i + 1] === c; if (two) i += 1; out.push({ op: c === '\n' ? ';' : two ? c + c : c }); continue; }
    if (/[\s()]/.test(c)) { end(); continue; }
    w = (w || '') + c;
  }
  end();
  return out;
}

function commandOf(command, inProject) {
  const out = [];
  // A cd is no step of its own; the paths after it start there.
  let dir = '';
  const isPath = (w) => inProject(w) || (!!dir && inProject(`${dir}/${w}`));
  const add = (x) => { if (!(x === '…' && out[out.length - 1] === '…')) out.push(x); };
  let program = null, first = false, to = false;
  for (const { word, op, to: into } of wordsOf(command)) {
    if (into) { to = true; continue; }
    if (op) { if (out.length && !/^[;&|]+$/.test(out[out.length - 1])) out.push(op); program = null; to = false; continue; }
    const flag = /^(--?[A-Za-z][A-Za-z-]{0,24})(=)?/.exec(word);
    if (to) { to = false; add(word !== '' && isPath(word) ? word : '…'); }
    else if (program === null && BEFORE.includes(word)) continue;
    else if (program === null) {
      const name = word.split('/').pop();
      if (name === 'cd') { program = 'cd'; continue; }
      program = Object.prototype.hasOwnProperty.call(PROGRAMS, name) ? name : '';
      first = true;
      add(program || (isPath(word) ? word : '…'));
    } else if (program === 'cd') dir = isPath(word) ? word : dir;
    else if (flag && (flag[2] || flag[0] === word) && (/^--/.test(word) || /^-[A-Za-z]{1,3}$/.test(word))) add(flag[2] ? `${flag[1]}=…` : word);
    else if (first && program && PROGRAMS[program].split(' ').includes(word)) { first = false; add(word); }
    else if (word !== '' && isPath(word)) add(word);
    else add('…');
  }
  while (out.length && /^[;&|]+$/.test(out[out.length - 1])) out.pop();
  // The same part again and again says nothing more.
  return out.join(' ').split(' ; ').filter((p, i, all) => p !== all[i - 1]).join(' ; ');
}

// The tool of a step and what it worked on. A tool of a server goes without the name of the server.
function stepOf(r, isPath) {
  if (SHELLS.includes(r.name)) return `${r.name}: ${commandOf(r.input.command || '', isPath) || '…'}`;
  const own = /^mcp__.*__(\w+)$/.exec(r.name);
  const file = r.input.file_path || r.input.notebook_path || r.input.path;
  return (own ? own[1] : r.name) + (typeof file === 'string' && TOOLS.files.includes(r.name) ? `: ${isPath(file) ? file : '…'}` : '');
}

// ---------- the text ----------

function rowsOf(run, most, isPath) {
  let rows = run.rows.map((r) => ({ from: r.from, ms: r.ms, step: cut(words(stepOf(r, isPath)), 100), tool: words(stepOf({ ...r, input: {} }, isPath)).replace(/:.*/, ''), why: cut(words(firstSentence(r.why)), 80), n: 1 }));
  if (rows.length <= most) return rows;
  // Calls in a row with one tool and one purpose become one row; then the middle goes.
  rows = rows.reduce((out, r) => {
    const last = out[out.length - 1];
    if (last && last.tool === r.tool && last.why === r.why) Object.assign(last, { n: last.n + 1, ms: last.ms + r.ms, step: `${r.tool} ×${last.n + 1}` });
    else out.push(r);
    return out;
  }, []);
  if (rows.length <= most) return rows;
  const head = Math.floor(most / 2);
  const gone = rows.slice(head, rows.length - (most - head - 1));
  return [...rows.slice(0, head), { from: gone[0].from, ms: gone.reduce((s, r) => s + r.ms, 0), step: '…', why: `${gone.reduce((s, r) => s + r.n, 0)} steps are left out` }, ...rows.slice(rows.length - (most - head - 1))];
}

function text(run, { most = MOST_ROWS, isPath = () => false, minutes = false } = {}) {
  const say = (ms) => (minutes ? ` (${(ms / 60000).toFixed(1)} min)` : '');
  const table = rowsOf(run, minutes ? Infinity : most, isPath).map((r, i) => `| ${i + 1} | ${Math.floor((100 * r.from) / run.total)} %${say(r.from)} | ${share(r.ms, run.total)}${say(r.ms)} | ${r.step === '…' ? r.step : `\`${r.step}\``} | ${r.why} |`);
  return [splitLine(run, say), ...(table.length ? ['', `| ${PART.head.join(' | ')} |`, `|${PART.head.map(() => '---|').join('')}`, ...table] : [])].join('\n');
}

// Where the part goes: before the Bottom line of the chapter. A part that stands there already goes, whoever wrote it.
function put(body, make) {
  const all = B.lines(body);
  const at = all.findIndex((l) => l.level === 2 && B.same(l.name, REPORT.name));
  if (at < 0) return body;
  const next = all.findIndex((l, i) => i > at && l.level && l.level < 3);
  const chapter = [];
  let gone = false;
  for (const l of all.slice(at, next < 0 ? undefined : next)) {
    if (l.level) gone = l.level === 3 && B.same(l.name, PART.name);
    if (!l.inert && /^Bottom line:/.test(l.text.trim())) gone = false;
    if (!gone) chapter.push(l);
  }
  const line = chapter.findLastIndex((l) => !l.inert && /^Bottom line:/.test(l.text.trim()));
  const here = line < 0 ? chapter.length : line;
  const say = (ls) => ls.map((l) => l.text).join('\n');
  const with_ = (part) => [say(all.slice(0, at)), say(chapter.slice(0, here)).trimEnd(), '', `### ${PART.name}`, '', part, '', say(chapter.slice(here)), ...(next < 0 ? [] : [say(all.slice(next))])].join('\n');
  for (let most = MOST_ROWS; ; most -= 10) {
    const out = with_(make(most));
    if (out.length <= MOST_TEXT || most <= 10) return out;
  }
}

module.exports = { measure, sum, text, put, timed, timedRows, untimed, PART };
