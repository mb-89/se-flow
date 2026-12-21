// Writes test/fixtures/se-shaped.json: open cards in the shape of SE's issues (GitHub's REST answers, with labels,
// author associations, dependency summaries, blockers and comments), as github.js asks for them. It stands in for a
// recording of mb-89/SE until one is made with test/fixtures/record.js (this session could not read SE's issues).
// `se_runner_first` is the card SE's runner (tools/card_runner.py `pick`, box api) takes on these issues; it was
// computed by running SE's code on this file (see the pull request), and the test compares pull --as runner to it.
// Run: node test/fixtures/make-se-shaped.js --write <se_runner_first>. Without --write it writes nothing: `node --test`
// runs every file under test/.
const fs = require('fs');
const path = require('path');
const sha256 = require('../../src/sha256.js');
const { blessedPart } = require('../../src/template/bless.js');

const REPO = 'mb-89/SE';
const body = (id, title, opts) => {
  opts = opts || {};
  let b = `---\nid: ${id}\ntitle: ${title}\nestimate_min: ${opts.min || 60}\nwhere: [${opts.where || 'se/internal/x.go'}]\n---\n\n## Versions\n\n| Version | Date | Event | What changed |\n|---|---|---|---|\n| v1 | 2026-12-01 | Plan card | Written from the plan. |\n\n# ${id} ${title}\n\n## Overview\n\n**Outcome:** ${title}.\n`;
  if (opts.design) b += `\n## Design\n\n${'The design says what to build and how to test it. '.repeat(opts.long || 20)}\n`;
  if (opts.built) b += `\n## Implementation\n\nBuilt as designed.\n\n## Field report\n\nNothing new.\n`;
  return b;
};
const issue = (number, title, labels, b, more) => Object.assign({
  number, title, state: 'open', body: b, labels: ['se:package', ...labels].map((name) => ({ name })),
  comments: 0, author_association: 'OWNER', user: { login: 'mb-89' }, updated_at: '2026-12-20T10:00:00Z',
  issue_dependencies_summary: { blocked_by: 0, total_blocked_by: 0, blocking: 0, total_blocking: 0 },
}, more || {});
const bless = (b) => ({ body: `<!-- se:answer ${JSON.stringify({ v: 1, tab: 'input', act: 'bless', part_sha256: sha256(blessedPart(b, 'input')) })} --\x3e\n**Blessed**`, author_association: 'OWNER', user: { login: 'mb-89' } });
const sendBack = (tab) => ({ body: `<!-- se:answer ${JSON.stringify({ v: 1, tab, act: 'send-back', body_sha256: '0'.repeat(64) })} --\x3e\n**Sent back**`, author_association: 'OWNER', user: { login: 'mb-89' } });

