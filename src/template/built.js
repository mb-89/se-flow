// What a build may change (SPEC R4.f): the files its card names in `where`, the tests of its Design as they were blessed, and of the
// contracts what D2 names. The one way around each is a row under ### Deviations that names the file in backticks and says why.
// Shared: no node built-ins.
//
//   placeOf(text, repo)  one entry of `where` as { repo, path }: its own repository, or the one of the card
//   placesOf(card)     every entry of the card's `where`
//   ownPlaces(card)    the paths of them in the card's own repository
//   outside(card, files, moved)  the changed files that `where` does not name
//   problemsOf(card, body, { files, seen, moved, texts, contracts, red })  every problem of a build at once. card: the card as it was blessed; body: the
//                      text handed in; files: the changed files as GitHub compares them; seen: the files outside `where` that the person saw with their yes; texts: { path: { before, after } } of the tests of
//                      the Design and of the contracts that changed, null where there is no such file; red: the rows of the red run
//                      (src/node/red.js), null where they are missing, undefined where no run belongs to it
//   neverRed(design, body, red)  the part of it that the red run says
//   changesOf(files)   the list of changes: a line per file, by path
//   withChanges(body, files)  the body with that list as the first part of its Implementation, in place of an older one
'use strict';
const B = require('../body.js');
const checks = require('./checks.js');
const T = require('./tests.js');

// GitHub names at most so many files of a comparison.
const MOST = 300;
const TOO_MANY = `more than ${MOST} files`;

// An entry may begin with its repository and end with a note: `owner/name: src/x.js (new)`. That note says that the build makes the file (`made`).
function placeOf(text, home) {
  const [, repo, path, note] = /^(?:([\w.-]+\/[\w.-]+):\s+)?(.*?)(?:\s+\(([^()]*)\))?$/.exec(String(text).trim());
  return { repo: repo ? repo.toLowerCase() : home, path: path.replace(/^\.\//, ''), ...(/^new(?=$|[,:;])/i.test(note || '') ? { made: true } : {}) };
}
const placesOf = (card) => checks.listOf(B.front(card.body).fields.where || []).map((x) => placeOf(x, card.repo)).filter((p) => p.path);

const rowsOf = (body) => Object.values(checks.workItem(body).chapters).flatMap((c) => c.points).filter((p) => p.shape === 'deviations').map((p) => p.cells.slice(1).join(' '));
const freeBy = (rows) => (file) => rows.some((r) => r.includes(`\`${file}\``));
const row = (what, does) => `write the row | DV<n> | ${what}: <${does}> | <why> | under ### Deviations`;

// The blocks of a contract: each begins at the left margin and goes on to the next one. { name: text }, without comments and
// empty lines. Its name is the quoted one of its first line, else the word it begins with.
function blocks(text) {
  const out = {};
  let name = '';
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/("(?:[^"\\]|\\.)*")|(^|\s)\/\/.*$/g, (m, quoted) => quoted || '').trimEnd();
    if (!line) continue;
    if (/^[^\s)\]}]/.test(line)) name = (/"([^"]+)"/.exec(line) || /^([^\s:({[=]+)/.exec(line) || ['', line])[1];
    out[name] = `${Object.hasOwn(out, name) ? out[name] : ''}${line}\n`;
  }
  return out;
}
function changedBlocks({ before, after }) {
  const [a, b] = [blocks(before), blocks(after)];
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]);
}

const linesOf = (text) => String(text).trimEnd().split(/\r?\n/).map((l) => l.trimEnd());
// What became of a test of the Design in the branch, or ''.
function fate(test, now) {
  if (now == null) return 'is not in the branch';
  const has = linesOf(now);
  if (test.text !== undefined) return has.join('\n') === linesOf(test.text).join('\n') ? '' : 'is not as it was blessed';
  const gone = test.added.map((l) => l.trimEnd()).filter((l) => l && !has.includes(l));
  return gone.length ? `lacks ${gone.length} line(s) of the blessed patch, like "${gone[0].trim()}"` : '';
}

const ownPlaces = (card) => placesOf(card).filter((p) => p.repo === card.repo).map((p) => p.path);
// The changed files that `where` does not name. moved: the names today of those that it names (src/moved.js). A step of the process has no design that names
// its files.
function outside(card, files, moved = []) {
  if (checks.isStep(card.body)) return [];
  const where = ownPlaces(card).concat(moved);
  return [...new Set(files.flatMap((x) => [x.filename, x.previous_filename]).filter(Boolean))].filter((f) => !checks.inWhere(f, where));
}

