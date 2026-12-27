// How a change travels to the open issues (SPEC R5.ae, SE's F57.i): somebody changed a requirement, a decision or a test, and
// each open issue that rests on it says so. Shared: no node built-ins.
//
//   uses(card, ids)               those of the ids that the issue rests on: its front matter names them, or its Overview or Design
//   waiting(request, card)        the open issues that wait for this one, by the links of GitHub, as text
//   travel(request, card, change) -> what was done, as text. change: { ids, what | wording, by, dry? }
//     wording: only the words changed: one row in Versions, and a bless stands
//     what:    a new meaning: a point in the issue, where its next reader finds it
'use strict';
const B = require('./body.js');
const R = require('./ref.js');
const acts = require('./acts.js');
const answers = require('./answers.js');
const kept = require('./template/kept.js');
const template = require('./template/index.js');
const versions = require('./template/versions.js');
const { pages, plain, withPoint, withInherited, inheritedOf } = require('./forward.js');

// A name of the ID, or of a part of it: F37 finds F37.b. F37.b finds F37 too, for the whole holds the part, and not F37.a.
function finder(id) {
  const esc = (t) => t.replace(/[^\w]/g, '\\$&');
  const whole = (/^(.*\d)\.[a-z]\w*$/.exec(id) || [])[1];
  const name = whole ? `(?:${esc(id)}|${esc(whole)}(?!\\.[a-z]))` : `${esc(id)}(?:\\.[a-z]\\w*)?`;
  return new RegExp(`(?<![\\w.-])${name}(?![\\w-]|\\.\\w)`);
}

// What the issue says it rests on. The first cell of a row is the row's own ID (D4, O1), and Versions is no word of now.
function said(body) {
  const f = B.front(body).fields;
  const front = ['serves', 'in', 'refs'].flatMap((k) => [].concat(f[k] || [])).join('\n');
  const text = B.chapters(body).filter((c) => B.same(c.name, 'Overview') || B.same(c.name, 'Design'))
    .flatMap((c) => B.lines(c.text)).map((l) => (l.row ? B.cells(l.text).slice(1).join(' | ') : l.text));
  return [front, ...text].join('\n');
}
function uses(card, ids) {
  const text = said(card.body);
  return ids.filter((id) => finder(id).test(text));
}

// A list that GitHub does not give holds up no answer of the person: the comment then names none.
async function waiting(request, card) {
  const list = await pages(request, `issues/${card.number}/dependencies/blocking`).catch(() => []);
  return list.filter((i) => i.state === 'open').map((i) => R.short(R.make(R.repoOfIssue(i) || card.repo, i.number), card.repo));
}

const today = () => new Date().toISOString().slice(0, 10);

// The cells of the point after its ID. Where a worker reads it next (`own`), they decide; else it asks the person.
const cellsOf = (names, what, own) => [`Align with ${names}: ${what}`, `${names} changed after this text was written.`, ...(own
  ? ['design', `It is yours: the rows from D1 on were written before ${names} changed`, `Check the text against ${names}, decide, and write what you did as a row of Choices. Only where the change takes away something that the person said yes to, ask them: Needs \`decision\`, with the options.`]
  : ['decision', '`it still holds` or `send it back`: only you can say whether your yes stands', `Check it against ${names}, and change what does not fit.`]), ''];
// The states whose next reader is a worker. An issue that is done has its yes to the result.
const OWN = ['design', 'input-blessed', 'build', 'sent-back'];

// The first ID of an open point after all that the texts name.
function unnamed(texts) {
  const all = texts.join('\n').match(/\bOP\d{1,6}\b/g) || [];
  return `OP${Math.max(0, ...all.map((x) => Number(x.slice(2)))) + 1}`;
}

async function travel(request, card, { ids, what, wording, by, dry = false }) {
  const clean = (t) => t.replace(/\|/g, '/');
  const n = card.number, names = ids.join(', '), text = plain(what || wording);
  // A row of Versions is a label of a few words (src/template/versions.js); the point holds the whole text.
  const label = versions.firstWords(clean(wording ? `${names}: ${text}` : `Align with ${names}`));
  const row = (before, after) => versions.stamp(before, after, { date: today(), event: 'Align', by, what: label });
  const write = async (steps) => { if (!dry) await acts.perform(steps, request); };
  const patch = (body) => write([{ method: 'PATCH', path: `issues/${n}`, body: { body } }]);
  // The same change said once more adds nothing.
  const told = (versions.parse(card.body) || { rows: [] }).rows.some((r) => r.cells.includes('Align') && r.cells[r.cells.length - 1] === label);
  const held = B.lines(card.body).some((l) => l.row && B.cells(l.text)[1] === `Align with ${names}: ${text}`) || inheritedOf(card.body).includes(`${names}: ${text}`);
  if (wording ? told : held) return 'says it already';
  if (wording) { await patch(row(card.body, card.body)); return 'a row in its Versions'; }

  const cells = cellsOf(names, text, OWN.includes(card.state));
  const has = (chapter) => !!B.chapter(card.body, chapter);
  const head = `${names} changed: ${text}. The point below came from that.`;
  // Only what the next worker reads counts. A hand-in after such a note has its answer.
  const said = (await pages(request, `issues/${n}/comments`)).filter(answers.trusted).map((c) => String(c.body || ''));
  if (said.some((t) => t.startsWith(head))) return 'says it already';
  // A row that names an older point of the same ID would count as the answer to this one (R4.d).
  const comment = (chapter) => write([{ method: 'POST', path: `issues/${n}/comments`, body: { body: answers.marked(kept.note(head, chapter, [unnamed([card.body, ...said]), ...cells])) } }]);
  // Somebody works on it, or will read its comments first: its text is not ours to change now. A blessed design stays blessed: the one
  // who builds it decides, and their choice stands in the result.
  if ([...OWN, 'done'].includes(card.state)) {
    await comment(['input-blessed', 'build', 'done'].includes(card.state) ? 'Implementation' : 'Design');
    return card.state === 'done' ? 'a comment; its result has its yes already, so look at it' : 'a comment, which the next hand-in keeps or answers';
  }
  const chapter = card.state === 'wait-output' ? 'Implementation' : 'Design';
  if (!has(chapter)) { await patch(row(card.body, withInherited(card.body, `${names}: ${text}`))); return 'an entry of its inherited points'; }
  const body = row(card.body, withPoint(card.body, cells, chapter));
  // The point can make the text untrue, such as one that says its build is trivial: then its worker takes it.
  const had = template.gaps(card.body, card.state), gaps = template.gaps(body, card.state).filter((g) => !had.includes(g));
  if (gaps.length) {
    await comment(chapter);
    await write(acts.steps(card, 'checks fail', { problems: gaps }).steps);
    return 'back to its worker, with a comment';
  }
  await patch(body);
  return `an open point of its ${chapter}`;
}

module.exports = { uses, waiting, travel };
