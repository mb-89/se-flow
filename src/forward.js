// A fix that belongs to a later issue (SPEC R5.ad): the person writes "forward to #12: <fix>" at a bless, and the fix goes into
// the text of issue 12 as an open point that waits for an answer. Nothing else of the plan changes: no label, no link, no
// state. Shared: runs in node and in the browser.
//
//   split(text)                                -> { text, lines: [{ to, fix }] }: the lines out of the text of a bless
//   forward(request, card, lines, { write })   -> [{ to, fix, again }], or a refusal before anything is written. `to` is a
//                                                 ref (src/ref.js); again: the target held this fix already
'use strict';
const B = require('./body.js');
const R = require('./ref.js');
const answers = require('./answers.js');
const { fromIssue: cardOf } = require('./card.js');
const template = require('./template/index.js');
const trivial = require('./template/trivial.js');
const versions = require('./template/versions.js');
const { isStep } = require('./template/checks.js');

const FORM = 'forward to #<number>: <fix>';
const refuse = (cause, expected, remedy) => new Error(`${cause}; expected ${expected}; remedy: ${remedy}`);

// The fix as it may stand in a row, in a list of the front matter and in a comment that the tool writes.
const plain = (t) => t.replace(/"/g, "'").replace(/<!--/g, '<! --').replace(/-{2}>/g, '-- >').replace(/\s+/g, ' ').trim();

function split(text) {
  const rest = [], lines = [];
  for (const l of String(text || '').split(/\r?\n/)) {
    if (!/^\s*forward to\b/i.test(l)) { rest.push(l); continue; }
    const m = /^\s*forward to\s+((?:[\w.-]+\/[\w.-]+)?#\d+|\d+)\s*:\s*(\S.*)$/i.exec(l);
    if (!m) throw refuse(`"${l.trim()}" names no issue or no fix`, FORM, 'write the line in this form, or start it with other words');
    const line = { to: m[1], fix: plain(m[2]) };
    if (!lines.some((x) => x.to === line.to && x.fix === line.fix)) lines.push(line);
  }
  return { text: rest.join('\n').trim(), lines };
}

// The path of an issue: below the repository of the card, or whole for another repository.
const pathOf = (ref, home) => `${R.repoOf(ref) && R.repoOf(ref) !== home ? `/repos/${R.repoOf(ref)}/` : ''}issues/${R.numberOf(ref)}`;

async function pages(request, path) {
  const out = [];
  for (let page = 1; ; page++) {
    const batch = (await request('GET', `${path}?per_page=100&page=${page}`)) || [];
    out.push(...batch);
    if (batch.length < 100) return out;
  }
}

// Whether `ref` waits for `card`, directly or through other open issues, by the links that GitHub keeps.
async function waitsFor(request, ref, card, home) {
  const seen = new Set([ref]);
  for (let at = [ref]; at.length;) {
    const r = at.shift();
    for (const b of await pages(request, `${pathOf(r, home)}/dependencies/blocked_by`)) {
      if (b.state !== 'open') continue;
      const next = R.make(R.repoOfIssue(b) || R.repoOf(r), b.number);
      if (next === card) return true;
      if (!seen.has(next)) { seen.add(next); at.push(next); }
    }
  }
  return false;
}

// The states in which the person has blessed the design. A result that was sent back has a blessed design too.
const BLESSED = ['input-blessed', 'build', 'wait-output'];
async function blessed(request, target, path) {
  if (target.state !== 'sent-back') return BLESSED.includes(target.state);
  const answer = answers.newest(await pages(request, `${path}/comments`));
  return require('./engine.js').reworkPhase({ ...target, answer }) === 'build';
}

// ---------- the text of the target ----------

const pointHead = () => template.get('work-item').heads['open points'];

// The body with an open point at the end of the list of the chapter; its cells without the ID.
function withPoint(body, cells, chapter = 'Design') {
  const all = B.lines(body), lines = all.map((l) => l.text);
  const start = all.findIndex((l) => l.level === 2 && B.same(l.name, chapter));
  const after = (f, i, end) => { for (let k = i + 1; k < end; k++) if (f(all[k])) return k; return -1; };
  const next = after((l) => l.level === 2 || l.level === 1, start, all.length);
  const end = next < 0 ? all.length : next;
  const ids = all.filter((l) => l.row).map((l) => /^OP(\d+)$/.exec(B.cells(l.text)[0])).filter(Boolean).map((m) => Number(m[1]));
  const row = versions.lineOf([`OP${Math.max(0, ...ids) + 1}`, ...cells]);
  const [head, rule] = template.table(pointHead(), []);
  const list = after((l) => l.level === 3 && B.same(l.name, 'Open points'), start, end);
  if (list < 0) {
    // The chapter ends with its bottom line: the list stands before it.
    let at = end;
    for (let k = start + 1; k < end; k++) if (!all[k].inert && /^\s*Bottom line:/.test(lines[k])) at = k;
    lines.splice(at, 0, '### Open points', '', head, rule, row, '');
    return lines.join('\n');
  }
  let last = after((l) => l.row, list, end);
  const heading = after((l) => l.level > 0, list, end);
  if (last < 0 || (heading >= 0 && heading < last)) {
    const none = after((l) => /^[\s*_-]*none\b/i.test(l.text), list, heading < 0 ? end : heading);
    lines.splice(none < 0 ? list + 1 : none, none < 0 ? 0 : 1, ...(none < 0 ? [''] : []), head, rule, row);
    return lines.join('\n');
  }
  while (last + 1 < end && all[last + 1].row) last++;
  lines.splice(last + 1, 0, row);
  return lines.join('\n');
}

const inheritedOf = (body) => [].concat(B.front(body).fields.inherited || []).map(String).filter((x) => x.trim());

// The body with the entry at the end of `inherited` in its front matter.
function withInherited(body, entry) {
  const { raw } = B.front(body);
  const line = `inherited: [${[...inheritedOf(body), entry].map((x) => `"${x.replace(/"/g, "'")}"`).join(', ')}]`;
  const has = /^inherited:.*$/m.test(raw);
  const head = has ? raw.replace(/^inherited:.*$/m, () => line) : raw.replace(/\n---[ \t]*(\n|$)$/, (m) => `\n${line}${m}`);
  return head + String(body).replace(/\r\n/g, '\n').slice(raw.length);
}

