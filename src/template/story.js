// The story of an issue (SPEC R4.j, R5.ah): what the person reads before they bless. The section `## Story` of the text holds
// what the agent writes: the effect as a headline, Today, After, and what became of each remark of the person's last answer. The
// tool says the rest: what the yes does, from the state, and what they decide, from the open points. So nothing stands there twice.
// Shared: runs in node and in the browser.
//
//   of(body)                    { effect, today, after, since: [{ quote, text }], loose } of the section, or null where a text has none:
//                               an issue from before shows as it did
//   YES                         what the yes does, by the review
//   askedIn(point)              { advice, yes, no } of the Proposal of a question, or null where it does not say all three
//   textOf(line)                what a line that Bless waits for says on the first screen
//   remarks(comments)           what the person wrote with their last answer: each line of its text, and each note on a line
//   firstScreen(body, tab)      the same as plain text, for the agent that tells it again (src/commands/look.js)
//   gaps(body, to, comments)    what a hand-in is refused for
'use strict';
const B = require('../body.js');
const C = require('./checks.js');
const answers = require('../answers.js');
const { TEMPLATE } = C;

const S = TEMPLATE.story;
const YES = {
  design: 'An agent builds it. The result comes to you once more. Only where nothing that you see has changed does it go in by itself.',
  implementation: 'It is built. It goes into the project as soon as its tests pass.',
  both: 'It is built, before you said yes to its plan. The plan and the result go into the project together, as soon as its tests pass.',
};
const REVIEW = { 'wait-input': 'design', 'wait-output': 'implementation' };

const has = (body) => !!B.chapter(body, S.name);
const LABEL = new RegExp(`^\\s*[-*]\\s+\\**(${S.lines.map((l) => l.label).concat(S.since).join('|')}):?\\**:?\\s*(.*)$`, 'i');
const ITEM = /^\s*[-*]\s+["“](.+?)["”]\s*:\s*(.*)$/;
function of(body) {
  const ch = B.chapter(B.withoutFooter(body), S.name);
  if (!ch) return null;
  const out = { since: [], loose: [] };
  for (const l of S.lines) out[l.key] = '';
  let add = null;
  for (const line of ch.inner.replace(/<!--[^]*?-{2}>/g, '').split('\n')) {
    if (!line.trim()) { add = null; continue; }
    const m = LABEL.exec(line), item = ITEM.exec(line);
    if (m) {
      const l = S.lines.find((x) => B.same(x.label, m[1]));
      if (l) { out[l.key] = m[2].trim(); add = (t) => { out[l.key] += ' ' + t; }; } else { add = null; if (m[2].trim()) out.loose.push(m[2].trim()); }
    } else if (item) {
      const x = { quote: item[1].trim(), text: item[2].trim() };
      out.since.push(x);
      add = (t) => { x.text += ' ' + t; };
    } else if (add && !/^\s*[-*]\s/.test(line)) add(line.trim());
    else out.loose.push(line.trim());
  }
  return out;
}

// The Proposal of a question: the advice, then what follows from each answer.
function askedIn(point) {
  const m = new RegExp(`^([^]*?\\S)\\s*\\b${S.yes}\\s*([^]*?\\S)\\s*\\b${S.no}\\s*([^]*\\S)\\s*$`).exec(String(point.proposal || ''));
  return m && { advice: m[1], yes: m[2], no: m[3] };
}

// ---------- the refusals ----------

// Whether `quote` stands in `remark`: three words of it in their order, or all of a shorter one.
const words = (t) => String(t).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
const takes = (quote, remark) => { const [q, r] = [words(quote), words(remark)]; return q.length >= Math.min(3, r.length) && ` ${r.join(' ')} `.includes(` ${q.join(' ')} `); };

function remarks(comments) {
  const last = answers.records(comments).filter((r) => !r.bad && !r.integrator && r.by !== 'tool').pop();
  if (!last) return [];
  const all = String(last.text || '').split('\n').concat(Object.values(last.notes || {}).flatMap((n) => String(n).split('\n')));
  // A fix that they forwarded belongs to the other issue, and a line that the tool wrote for them asks for nothing.
  return [...new Set(all.map((l) => l.replace(/^\s*(?:[-*>]\s+)?/, '').trim()))].filter((l) => words(l).length && !/^forward(?:ed)? to /i.test(l) && !/^Built on it, and waiting: /.test(l));
}

