// Whether the base holds the work of a card already (SPEC R5.o), read from git alone: `run(args)` is git in a checkout that has every
// branch. Held means that the base has it now: work that was merged and taken out again is not held.
//   branch(run, base, commit)        by the commits, or by the files of the card's branch at `commit`
//   landed(run, base, sha, number)   by the commit that brought it into the base, as a merged pull request names it
//   named(run, base, card)           by the words of commits: the weakest one, so only a commit that changes files of the card's `where` counts,
//                                    and what the card's own commits added is in the base still, or a commit took it out on purpose
//   told(run, base, card)            for a hand-in that changes nothing: the commit that its Implementation names (template in_base), where the base holds it, it is
//                                    newer than the card and changed a file of the card's `where`. { why, files }; { out: why } where it was taken out again; or null
// Each answers null, or { held: why } or { look: why }: something speaks for it, and nothing proves it.
'use strict';
const checks = require('../../template/checks.js');
const { in_base: IN_BASE } = require('../../template/work-item.js');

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
  return reverted(run, base, by, number);
}
function reverted(run, base, by, number) {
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
    // The merge that brought it in may be deep in a package: the oldest one whose first parent does not hold the commit.
    const by = lines(run(['rev-list', '--reverse', '--topo-order', '--merges', '--ancestry-path', `${commit}..${base}`])).find((m) => !yes(run, ['merge-base', '--is-ancestor', commit, `${m}^1`]));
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

const some = (files) => `${files.slice(0, 3).join(', ')}${files.length > 3 ? ` and ${files.length - 3} more` : ''}`;
// What a commit changed over its first parent: [{ file, was, now }], the content by its id, '' where there is no file.
function touched(run, sha) {
  if (!at(run, `${sha}^1`)) return [];
  const parts = run(['diff', '--raw', '--no-abbrev', '--no-renames', '-z', `${sha}^1`, sha]).split('\0');
  const out = [];
  for (let i = 0; i + 1 < parts.length; i += 2) { const [, , was, now] = parts[i].split(' '); out.push({ file: parts[i + 1], was: /[^0]/.test(was) ? was : '', now: /[^0]/.test(now) ? now : '' }); }
  return out;
}
// The commit after `sha` that took a file out of the base: { sha, says, plain }. A plain commit deletes on purpose; a merge only took the
// side that did not have the file.
function removal(run, base, sha, file) {
  const all = lines(run(['log', '-m', '--full-history', '--ancestry-path', '--no-renames', '--diff-filter=D', '--format=%H%x09%P%x09%s', '--name-only', `${sha}..${base}`, '--', `:(literal)${file}`]))
    .map((l) => l.split('\t')).filter((x) => x.length > 2).map(([c, parents, ...says]) => ({ sha: c, says: says.join(' '), plain: !parents.includes(' ') }));
  return all.find((x) => x.plain) || all[0] || { sha: '', says: '', plain: false };
}

// `card`: { number, id: '' where it has none, where: the paths it names }.
function named(run, base, { number, id, where }) {
  const words = [`(^|[^0-9A-Za-z/])#${number}([^0-9]|$)`, ...(id ? [`(^|[^0-9A-Za-z.])${id.replace(/[.]/g, '[.]')}([^0-9A-Za-z.]|[.]?$)`] : [])];
  const names = (text) => words.some((w) => new RegExp(w).test(text));
  // A merge of the base into the branch of the card names it too, and brings the work of others.
  const said = lines(run(['log', '-100', '-E', ...words.map((w) => `--grep=${w}`), '--format=%H%x09%P%x09%s', base]))
    .map((l) => { const [sha, parents, ...says] = l.split('\t'); return { sha, merge: parents.includes(' '), says: says.join(' ') }; })
    .filter((c) => !c.merge || !/ into /.test(c.says) || names(c.says.replace(/ into .*/, '')) || !names(c.says));
  if (!said.length) return null;
  const about = (f) => (where.length ? checks.inWhere(f, where) : !/\.md$/.test(f));
  // The card's work, file by file, from its oldest commit to its newest. A file outside `where`, such as a test, counts where a commit
  // that has the card in its first line added it.
  // A file that the card took out first and put back later is none it added.
  const work = new Map();
  const before = new Map();
  for (const c of [...said].reverse()) {
    const all = touched(run, c.sha);
    const own = !c.merge && names(c.says) && all.length <= MOST;
    for (const { file, was, now } of all) {
      if (!now && !before.has(file)) before.set(file, was);
      if (now && (about(file) || (own && !was && !/\.md$/.test(file)))) work.set(file, { was: before.get(file) || was, by: c.sha, ...work.get(file), then: now, last: c.sha });
    }
  }
  const files = [...work.keys()];
  const proof = files.filter(about);
  if (!proof.length) return { look: `only words speak for it: "${said[0].says.slice(0, 70)}" (${short(said[0].sha)}) changes no file of the card` };
  const by = [...new Set([...work.values()].flatMap((x) => [x.by, x.last]))];
  const out = reverted(run, base, by) || lost(run, base, { work, proof, names });
  const { last } = work.get(proof[proof.length - 1]);
  return out ? { look: `commit ${short(last)} names the card, and ${out}`, out: true } : { held: `commit ${short(last)} names the card and changes ${some(proof.filter((f) => work.get(f).last === last))}` };
}

// What the base has no more of the work of a card, or ''. `proof`: the files of `work` that are in the card's `where`.
function lost(run, base, { work, proof, names }) {
  const now = blobs(run, base, [...work.keys()]);
  const back = proof.find((f) => work.get(f).was && now[f] === work.get(f).was && work.get(f).then !== now[f]);
  if (back) return `it was taken out again: ${back} is as it was before`;
  const added = [...work.keys()].filter((f) => !work.get(f).was);
  const gone = added.filter((f) => !now[f]).map((f) => ({ f, by: removal(run, base, work.get(f).by, f) }));
  const undone = gone.filter((x) => x.by.plain && names(x.by.says));
  // A commit that takes a file out on purpose is fine while something of the work stands. With all of it gone, or taken out by a commit
  // about the card itself, the work is out.
  const none = gone.length === added.length && (undone.length || !proof.some((f) => now[f] && now[f] !== work.get(f).was));
  const missing = none && undone.length ? undone : none ? gone : gone.filter((x) => !x.by.plain);
  if (!missing.length) return '';
  const { sha, says, plain } = missing[0].by;
  return `the base lacks what the card added: ${some(missing.map((x) => x.f))}${sha ? ` (${plain ? 'taken out by' : 'left out by the merge'} ${short(sha)}: "${says.slice(0, 60)}")` : ''}`;
}

// Whether a later revert took out a merge that brought the commit in: its words name the merge, not the commit.
function undone(run, base, c) {
  const said = run(['log', '-E', '--grep=^This reverts commit', '--format=%x1e%h%x1f%B', `${c}..${base}`]).split('\x1e').filter(Boolean);
  for (const [by, words] of said.map((x) => x.split('\x1f'))) {
    for (const [, r] of words.matchAll(/^This reverts commit ([0-9a-f]{7,40})/gm)) {
      const holds = (x) => at(run, x) && yes(run, ['merge-base', '--is-ancestor', c, x]);
      if (holds(r) && !holds(`${r}^1`)) return `commit ${by} takes out the merge that brought it in`;
    }
  }
  return '';
}
// `card`: { number, where, made: when the card was made, text: its Implementation }.
function told(run, base, { number, where, made, text }) {
  let out = null;
  for (const [, sha] of text.matchAll(new RegExp(`${IN_BASE}[\\s\`*]*([0-9a-f]{7,40})\\b`, 'gi'))) {
    const c = at(run, sha), before = c && at(run, `${c}^1`);
    if (!before || !yes(run, ['merge-base', '--is-ancestor', c, base])) continue;
    const [when, says] = run(['log', '-1', '--format=%ct%x1f%s', c]).split('\x1f');
    const files = changed(run, before, c).filter((f) => checks.inWhere(f, where));
    if (!files.length || files.length > MOST || !(Number(when) * 1000 >= Date.parse(made))) continue;
    const gone = takenOut(run, base, before, files, [c], number) || undone(run, base, c);
    if (gone) { out = { out: `commit ${short(c)}: ${gone}` }; continue; }
    // Its words go into a comment: no name is called there, and no issue is linked.
    return { why: `commit ${short(c)} ("${says.replace(/[@#!\[\]()]+/g, ' ').slice(0, 70).trim()}") changed ${some(files)}`, files };
  }
  return out;
}

module.exports = { branch, landed, named, told };