// Whether the text holds the same fix from the same issue.
function holds(body, from, fix) {
  if (inheritedOf(body).includes(`${from}: ${fix}`)) return true;
  return B.lines(body).filter((l) => l.row).map((l) => B.cells(l.text)).some((c) => c[1] === fix && c[2] === `Found at the bless of ${from}.`);
}

// The text of the target with the fix in it, or the refusal of its own check. `now`: the issue as GitHub has it.
function written(target, from, fix, name) {
  const body = target.body;
  if (holds(body, from, fix)) return body;
  const put = B.chapter(body, 'Design') ? withPoint(body, [fix, `Found at the bless of ${from}.`, 'design', `${from} is done; the fix belongs to this design.`, 'Take the fix into this design.', '']) : withInherited(body, `${from}: ${fix}`);
  const checks = (b) => template.gaps(b, target.state).concat(trivial.gaps(b));
  const had = checks(body);
  const gaps = checks(put).filter((g) => !had.includes(g));
  if (gaps.length) throw refuse(`${name} cannot take the fix: ${gaps.join('; ')}`, 'a text that passes its own check with the new point', `send ${name} back with the fix as text`);
  return versions.stamp(body, put, { date: new Date().toISOString().slice(0, 10), event: 'Forward', by: 'person', what: `Fix from the bless of ${from}.` });
}

async function forward(request, card, lines, { write = true } = {}) {
  const home = card.repo || null, me = R.make(home, card.number);
  const out = [];
  const read = async (ref) => cardOf(await request('GET', pathOf(ref, home)));
  // Every line is judged before one is written.
  for (const { to, fix } of lines) {
    const ref = R.ref(to, home), path = pathOf(ref, home), name = R.short(ref, home);
    const target = await read(ref);
    const no = (cause, expected, remedy) => refuse(`${name} ${cause}`, expected, remedy || `name an issue that waits for ${R.short(me, home)}, or send this one back with the fix as text`);
    if (!target.open) throw no('is done', 'an open issue');
    if (template.kindOf(target.body) !== 'work-item') throw no('is no work item', 'an issue with a design');
    // The order of the process, and no link, says what comes after a step.
    if (ref === me || !(isStep(card.body) || await waitsFor(request, ref, me, home))) throw no(`does not come after ${R.short(me, home)}`, 'an issue that waits for it, directly or through others');
    if (await blessed(request, target, path)) throw no('has a design you blessed already', 'an issue whose design still waits for your bless', `send ${name} back with the fix as text, or name another issue`);
    // The issue that is blessed, as the target names it.
    const from = R.short(me, R.repoOf(ref));
    written(target, from, fix, name);
    out.push({ to: name, fix, again: holds(target.body, from, fix), ref, path, from });
  }
  // Others may write the target too: it is read again right before the write.
  if (write) {
    for (const x of out) {
      const now = await read(x.ref);
      const body = written(now, x.from, x.fix, x.to);
      if (body !== now.body) await request('PATCH', x.path, { body });
    }
  }
  return out.map(({ to, fix, again }) => ({ to, fix, again }));
}

// The entries of `inherited` that a design answers, by the issue they came from.
const sourceOf = (entry) => (/^((?:[\w.-]+\/[\w.-]+)?#\d+):\s/.exec(entry) || [])[1] || null;

module.exports = { split, forward, inheritedOf, sourceOf, pages, plain, withPoint, withInherited, FORM };
