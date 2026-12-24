// A card (CLAUDE.md "Shapes"): one GitHub issue, read by the label mapping of flow.json's `github` and `states`.
// Shared: runs in node and in the browser.
//
// { number, title, body, labels, open, state, marks: { parked, urgent, withPerson, provisional }, blockedBy, blocking,
//   milestone, updatedAt, createdAt }, with `repo` and `ref` (src/ref.js). blockedBy, blocking and milestone hold refs
// `owner/name#n` (card #12). Beside the shape, what the engine and pull read from the issue:
// repoName (the repository as GitHub writes it), kind ('card' | 'milestone' | 'issue'), trusted, claimed, suspect, size, commentCount, and from the comments once
// read: comments, answer, sentBack, stopped (null while not read).
const def = require('./definition.js');
const B = require('./body.js');
const R = require('./ref.js');
const ANSWERS = require('./answers.js');

const { trusted } = ANSWERS;
// A text of somebody else, as it may stand in a comment the tool writes: readers trust the marks of such a comment
// (<!-- flow:..., src/api.js, src/owner.js), so a mark in the text is broken.
const unmarked = (text) => text.replace(/<!--/g, '<! --');
const gh = def.github;
const readyState = def.states.find((s) => s.labels.length === 0);

function labelsOf(issue) {
  return (issue.labels || []).map((l) => (typeof l === 'string' ? l : l.name));
}

// The state of an issue: closed is the end state; else its one state label; no state label is ready. Two state
// labels at once give null: the card is in no state, and nothing moves it until a person fixes its labels.
function stateOf(labels, open) {
  if (!open) return def.states.find((s) => s.closed).id;
  const hits = def.states.filter((s) => s.labels.some((l) => labels.includes(l)));
  if (hits.length === 0) return readyState.id;
  return hits.length === 1 ? hits[0].id : null;
}

// The label of a state or a mark, for writers: a state's first label (none for ready), a mark's label.
// No state (null) has no label.
function labelOf(id) {
  if (id == null) return null;
  const s = def.states.find((x) => x.id === id);
  if (s) return s.labels[0] || null;
  if (def.marks[id]) return def.marks[id].label;
  const ids = def.states.map((x) => x.id).concat(Object.keys(def.marks));
  throw new Error(`no state or mark "${id}"; expected one of ${ids.join(', ')}; remedy: use an id of flow.json`);
}

// The size estimate, 1 to 5: front matter `size`; else `estimate_min` (SE's cards) in steps of 30, 60, 120, 240
// minutes; else null (pull takes 3).
function sizeOf(body) {
  const f = B.front(body).fields;
  const n = Number(f.size);
  if (Number.isInteger(n) && n >= 1 && n <= 5) return n;
  const min = Number(f.estimate_min);
  if (min > 0) return min <= 30 ? 1 : min <= 60 ? 2 : min <= 120 ? 3 : min <= 240 ? 4 : 5;
  return null;
}

// How often the person sent the card back, per tab (SE's sent_backs). What the tool sent back is no word of the person.
function sentBacksOf(comments) {
  const out = { input: 0, output: 0 };
  for (const a of ANSWERS.records(comments)) if (a.act === 'send-back' && a.by !== 'tool' && a.tab in out) out[a.tab] += 1;
  return out;
}

// When a run stopped on the card and nothing a person did came after (SE's stopped, with the person's rule of 21 Dec):
// the time of the newest trusted comment that starts with a stop word of flow.json, or null. A later comment by a
// trusted writer that is not the tool's (the person's), or a later answer (a bless or send-back, the integrator's too), lifts
// the stop. A later label change by a person lifts it too; the reader checks those (src/node/github.js).
function stopOf(comments) {
  const list = comments || [];
  let at = -1;
  list.forEach((c, i) => { if (trusted(c) && gh.stopped.some((w) => (c.body || '').startsWith(w))) at = i; });
  if (at < 0) return null;
  const lifted = list.slice(at + 1).some((c) => trusted(c) && (!ANSWERS.ofTool(c) || ANSWERS.newest([c])));
  return lifted ? null : list[at].created_at || 'unknown';
}
const stoppedOf = (comments) => stopOf(comments) != null;

