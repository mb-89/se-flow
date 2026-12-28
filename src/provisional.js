// Provisional work (SPEC R5.y; the person, 22 Dec: "make decisions yourself and mark them as provisional. And then provisionals also end up
// for me to review. But you can continue to work"). A build that did not wait: its design has no yes of the person, or it stands on
// handed-in work that is not merged yet. It has the mark `provisional`, and with it nothing merges it and no rule accepts it. The bless of its
// output takes the design, the decisions and the result at once (src/acts.js), and takes the mark off. Its work joins the shared branch
// (src/node/shared.js). Shared: runs in node and in the browser.
//
//   off(card, setting)               why the setting builds nothing ahead for this card, or ''
//   onto(card, blockers, setting)    whether a build of the card may stand on its open blockers (cards)
//   gaps(body)                       the open points of the design that its worker left undecided
//   says(card, on, branch)           what the comment of the claim says, and what its worker reads first; on: the blockers it stands on
//   is(card)                         whether the output that waits, or has its yes, was handed in as provisional: its mark, or the words of the tool
//   unblessed(card, yes)             whether the newest yes to an output leaves its design out
//   message(card, body)              the message of its commit on the shared branch, with its decisions
//   read(message), chapter(body, r)  the same decisions from messages, and the body with the chapters that show them
//   pieces(commits)                  what stands on the shared branch, for the person to look through: one piece for each issue or ID, the newest first
//   mark(first), firstOf(comments)   the issues that must go into the base before this one, in the newest comment that says so
'use strict';
const answers = require('./answers.js');
const B = require('./body.js');
const checks = require('./template/checks.js');
const { narrowed, whereOf, groupOf } = require('./design-rule.js');
const { forHuman } = require('./card.js');

function off(card, setting) {
  // One place reads the grammar of both settings (src/design-rule.js).
  const why = narrowed(setting == null ? 'off' : setting, whereOf(card), groupOf(card), 'provisional');
  if (why) return why;
  if (forHuman(card.labels)) return 'the person looks at this design in a session';
  return card.marks.parked ? 'the person parked it' : '';
}

const HANDED_IN = ['wait-output', 'done'];
// A step of the process never does: nobody goes past a step that has no yes yet.
const onto = (card, blockers, setting) => !checks.isStep(card.body) && !narrowed(setting == null ? 'off' : setting, whereOf(card), groupOf(card), 'provisional')
  && blockers.every((b) => b && b.kind === 'card' && b.repo === card.repo && HANDED_IN.includes(b.state));

// ---------- the decisions ----------

const gaps = (body) => (checks.isWorkItem(body) ? checks.undecided(checks.workItem(body)) : [])
  .map((p) => `open point ${p.id} of the design ("${p.text}") waits for the person, and this build did not: decide it yourself, and they keep or change it; remedy: a row of ### Choices in the Implementation: | CH<n> | ${p.id}: <what you chose> | <the other option> | <why> |`);

function says(card, on, branch) {
  const design = card.state === 'input-blessed' ? '' : 'the person has not said yes to its design';
  return `Provisional: ${[design, on.length ? `it stands on ${on.join(', ')}, handed in and not merged yet` : ''].filter(Boolean).join(', and ') || 'it was built ahead before'}. Its branch starts from \`${branch}\`, which holds all provisional work. The person reviews design, decisions and result together; until then nothing of it goes further.`;
}
const TELL = 'This build is provisional. Leave the Design as it stands. Decide each of its open points yourself: a row of ### Choices in the Implementation, like "OP1: <what you chose>", with the other option and why. The person keeps or changes each row.';

const is = (card) => !!card.marks.provisional || answers.ahead(card.comments);
const unblessed = (card, yes) => is(card) && !(yes && yes.design);

const HEAD = 'Provisional decisions:';
const SEES = 'What the person sees:';
const stop = (x) => String(x || '').trim().replace(/[.;\s]+$/, '');
const choicesOf = (w, chapter) => ((w.chapters[chapter] || {}).points || []).filter((p) => p.shape === 'choices');

