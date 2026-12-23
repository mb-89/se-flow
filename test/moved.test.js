// A card names its files where they stood when the person blessed it. A move since then changes no text of the card: `close` and the merge
// follow the move in Git (src/moved.js), and refuse every other file as before.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { moved } = require('../src/moved.js');
const { mustBeIts } = require('../src/commands/close.js');

// GitHub's answers for a history: [{ sha, at, files: [[status, filename, previous]] }], newest first.
function hub(history) {
  const asked = [];
  const request = async (method, path) => {
    asked.push(path);
    const u = new URL(`http://x/${path}`), one = /^\/commits\/(\w+)$/.exec(u.pathname);
    const named = (f, p) => f === p || String(f).startsWith(`${p}/`);
    if (one) { const at = (Number(u.searchParams.get('page')) - 1) * 300; return { files: history.find((c) => c.sha === one[1]).files.slice(at, at + 300).map(([status, filename, previous_filename]) => ({ status, filename, previous_filename })) }; }
    assert.strictEqual(u.searchParams.get('sha'), 'main');
    const p = u.searchParams.get('path');
    return history.filter((c) => c.at >= u.searchParams.get('since') && c.files.some(([, a, b]) => named(a, p) || named(b, p))).slice(0, 1).map((c) => ({ sha: c.sha }));
  };
  return { request, asked };
}
const card = (where, createdAt = '2026-12-14T16:57:51Z') => ({ number: 2649, createdAt, body: `---\ntemplate: work-item\nwhere: [${where.join(', ')}]\n---\n# MSG1.5 Wiring and manifests as CUE\n` });

// SE's issue #2649 and its two commits, as GitHub gave them on 23 Dec 2026.
const SE = [
  { sha: 'e9f177c', at: '2026-12-22T18:57:41Z', files: ['se/internal/checks/run.go', 'se/internal/learn/retro.go', 'se/internal/resolve/manifest.cue', 'se/internal/resolve/manifest.go', 'se/internal/resolve/module.go', 'se/internal/resolve/module_test.go'].map((f) => ['modified', f]) },
  { sha: '050bdaf', at: '2026-12-17T20:47:39Z', files: [['renamed', 'se/internal/resolve/correct.go', 'se/internal/registry/correct.go'], ['renamed', 'se/internal/resolve/manifest.go', 'se/internal/registry/manifest.go'], ['modified', 'se/internal/checks/run.go']] },
];
const WHERE = ['se/internal/registry/manifest.go', 'se/internal/registry/manifest.cue'];

test('R5.o: close takes a file that was moved since the card was made, and no other (mb-89/SE#2649)', async () => {
  const { request } = hub(SE);
  assert.deepStrictEqual(await mustBeIts(request, card(WHERE), ['se/internal/resolve/manifest.go', 'se/internal/resolve/module_test.go'], 'main'), ['se/internal/resolve/manifest.go'], 'the proof says which one counts by a move');
  for (const file of ['se/internal/checks/run.go', 'se/internal/resolve/correct.go', 'se/internal/resolve/manifest.cue']) {
    await assert.rejects(mustBeIts(request, card(WHERE), [file], 'main'), /none of the files is in the card's where \(se\/internal\/registry\/manifest\.go, .*\), which GitHub sees moved to se\/internal\/resolve\/manifest\.go; .*remedy: /, `${file} never came from the card's files`);
  }
  await assert.rejects(mustBeIts(request, card(WHERE, '2026-12-18T00:00:00Z'), ['se/internal/resolve/manifest.go'], 'main'), /remedy: /, 'a move before the card is no move of its files');
});

test('R5.o: a file that stands where the card says asks GitHub nothing; a card with no `where` holds up nothing', async () => {
  const { request, asked } = hub(SE);
  await mustBeIts(request, card(['se/internal/checks/']), ['se/internal/checks/run.go'], 'main');
  await mustBeIts(request, card([]), ['x.go'], 'main');
  assert.deepStrictEqual(asked, []);
});

test('R5.o: a move is followed from name to name, also of a whole folder; a file that changed and was not moved has no other name', async () => {
  const many = Array.from({ length: 320 }, (_, i) => ['renamed', `lib/f${i}.js`, `src/f${i}.js`]);
  const { request } = hub([{ sha: 'c3', at: '2026-12-20', files: [['renamed', 'app/a.js', 'lib/f310.js'], ['modified', 'keep.js']] }, { sha: 'c2', at: '2026-12-19', files: many }]);
  const at = (...places) => moved(request, places, { base: 'main', since: '2026-12-01' });
  assert.deepStrictEqual(await at('src/f310.js'), ['lib/f310.js', 'app/a.js'], 'the second page of a big commit, then the next move');
  assert.strictEqual((await at('./src/')).includes('lib/f0.js'), true, 'a folder');
  const { request: once, asked } = hub([{ sha: 'c2', at: '2026-12-19', files: many.slice(0, 20) }]);
  for (const place of ['src', 'src/f3.js']) await moved(once, [place], { base: 'main', since: '2026-12-01', there: () => true });
  assert.deepStrictEqual([asked.length, asked.filter((p) => p === 'commits/c2?page=1').length], [3, 1], 'a name that stands in the base is not followed, and a commit is asked once');
  assert.deepStrictEqual([await at('keep.js'), await at('nothing.js'), await at('src/f31')], [[], [], []]);
});