// The fields that come from a card's comments.
function fromComments(comments) {
  const stopAt = stopOf(comments);
  return { comments, answer: ANSWERS.newest(comments), sentBack: sentBacksOf(comments), stopped: stopAt != null, stopAt };
}

// Refs in order: the home repository's first (no repository, then by name), then by number.
function sortRefs(list) {
  return [...new Set(list)].sort((a, b) => (R.repoOf(a) || '').localeCompare(R.repoOf(b) || '') || R.numberOf(a) - R.numberOf(b));
}

// A card from a GitHub issue. `more.repo` (else the issue's repository_url), `more.comments` (when read),
// `more.blockedBy` and `more.blocking` (the open ones: numbers of the card's repository, or refs `owner/name#n`).
function fromIssue(issue, more) {
  more = more || {};
  const labels = labelsOf(issue);
  const open = issue.state !== 'closed';
  const has = (l) => labels.includes(l);
  const mark = (id) => has(def.marks[id].label);
  const comments = more.comments || null;
  const isMilestone = has(gh.milestone);
  const repo = more.repo ? String(more.repo).toLowerCase() : R.repoOfIssue(issue);
  return {
    number: issue.number,
    repo,
    repoName: R.nameOfIssue(issue) || repo,
    ref: R.make(repo, issue.number),
    title: issue.title || '',
    body: issue.body || '',
    labels,
    open,
    // An issue without the card label is no card: it has no state.
    state: has(gh.card) ? stateOf(labels, open) : null,
    marks: { parked: mark('parked'), urgent: mark('urgent'), withPerson: mark('with-person'), provisional: mark('provisional') },
    blockedBy: sortRefs((more.blockedBy || []).map((x) => R.ref(x, repo))),
    blocking: sortRefs((more.blocking || []).map((x) => R.ref(x, repo))),
    // The open cards that wait on it, by the count of GitHub's list; null where the answer does not say.
    opens: issue.issue_dependencies_summary ? issue.issue_dependencies_summary.blocking || 0 : null,
    milestone: null,
    updatedAt: issue.updated_at || null,
    createdAt: issue.created_at || null,
    kind: has(gh.card) ? 'card' : isMilestone ? 'milestone' : 'issue',
    trusted: trusted(issue),
    claimed: has(gh.claim),
    suspect: has(gh.suspect),
    size: sizeOf(issue.body),
    commentCount: issue.comments || 0,
    ...(comments ? fromComments(comments) : { comments: null, answer: null, sentBack: null, stopped: null, stopAt: null }),
  };
}

// Why an issue of GitHub closed says that it was dropped, and not done.
const dropped = (reason) => /^(not_planned|duplicate)$/i.test(reason || '');

// The times at which the label of a state was set, by the label events of the card, oldest first; and the last one, or ''.
function setsOf(events, id) {
  const names = def.states.find((s) => s.id === id).labels;
  return events.filter((e) => e.event === 'labeled' && names.includes((e.label || {}).name)).map((e) => e.created_at);
}
const setAt = (events, id) => setsOf(events, id).pop() || '';

// A design that waits for the person and is marked with-person: they look at it in a session, not on the phone (SPEC R3.e). On a
// result the mark says only how the work was done. `labels`: the names of the labels of an open card.
const forHuman = (labels) => stateOf(labels, true) === 'wait-input' && labels.includes(labelOf('with-person'));

// What a review of a card that waits covers (src/template/checks.js bottomLine): its design, its implementation, or both at once,
// where the build did not wait for the bless of the design (SPEC R5.y).
const reviewOf = (labels) => (stateOf(labels, true) !== 'wait-output' ? 'design' : labels.includes(labelOf('provisional')) ? 'both' : 'implementation');

module.exports = {
  reviewOf, fromIssue, fromComments, sortRefs, stopOf, stoppedOf, labelsOf, stateOf, labelOf, setsOf, setAt, forHuman, dropped, trusted, unmarked, sizeOf, sentBacksOf,
};