function problemsOf(card, body, { files = [], seen = [], moved = [], texts = {}, contracts = [], red } = {}) {
  const own = rowsOf(body);
  const free = freeBy(own);
  const out = [];
  if (files.length >= MOST && !own.some((r) => r.includes(TOO_MANY))) out.push(`the build changes ${files.length} files or more, and GitHub names no more than ${MOST}; expected all of them in sight; remedy: ${row(TOO_MANY, 'what the others are')}`);
  const where = ownPlaces(card);
  for (const f of outside(card, files, moved)) if (!free(f) && !seen.includes(f)) out.push(`\`${f}\` changed, and \`where\` does not name it; expected changes inside ${where.map((w) => `\`${w}\``).join(', ') || 'the files that `where` names, and it names none here'}; remedy: take it back, or ${row(`\`${f}\``, 'what changed in it')}`);
  const tests = T.testsOf(card.body);
  for (const t of tests) {
    const is = fate(t, (texts[t.path] || {}).after);
    if (is && !free(t.path)) out.push(`the test \`${t.path}\` of the Design ${is}; expected it as you find it in the Design; remedy: take it back, or ${row(`\`${t.path}\``, 'what changed in the test')}`);
  }
  const d2 = ((checks.workItem(card.body).chapters.Design || { rows: [] }).rows.find((r) => r.id === 'D2') || {}).evidence || '';
  for (const c of contracts.filter((p) => texts[p] && !free(p))) {
    const names = changedBlocks(texts[c]).filter((n) => !d2.includes(`\`${n}\``));
    if (names.length) out.push(`the contract \`${c}\` changed in ${names.map((n) => `\`${n}\``).join(', ')}, and D2 of the Design does not name it; expected only what D2 names in backticks; remedy: take it back, or ${row(`\`${c}\``, 'which contract changed')}`);
  }
  return red === undefined ? out : out.concat(neverRed(card.body, body, red));
}

// The tests of the Design (`design`) that were never red on the base, and that no deviation of `body` names.
function neverRed(design, body, red) {
  const free = freeBy(rowsOf(body));
  const run = T.testsOf(design).map((t) => t.path).filter(T.named);
  if (!run.length) return [];
  const way = (file) => row(`\`${file}\``, 'what the test shows all the same');
  const wrong = T.wrong(red || []);
  const bad = wrong.filter((w) => !free(w.file)).map((w) => `${w.says}, or ${way(w.file)}`);
  if (wrong.length || (red || []).some((r) => r.class === 'check') || run.some(free)) return bad;
  return [`${red ? T.NONE_RED : T.UNANSWERED}; expected a test that fails on the base; remedy: see why with node flow.html red <file>, or ${way(run[0])}`];
}

const changesOf = (files) => [...files].sort((a, b) => (a.filename < b.filename ? -1 : 1))
  .map((f) => `- \`${f.filename}\`${f.previous_filename ? ` (was \`${f.previous_filename}\`)` : ''} +${f.additions || 0} -${f.deletions || 0}`).join('\n');

const HEAD = 'Changes';
function withChanges(body, files) {
  const all = B.lines(body);
  const start = all.findIndex((l) => l.level === 2 && B.same(l.name, 'Implementation'));
  if (start < 0) return body;
  const out = all.map((l) => l.text);
  const next = all.findIndex((l, i) => i > start && (l.level === 1 || l.level === 2));
  const old = all.findIndex((l, i) => i > start && (next < 0 || i < next) && l.level === 3 && B.same(l.name, HEAD));
  if (old > 0) {
    // The list goes with its heading; what stands after it stays.
    let end = old + 1;
    while (end < out.length && (!out[end].trim() || /^- `.*` ?.*\+\d+ -\d+$/.test(out[end]))) end += 1;
    out.splice(old, end - old);
  }
  if (!files.length) return out.join('\n');
  let at = start + 1;
  while (at < out.length && !out[at].trim()) at += 1;
  out.splice(start + 1, at - start - 1, '', `### ${HEAD}`, '', changesOf(files), '');
  return out.join('\n');
}

module.exports = { placeOf, placesOf, ownPlaces, outside, problemsOf, neverRed, changesOf, withChanges };