const b204 = body('RUN5.1', 'Lease by heartbeat', { design: true, min: 90 });
const b210 = body('CP2.3', 'Swipe to bless', { design: true, min: 45 });
const b217 = body('RUN6.2', 'Gate workflow', { design: true, min: 30, where: '.github/workflows/card-gate.yml' });
const b230 = body('TR2.1', 'Trace reader', { design: true, min: 200 });
const issues = [
  issue(201, 'AB5.10 Word counter', [], body('AB5.10', 'Word counter', { min: 40 })),
  issue(202, 'AB5.11 Line counter', [], body('AB5.11', 'Line counter', { min: 120 }), { issue_dependencies_summary: { blocked_by: 1, total_blocked_by: 1 } }),
  issue(203, 'AB5.12 Old form card', [], body('AB5.12', 'Old form card').replace('## Overview\n\n', '')),
  issue(204, 'RUN5.1 Lease by heartbeat', ['se:input-blessed'], b204, { comments: 1 }),
  issue(205, 'CP2.1 Saved cards', ['se:sent-back'], body('CP2.1', 'Saved cards', { design: true }), { comments: 1 }),
  issue(206, 'CP2.2 Phone layout', ['se:wait-input'], body('CP2.2', 'Phone layout', { design: true })),
  issue(207, 'LOG2.1 Log rotation', ['se:wait-output', 'se:parked'], body('LOG2.1', 'Log rotation', { design: true, built: true })),
  issue(208, 'SET1.1 Sign-in page', ['se:with-person'], body('SET1.1', 'Sign-in page', { min: 30 })),
  issue(209, 'X1.1 A stranger\'s card', [], body('X1.1', 'Stranger', { min: 20 }), { author_association: 'NONE', user: { login: 'someone' } }),
  issue(210, 'CP2.3 Swipe to bless', ['se:input-blessed'], b210.replace('Swipe to bless.', 'Swipe to bless, changed after the bless.'), { comments: 1 }),
  issue(211, 'CP2.4 Swipe undo', [], body('CP2.4', 'Swipe undo', { min: 30 }), { issue_dependencies_summary: { blocked_by: 1, total_blocked_by: 1 } }),
  issue(212, 'RUN5.2 Watchdog', ['se:design', 'se:runner'], body('RUN5.2', 'Watchdog', { min: 60 })),
  issue(213, 'RUN5.3 Chain', [], body('RUN5.3', 'Chain', { min: 60 }), { issue_dependencies_summary: { blocked_by: 1, total_blocked_by: 1 } }),
  issue(214, 'RUN5.4 Chain stop', [], body('RUN5.4', 'Chain stop', { min: 60 }), { issue_dependencies_summary: { blocked_by: 1, total_blocked_by: 1 } }),
  issue(215, 'RUN5.5 Chain report', [], body('RUN5.5', 'Chain report', { min: 60 }), { issue_dependencies_summary: { blocked_by: 1, total_blocked_by: 1 } }),
  issue(216, 'CP2.5 Diff view', ['se:sent-back'], body('CP2.5', 'Diff view', { design: true, built: true }), { comments: 2 }),
  issue(217, 'RUN6.2 Gate workflow', ['se:input-blessed'], b217, { comments: 1 }),
  issue(218, 'AB5.13 Sentence counter', [], body('AB5.13', 'Sentence counter', { min: 90 }), { issue_dependencies_summary: { blocked_by: 1, total_blocked_by: 1 } }),
  issue(221, 'LOG2.2 Log search', ['se:wait-output'], body('LOG2.2', 'Log search', { design: true, built: true })),
  issue(222, 'CP2.6 Two states', ['se:input-blessed', 'se:build'], body('CP2.6', 'Two states', { design: true })),
  issue(223, 'IDEA1 Someday', ['se:backlog'], body('IDEA1', 'Someday')),
  issue(230, 'TR2.1 Trace reader', ['se:input-blessed'], b230, { comments: 1 }),
];
const blockers = { 202: [201], 211: [210], 213: [211], 214: [213], 215: [214], 218: [202] };
const comments = { 204: [bless(b204)], 205: [sendBack('input')], 210: [bless(b210)], 216: [sendBack('output'), sendBack('output')], 217: [bless(b217)], 230: [bless(b230)] };

const responses = {};
const q = (label) => `GET repos/${REPO}/issues?state=open&labels=${encodeURIComponent(label)}&per_page=100&page=1`;
responses[q('se:package')] = issues;
responses[q('se:milestone')] = [];
for (const [n, bs] of Object.entries(blockers)) {
  responses[`GET repos/${REPO}/issues/${n}/dependencies/blocked_by?per_page=100&page=1`] = bs.map((b) => ({ number: b, state: 'open', title: '' }));
}
for (const [n, cs] of Object.entries(comments)) {
  responses[`GET repos/${REPO}/issues/${n}/comments?per_page=100&page=1`] = cs.map((c, i) => Object.assign({ id: Number(n) * 100 + i, created_at: '2026-12-19T10:00:00Z' }, c));
}
const at = process.argv.indexOf('--write');
if (at > 0) {
  const out = { repo: REPO, recorded: 'shaped like SE, 21 Dec 2026; not a recording', se_runner_first: Number(process.argv[at + 1]) || null, responses };
  fs.writeFileSync(path.join(__dirname, 'se-shaped.json'), JSON.stringify(out, null, 1) + '\n');
  console.log('wrote se-shaped.json');
}
