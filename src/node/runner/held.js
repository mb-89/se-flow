// Whether the base holds the work of a card already (SPEC R5.o), read from git alone: `run(args)` is git in a checkout that has every
// branch. Held means that the base has it now: work that was merged and taken out again is not held.
//   branch(run, base, commit)        by the commits, or by the files of the card's branch at `commit`
//   landed(run, base, sha, number)   by the commit that brought it into the base, as a merged pull request names it
//   named(run, base, card)           by the words of commits: the weakest one, so only a commit that changes files of the card's `where` counts
// Each answers null, or { held: why } or { look: why }: something speaks for it, and nothing proves it.
'use strict';
const checks = require('../../template/checks.js');

// More files than this are not looked at one by one.
const MOST = 300;
const short = (sha) => String(sha).slice(0, 7);
const lines = (text) => text.split('\n').filter(Boolean);

const yes = (run, args) => { try { run(args); return true; } catch (e) { if (e.fault) throw e; return false; } };
const at = (run, ref) => { try { return run(['rev-parse', '-q', '--verify', `${ref}^{commit}`]); } catch (e) { if (e.fault) throw e; return ''; } };
const changed = (run, a, b) => run(['diff', '--name-only', '--no-renames', '-z', a, b]).split('\0').filter(Boolean);
// The content of files at a commit, by path; one that is not there has none.
function blobs(run, commit, files) {
  const out = {};
  if (files.length) for (const l of run(['ls-tree', '-r', '-z', commit, '--', ...files.map((f) => `:(literal)${f}`)]).split('\0').filter(Boolean)) { const [meta, file] = l.split('\t'); out[file] = meta.split(' ')[2]; }
  return out;
}

// How work that came in with the commits `by`, over the state `before`, left the base again, or ''.
function takenOut(run, base, before, files, by, number) {
  const [was, now] = [blobs(run, before, files), blobs(run, base, files)];
  const then = blobs(run, by[0], files);
  if (files.every((f) => now[f] === then[f])) return '';
  const back = files.find((f) => now[f] === was[f] && then[f] !== was[f]);
  if (back) return `it was taken out again: ${back} is as it was before`;
  const words = by.map((c) => `This reverts commit ${c}`).concat(number ? [`Reverts [^ ]*#${number}([^0-9]|$)`] : []);
  const r = run(['log', '-1', '-E', '--format=%h', ...words.map((w) => `--grep=${w}`), base]);
  return r ? `commit ${r} says that it takes it out again` : '';
}

function landed(run, base, sha, number, how) {
  const c = at(run, sha);
  if (!c || !yes(run, ['merge-base', '--is-ancestor', c, base])) return { look: `${how}, and its commit is not in the base` };
  const before = at(run, `${c}^1`);
  const files = before ? changed(run, before, c) : [];
  const out = before && files.length <= MOST ? takenOut(run, base, before, files, [c], number) : '';
  return out ? { look: `${how}, and ${out}`, out: true } : { held: how };
}

function branch(run, base, name) {
  const commit = at(run, name);
  if (!commit || !base) return null;
  if (yes(run, ['merge-base', '--is-ancestor', commit, base])) {
    const own = lines(run(['rev-list', '--first-parent', base]));
    // A commit on the base's own line is no work of a branch.
    if (own.includes(commit)) return null;
    const by = lines(run(['rev-list', '--first-parent', '--ancestry-path', `${commit}..${base}`])).pop();
    return landed(run, base, by, 0, `its commit ${short(commit)} is in it`);
  }
  const began = run(['merge-base', base, commit]);
  const files = changed(run, began, commit);
  if (!files.length) return null;
  let tree = '';
  try { tree = run(['merge-tree', '--write-tree', '--no-messages', base, commit]); } catch (e) { if (e.fault) throw e; }
  if (tree && tree === run(['rev-parse', `${base}^{tree}`])) return { held: `each change of its branch (${short(commit)}) is in it` };
  if (files.length > MOST) return null;
  // A squash, alone or in a bigger package, and later changes over it: did each file stand in the base once as the branch left it?
  const mine = blobs(run, commit, files);
  const by = new Map();
  let c = '';
  for (const l of lines(run(['log', '--first-parent', '-m', '--raw', '--no-abbrev', '--no-renames', '--format=%H', `${began}..${base}`, '--', ...files.map((f) => `:(literal)${f}`)]))) {
    if (!l.startsWith(':')) { c = l; continue; }
    const [meta, file] = l.split('\t');
    const to = meta.split(' ')[3];
    if (to === (mine[file] || '0'.repeat(to.length))) by.set(file, c);
  }
  if (by.size < files.length) return null;
  const out = takenOut(run, base, began, files, [...new Set(by.values())]);
  const why = `each file of its branch stood in it as the branch left it (${[...new Set(by.values())].map(short).slice(0, 3).join(', ')})`;
  return out ? { look: `${why}, and ${out}`, out: true } : { held: why };
}

// `card`: { number, id: '' where it has none, where: the paths it names }.
function named(run, base, { number, id, where }) {
  const words = [`(^|[^0-9A-Za-z/])#${number}([^0-9]|$)`, ...(id ? [`(^|[^0-9A-Za-z.])${id.replace(/[.]/g, '[.]')}([^0-9A-Za-z.]|[.]?$)`] : [])];
  const said = lines(run(['log', '-20', '-E', ...words.map((w) => `--grep=${w}`), '--format=%H %s', base])).map((l) => ({ sha: l.slice(0, 40), says: l.slice(41) }));
  if (!said.length) return null;
  for (const c of said) {
    const before = at(run, `${c.sha}^1`);
    const all = before ? changed(run, before, c.sha) : [];
    const files = all.filter((f) => (where.length ? checks.inWhere(f, where) : !/\.md$/.test(f)));
    if (files.length && !(all.length <= MOST && takenOut(run, base, before, files, [c.sha]))) return { held: `commit ${short(c.sha)} names the card and changes ${files.slice(0, 3).join(', ')}${files.length > 3 ? ` and ${files.length - 3} more` : ''}` };
  }
  return { look: `only words speak for it: "${said[0].says.slice(0, 70)}" (${short(said[0].sha)}) changes no file of the card` };
}

module.exports = { branch, landed, named };