function message(card, id, body) {
  const w = checks.isWorkItem(body) ? checks.workItem(body) : { chapters: {} };
  // The result: the Implementation, or the one chapter of a step.
  const { name } = (w.template || checks.TEMPLATE).chapters.find((c) => c.review === 'implementation');
  const rows = choicesOf(w, name);
  const sees = stop((w.chapters[name] || {}).bottom);
  return [`Provisional ${id} #${card.number}`, sees && `${SEES} ${sees}.`,
    rows.length && [HEAD, ...rows.map((r) => `- ${stop(r.text)}; instead of ${stop(r.instead)}; why: ${stop(r.why)}`)].join('\n')].filter(Boolean).join('\n\n');
}

// What stands for a word that they left out.
const NOT_SAID = 'not said';
// The decisions as people and agents write them: "- A; instead of B; why: C; if no: D", with stops or semicolons between the parts.
function read(text) {
  const lines = String(text).split('\n');
  const at = lines.findIndex((l) => l.trim() === HEAD);
  const items = [];
  for (const l of at < 0 ? [] : lines.slice(at + 1)) {
    if (/^\s*[-*] /.test(l)) items.push(l.replace(/^\s*[-*] /, ''));
    else if (l.trim() && items.length && /^\s+/.test(l)) items[items.length - 1] += ` ${l.trim()}`;
    else if (l.trim() || items.length) break;
  }
  const sees = /^What the (?:person|owner) sees: ([\s\S]*?)(?=\n\s*\n|$(?![\s\S]))/m.exec(String(text));
  const cut = (s, re) => { const m = re.exec(s); return m ? [s.slice(0, m.index), s.slice(m.index + m[0].length)] : [s, '']; };
  return {
    sees: sees ? stop(sees[1].replace(/\s+/g, ' ')) : '',
    decisions: items.map((x) => {
      const [most, no] = cut(x, /[.;]\s*(?:if no|with a no)[:,]?\s*/i);
      const [choice, rest] = cut(most, /[.;,]?\s*\binstead of:?\s+/i);
      const [instead, why] = cut(rest, /(?:;|\.(?=\s+["`A-Z]))\s*(?:[Ww]hy:\s*)?/);
      return { choice: stop(choice), instead: stop(instead) || NOT_SAID, why: [stop(why), no && `If no: ${stop(no)}`].filter(Boolean).join('. ') || NOT_SAID };
    }),
  };
}

// The words of the commits on the shared branch (src/node/shared.js says what each one is).
const WORDS = { JOINED: /^Provisional (?:(\S+) )?#(\d+)/, OUT: /^Take out (?:\S+ )?#(\d+)/, IN: /^Take in (?:\S+ )?#(\d+)/, BASE: /^Take in [^\s#]+$/ };

// A piece of work that somebody merged by hand: its ID may stand without an issue, and what it is may follow in plain words.
const PIECE = /^Provisional (?=\S*\d)([\w.#-]+)(?: #(\d+))?(?:: (.+))?$/m;
// Pieces of one theme, by ID or issue: "Theme Safety: VC2.9, GUARD1, #12". It may stand in any commit of the line, and the newest word on a piece holds.
const THEME = /^Theme ([^:\n]+): (.+)$/gm;
// A piece that no issue is of goes out by its ID, for the list alone: the shared branch of the tool knows issues (src/node/shared.js).
const OUT_BY_ID = /^Take out (?=\S*[A-Za-z])(?=\S*\d)([\w.-]+?):(?: |$)/;
const START = /^Provisional list starts (?:here|after ([0-9a-f]{7,40}))\s*$/m;

// The first-parent line of the shared branch, the newest commit first: [{ sha, message }]. It ends where the newest line START says so, and with none at
// the first commit that is no word of this branch. A piece is of an issue, or of an ID alone (`number` 0). A decision that a later commit of it takes again stands once.
// `more`: what the commit says of it after the first paragraph, up to its decisions. A paragraph of trailers, themes or the start is none.
const NO_WORDS = /^(?:[A-Z][A-Za-z]*(?:-[A-Za-z]+)+: |Theme [^:\n]+: |Provisional list starts )/;
function moreOf(message) {
  const at = message.search(/^What the (?:person|owner) sees: /m);
  return at < 0 ? [] : message.slice(at).split(HEAD)[0].split(/\n\s*\n/).slice(1).map((p) => p.split('\n').filter((l) => !NO_WORDS.test(l)).join(' ').trim()).filter(Boolean);
}
// Whether the line goes on below `commits`: { more, pieces }.
function pieces(commits) {
  const mark = commits.findIndex((c) => START.test(c.message)), after = mark < 0 ? '' : START.exec(commits[mark].message)[1];
  const ours = (c) => [PIECE, WORDS.OUT, WORDS.IN, WORDS.BASE, WORDS.JOINED, OUT_BY_ID].some((re) => re.test(c.message.split('\n')[0])) || [...c.message.matchAll(THEME)].length > 0;
  // Commits without a word for it may stand on top of the pieces, as a page about them does.
  const first = commits.findIndex(ours);
  const end = mark < 0 ? (first < 0 ? -1 : commits.findIndex((c, i) => i > first && !ours(c))) : after ? commits.findIndex((c) => c.sha.startsWith(after)) : mark + 1;
  const all = new Map(), themes = new Map();
  for (const { sha, message } of commits.slice(0, end < 0 ? commits.length : end).reverse()) {
    for (const [, name, of] of message.matchAll(THEME)) for (const x of of.split(/[\s,]+/).filter(Boolean)) themes.set(x.replace(/\.$/, ''), name.trim());
    const head = message.split('\n')[0], out = WORDS.OUT.exec(head) || WORDS.IN.exec(head), m = PIECE.exec(head);
    if (out) all.delete(Number(out[1]));
    const gone = (OUT_BY_ID.exec(head) || [])[1];
    if (gone) for (const [k, p] of all) if (p.id === gone) all.delete(k);
    if (!m || out) continue;
    const alone = /^#(\d+)$/.exec(m[1]), number = Number(m[2] || (alone || [])[1] || 0), id = alone ? '' : m[1], key = number || id;
    const was = all.get(key) || { decisions: [] }, { sees, decisions } = read(message);
    all.delete(key);
    all.set(key, { number, id: id || was.id || '', sha, what: m[3] || was.what || '', sees: sees || was.sees || '', more: sees ? moreOf(message) : was.more || [], decisions: was.decisions.filter((d) => !decisions.some((x) => x.choice === d.choice)).concat(decisions) });
  }
  const theme = (p) => themes.get(p.id) || themes.get(`#${p.number}`) || '';
  // A line START may stand below a commit without a word, so without one there is always more to read.
  return { more: mark < 0 || end < 0, pieces: [...all.values()].reverse().map((p) => ({ ...p, theme: theme(p) })) };
}

// The body of an issue that was built outside this tool, with the chapters that its hand-in would have brought: what its commits say, and
// where they say nothing, just that. What stands there already stays: of a chapter that somebody wrote, only the decisions change. A newer
// one for the same open point takes the place of the older, and one that the person sent back (`refused`: their IDs) goes.
function chapter(body, { sees, decisions }, { commit, branch, refused = [] }) {
  const T = checks.TEMPLATE;
  const cell = (x) => String(x).replace(/\\?\|/g, '\\|');
  const table = (shape, rows) => [T.heads[shape], T.heads[shape].map(() => '---'), ...rows].map((r) => `| ${r.map(cell).join(' | ')} |`);
  const of = (name) => T.chapters.find((c) => c.name === name);
  const at = `\`${commit.slice(0, 7)}\` on \`${branch}\``;
  const w = checks.workItem(body);
  const old = choicesOf(w, 'Implementation').map((p) => p.cells);
  let last = Math.max(0, ...choicesOf(w, 'Design').map((p) => p.cells).concat(old).map(([id]) => Number(id.replace(/\D+/, '')) || 0));
  const point = (choice) => (/^(OP\d+)\b/.exec(choice) || [])[1];
  const rows = old.filter((c) => !refused.includes(c[0]));
  for (const d of decisions) {
    if (rows.some((c) => c[1] === d.choice)) continue;
    const row = [`CH${last += 1}`, d.choice, d.instead, d.why];
    const i = point(d.choice) ? rows.findIndex((c) => point(c[1]) === point(d.choice)) : -1;
    if (i < 0) rows.push(row); else rows[i] = row;
  }
  const choices = rows.length ? table('choices', rows) : [];
  const [met, missing] = T.partly;
  const made = {
    Implementation: [`The tool read this from ${at}.`, '', ...table('checklist', of('Implementation').questions.map((q) => [q.id, q.question, 'partly', '', `${met} the work is ${at}. ${missing} its commit names no run that shows it. ${T.in_way} it was built outside the flow.`])),
      '', ...(choices.length ? ['### Choices', '', ...choices, ''] : []), `Bottom line: ${sees || 'its commit does not say what the person sees'}.`],
    'Field report': [...table('field report', of('Field report').questions.map((q) => [q.id, q.question, '', 'Its commit does not say it.'])), '', 'Bottom line: none was written.'],
  };
  let out = B.lines(B.withoutFooter(body)).map((l) => l.text);
  const places = () => B.lines(out.join('\n'));
  // From the heading of a chapter or a list to the next one of its level.
  const part = (level, name, from = 0, to = Infinity) => {
    const all = places();
    const i = all.findIndex((l, k) => k >= from && k < to && l.level === level && B.same(l.name, name));
    if (i < 0) return null;
    const end = all.findIndex((l, k) => k > i && l.level && l.level <= level);
    return [i, end < 0 ? all.length : end];
  };
  const put = (from, to, text) => { out = [...out.slice(0, from), ...text, ...out.slice(to)]; };
  const blank = (name) => { const c = w.chapters[name]; return c && !c.points.length && !c.text.length && c.rows.every((r) => !r.evidence.trim()); };
  let after = part(2, 'Design') || [0, out.length];
  for (const name of ['Implementation', 'Field report']) {
    const there = part(2, name);
    if (!there || blank(name)) put(there ? there[0] : after[1], there ? there[1] : after[1], [...(there ? [] : ['']), `## ${name}`, '', ...made[name], '']);
    else if (name === 'Implementation' && choices.length) {
      const list = part(3, 'Choices', ...there);
      const all = places();
      const grid = list && all.findIndex((l, k) => k > list[0] && k < list[1] && l.row);
      if (list && grid >= 0) { let end = grid; while (end < list[1] && all[end].row) end += 1; put(grid, end, choices); }
      else {
        const sub = all.findIndex((l, k) => k > there[0] && k < there[1] && l.level === 3);
        const bottom = all.findIndex((l, k) => k > there[0] && k < there[1] && /^Bottom line:/.test(l.text));
        const to = sub >= 0 ? sub : bottom >= 0 ? bottom : there[1];
        put(list ? list[0] : to, list ? list[1] : to, ['### Choices', '', ...choices, '']);
      }
    }
    after = part(2, name);
  }
  return `${out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
}

// ---------- what goes first ----------

const MARK = 'flow:first';
const mark = (first) => `\n\n<!-- ${MARK} ${JSON.stringify(first)} --` + '>';
const FIRST = new RegExp(`<!-- ${MARK} (\\[[\\d,]*\\]) --` + '>');
const firstOf = (comments) => (comments || []).filter(answers.trusted).map((c) => FIRST.exec(c.body || '')).filter(Boolean).map((m) => JSON.parse(m[1])).pop() || [];

module.exports = { NOT_SAID, WORDS, pieces, off, onto, gaps, says, TELL, is, unblessed, message, read, chapter, mark, firstOf };
