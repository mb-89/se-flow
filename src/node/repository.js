// The git of the merge and of the shared branch: commits as data, never a checkout. ctx: { tree, repo, token?, wait? }. With a token it is
// a job on GitHub, and the bot writes; without one a session or a person in their checkout, with the rights of its `origin`.
'use strict';
const { again } = require('./door.js');
const { checkpoints } = require('../release-note.js');
const { git, withToken, BOT, BOT_EMAIL } = require('./runner/git.js');

// More changed files than this are not judged one by one.
const MOST_FILES = 300;

// Who makes the commits of the tool (src/node/shared.js tells a join by the tool from one by hand by it).
const OWN = ['se-flow', 'se-flow@users.noreply.github.com'];

function repository(ctx) {
  const env = ctx.token ? withToken(ctx.token) : process.env;
  const target = ctx.token ? `https://github.com/${ctx.repo}.git` : 'origin';
  const [name, email] = ctx.token ? [BOT, BOT_EMAIL] : OWN;
  const as = { ...process.env, GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email };
  const run = (args, more = {}) => git(args, { cwd: ctx.tree, ...more });
  // A call to GitHub; what GitHub refuses is an answer, anything else the platform's fault.
  const remote = (args) => again(async () => {
    try { return run(args, { env }); } catch (e) { throw /rejected/.test(e.message) ? e : Object.assign(e, { fault: 'platform', passing: true }); }
  }, { wait: ctx.wait });
  const at = (ref) => { try { return run(['rev-parse', '-q', '--verify', `${ref}^{commit}`]); } catch (e) { if (e.fault) throw e; return ''; } };
  // The tree of a commit never changes, so git is asked once.
  const known = new Map();
  const treeOf = (c) => { if (!known.has(c)) known.set(c, run(['rev-parse', `${c}^{tree}`])); return known.get(c); };
  const commit = (tree, parents, message) => { const c = run(['commit-tree', tree, ...parents.flatMap((p) => ['-p', p]), '-m', message], { env: as }); known.set(c, tree); return c; };
  // `favour`: 'ours' or 'theirs' decides each conflict of lines; one of whole files stays.
  const trees = (args, favour) => {
    try { return { tree: run(['merge-tree', '--write-tree', '--name-only', '--no-messages', ...(favour ? ['-X', favour] : []), ...args]) }; } catch (e) {
      if (e.status !== 1) throw e;
      return { conflicts: [...new Set(e.out.split('\n').slice(1).filter(Boolean))] };
    }
  };
  // The lines of a file that two commits or trees differ in, and all their files with these lines.
  const changed = (from, to, file) => run(['diff', '--no-renames', '--no-ext-diff', '--no-textconv', '--no-color', '--text', '-U0', from, to, '--', file]).split('\n').slice(1).filter((l) => /^[+-]/.test(l) && !/^(\+\+\+|---) /.test(l)).join('\n');
  const filesOf = (from, to) => run(['diff', '--name-only', '--no-renames', '-z', from, to]).split('\0').filter(Boolean);
  const between = (from, to) => {
    const names = filesOf(from, to);
    if (names.length > MOST_FILES) return [{ file: `${names.length} files`, text: '', whole: '' }];
    const show = (c, f) => { try { return run(['show', `${c}:${f}`]); } catch (e) { if (e.fault) throw e; return ''; } };
    return names.map((file) => ({ file, text: changed(from, to, file), whole: `${show(from, file)}\n${show(to, file)}` }));
  };
  return {
    // A cloud session's checkout may hold the newest commits alone, and a merge needs the point where two branches parted.
    fetch: () => remote(['fetch', '-q', '--prune', '--no-tags', ...(run(['rev-parse', '--is-shallow-repository']) === 'true' ? ['--unshallow'] : []), target, '+refs/heads/*:refs/remotes/origin/*']),
    tip: (branch) => at(`refs/remotes/origin/${branch}`),
    holds: (commit, inside) => { try { run(['merge-base', '--is-ancestor', inside, commit]); return true; } catch (e) { if (e.fault) throw e; return false; } },
    // The commits on the branch at `tip` that came from the one at `other`: both hold them, and none of `not` does. What stands on the own line of `tip`
    // (its first parents) and not on that of `other` was made on `tip`, and the other one took it in.
    brought: (tip, other, not) => {
      const list = (c, ...more) => run(['rev-list', ...more, c, ...not.filter(Boolean).map((x) => `^${x}`)]).split('\n').filter(Boolean);
      const [there, line, its] = [new Set(list(other)), new Set(list(tip, '--first-parent')), new Set(list(other, '--first-parent'))];
      return list(tip).filter((c) => there.has(c) && !(line.has(c) && !its.has(c)));
    },
    // `into` with `from` merged into it: { commit } or { conflicts: [files] }.
    merge: (into, from, message, favour) => { const t = trees([into, from], favour); return t.conflicts ? t : { commit: commit(t.tree, [into, from], message) }; },
    // `ours` with what changed from `base` to `theirs`: { tree } or { conflicts: [files] }.
    three: (base, ours, theirs, favour) => trees([`--merge-base=${base}`, ours, theirs], favour),
    commit,
    at,
    push: (commit, branch) => remote(['-c', 'core.hooksPath=/dev/null', 'push', '-q', target, `${commit}:refs/heads/${branch}`]),
    // Another history in place of the commit `was`, and of nothing newer.
    replace: (commit, branch, was) => remote(['-c', 'core.hooksPath=/dev/null', 'push', '-q', `--force-with-lease=refs/heads/${branch}:${was}`, target, `${commit}:refs/heads/${branch}`]),
    // The co-authors that the commits of a branch name.
    authors: (base, commit) => run(['log', '--format=%(trailers:key=Co-authored-by,valueonly)', `${base}..${commit}`]).split('\n').map((l) => l.trim()).filter(Boolean),
    // The checkpoints of the process on a branch, which SE writes into its commits.
    steps: (base, commit) => checkpoints(run(['log', '--format=%(trailers:only,unfold)%x1e', `${base}..${commit}`])),
    tree: (commit) => { try { return treeOf(commit); } catch (e) { if (e.fault) throw e; return ''; } },
    run,
    // Whether `tip` is `head` with nothing but the base merged in since, each time as git merges it.
    onlyBase: (tip, head, base) => {
      let c = tip;
      for (let i = 0; i < 50 && !c.startsWith(head); i += 1) {
        const [, into, from, more] = run(['rev-list', '--parents', '-n1', c]).split(' ');
        if (!from || more) return false;
        try { run(['merge-base', '--is-ancestor', from, base]); } catch (e) { if (e.fault) throw e; return false; }
        let tree;
        try { tree = run(['merge-tree', '--write-tree', '--no-messages', into, from]); } catch (e) { if (e.fault) throw e; return false; }
        if (tree !== treeOf(c)) return false;
        c = into;
      }
      return c.startsWith(head);
    },
    // The names of the files that `head` changes since it left the base.
    changes: (base, head) => filesOf(run(['merge-base', base, head]), head),
    // What `head` changes since it left the base: the files as src/merge.js `visible` reads them.
    difference: (base, head) => between(run(['merge-base', base, head]), head),
    // The commits of a branch since `had` that are no join of the base; `had` itself where the branch does not hold it.
    beside: (tip, had, base) => {
      const from = at(had);
      if (!from || run(['merge-base', from, tip]) !== from) return [had];
      return run(['rev-list', '--first-parent', '--parents', `${from}..${tip}`]).split('\n').filter(Boolean).map((l) => l.split(' ')).filter(([, , side, more]) => {
        if (!side || more) return true;
        try { run(['merge-base', '--is-ancestor', side, base]); return false; } catch (e) { if (e.fault) throw e; return true; }
      }).map(([c]) => c);
    },
    // What somebody did by hand in the join of `base` into `had`, whose result is `tip`: the files where git's own merge of the two
    // gives another text, as src/merge.js `standing` reads them. The base that was joined is the newest commit of it that the tip
    // holds. null where the tip does not hold `had`.
    byHand: (had, tip, base) => {
      const from = at(had);
      if (!from) return null;
      try { run(['merge-base', '--is-ancestor', from, tip]); } catch (e) { if (e.fault) throw e; return null; }
      const joined = run(['merge-base', tip, base]);
      let tree;
      // With a conflict the tree holds both sides, and each file in conflict differs from what the worker made of it.
      try { tree = run(['merge-tree', '--write-tree', '--no-messages', '--name-only', from, joined]); } catch (e) { if (e.status !== 1) throw e; [tree] = e.out.split('\n'); }
      const own = (c, f) => changed(run(['merge-base', joined, c]), c, f);
      return between(tree, tip).map((f) => ({ ...f, same: !!f.text && own(from, f.file) === own(tip, f.file) }));
    },
  };
}

module.exports = { repository, MOST_FILES, TOOLS: [OWN[1], BOT_EMAIL] };