// What a person cannot read: a file, a code name, a test, the ID of a row. What they type is in backticks and has a space or begins
// with "/", like `se push` or `/se:status`: it may stand there.
const FILE = /(?:[\w.-]+\/)+[\w.-]*\.\w+\b|\b[\w-]+\.(?:c?js|mjs|ts|go|py|md|json|ya?ml|html|css|sh|toml|cue|txt|ps1|cmd)\b|(?:[\w.-]+\/)+(?=[\s,;)]|$)/;
const NAME = /\b[a-z]+[a-z0-9]*[A-Z]\w*\b|\b\w+_\w+\b|\b\w+\(\)|\b[a-z][\w-]*(?:\.[a-z][\w-]+)+\b/;
const ROW = new RegExp(`\\b(?:${[...new Set(TEMPLATE.chapters.flatMap((c) => [...c.questions.map((q) => q.id), ...(c.points || []).map((p) => `${p.prefix}\\d+`)]))].join('|')})\\b`);
function codeIn(text) {
  // An issue has its name and number, like PG2.1 (#2558), and an address is one that they can open.
  const t = String(text).replace(/`([^`]*)`/g, (all, x) => (/^\/|\S\s+\S/.test(x) ? ' ' : ` ${x} `)).replace(/https?:\/\/\S+|\b[\w.-]+\/[\w.-]+#\d+|\be\.g\.|\bi\.e\./g, ' ');
  const path = (String(text).match(/`[^`\s/][^`\s]*\/[^`\s]*`/) || [])[0];
  const own = ['iPhone', 'iPad', 'iOS', 'macOS'];
  const [file, name, row] = [FILE, NAME, ROW].map((re) => (t.match(new RegExp(re.source, 'g')) || []).find((x) => !own.includes(x)));
  const at = path && !path.includes('#') ? path.replace(/`/g, '') : file;
  return [at && `the file "${at}"`, name && name !== at && `the code name "${name}"`, row && `the ID "${row}" of a row`].filter(Boolean).join(' and ');
}
const long = (text) => String(text).split(/(?<=[.!?])\s+(?=\S)/).map((s) => s.trim()).filter((s) => s.split(/\s+/).length > S.words);
// Each sentence is short, and says it in words of the person.
function plain(what, text) {
  const code = codeIn(text);
  return long(text).map((s) => `${what} has a sentence of ${s.split(/\s+/).length} words: "${s.slice(0, 80)}…"; expected at most ${S.words}; remedy: make two of it`)
    .concat(code ? [`${what} holds ${code}; expected words that the person uses; remedy: say what it does for them, and put a command that they type in backticks`] : []);
}

function gaps(body, to, comments) {
  if (!REVIEW[to] || !C.isWorkItem(body) || C.isStep(body)) return [];
  const s = of(body), form = `write \`## ${S.name}\` before the Overview, with ${S.lines.map((l) => `"- **${l.label}:** <${l.says}>"`).join(', ')}`;
  if (!s) return [`the section "## ${S.name}" is missing: it is what the person reads before they bless; remedy: ${form}`];
  const out = [];
  for (const l of S.lines) {
    if (!s[l.key] || /^<.*>$/.test(s[l.key])) out.push(`the ${S.name} has no line "${l.label}"; expected ${l.says}; remedy: ${form}`);
    else out.push(...plain(`the line "${l.label}" of the ${S.name}`, s[l.key]));
  }
  for (const x of s.loose) out.push(`the ${S.name} holds "${x.slice(0, 80)}", which is none of its lines; remedy: put it into one of ${S.lines.map((l) => l.label).join(', ')}, or into its chapter`);
  for (const x of s.since) out.push(...plain(`what the ${S.name} says of "${x.quote}"`, x.text), ...(x.text ? [] : [`the ${S.name} does not say what became of "${x.quote}"`]));
  for (const r of remarks(comments)) {
    if (!s.since.some((x) => takes(x.quote, r))) out.push(`the person wrote "${r.slice(0, 200)}" with their last answer, and the ${S.name} does not take it up; remedy: under "- **${S.since}:**" write "  - "<three words or more of theirs>": <what became of it>"`);
  }
  const w = C.workItem(body);
  // What Bless waits for stands on the first screen: a question with its answers, and any other open point with what it says.
  for (const p of w.template.chapters.filter((c) => c.review === REVIEW[to] && w.chapters[c.name]).flatMap((c) => w.chapters[c.name].points).filter((x) => x.shape === 'open points' && C.colourOf(x) === 'r')) {
    if (!C.isQuestion(p)) { out.push(...plain(`the open point ${p.id}`, p.text)); continue; }
    const a = askedIn(p);
    if (!a) out.push(`the question ${p.id} ("${p.text}") does not say your advice, and what follows from yes and from no; expected in Proposal: "<your advice>. ${S.yes} <what happens then>. ${S.no} <what happens then>."`);
    out.push(...[p.text, ...(a ? Object.values(a) : [])].flatMap((t) => plain(`the question ${p.id}`, t)));
  }
  return [...new Set(out)];
}

// ---------- the first screen ----------

// What a line that Bless waits for says there: a point its own text; a row what is in the way, for its question is the template's.
const textOf = (l) => (l.kind === 'point' ? l.text : C.inWay(l.evidence) || l.evidence || l.question);
// What the person decides, in a word: the points stand below it.
function decides(lines) {
  const n = lines.filter((l) => l.colour === 'r').length, own = lines.filter((l) => l.shape === 'choices').length;
  // A check that is met in part asks for no answer, and they know of it before they bless.
  const part = lines.filter((l) => l.kind === 'question' && !l.fact && l.colour === 'y').length;
  return { asks: n, says: `${n ? `${n} point${n > 1 ? 's' : ''}, below. Bless waits for ${n > 1 ? 'them' : 'it'}.` : 'Nothing more.'}${own ? ` The agent decided ${own} detail${own > 1 ? 's' : ''}.` : ''}${part ? ` ${part} check${part > 1 ? 's are' : ' is'} met only in part: open the checks below.` : ''}` };
}
function firstScreen(body, review) {
  const s = of(body);
  if (!s) return '';
  const { lines } = C.bottomLine(C.workItem(body), review);
  return [s.effect, `Today: ${s.today}`, `After: ${s.after}`, `Your yes: ${YES[review]}`, `You decide: ${decides(lines).says}`,
    ...lines.filter((l) => l.colour === 'r').map((l) => { const a = askedIn(l); return `- ${textOf(l)}${a ? ` My advice: ${a.advice} Yes: ${a.yes} No: ${a.no}` : l.proposal ? ` ${l.proposal}` : ''}`; }),
    ...(s.since.length ? [`${S.since}:`, ...s.since.map((x) => `- "${x.quote}": ${x.text}`)] : [])].join('\n');
}

module.exports = { YES, has, of, askedIn, textOf, remarks, gaps, decides, firstScreen };
