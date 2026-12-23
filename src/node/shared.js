// The shared branch of provisional work (SPEC R5.z; the person, 22 Dec: "a provisional main, and then like a provisional dev, and then everyone
// goes on that ... and then we can later move stuff from there to our dev. Just make sure we're not blocking ourselves, or we're not
// having to redo stuff"). It holds the base and, on top, one merge commit for each hand-in; no push to it is forced. An issue's own
// work is what its merge commit changed there, so git can apply it elsewhere, or take it out, without the work it stands next to.
//
//   Provisional <ID> #<n>   an issue's work came in (src/provisional.js writes and reads its decisions)
//   Take out <ID> #<n>      it went out again, after a no
//   Take in <ID> #<n>       it is in the base now
//
// `repo` is the git of src/node/repository.js. Nothing here asks GitHub about an issue: src/node/provisional.js does.
'use strict';

const JOINED = /^Provisional (?:(\S+) )?#(\d+)/;
const OUT = /^Take out (?:\S+ )?#(\d+)/;
const IN = /^Take in (?:\S+ )?#(\d+)/;
// In the commit that brings an issue's own work into the base: the commit of its branch that the work is from.
const WORK = 'Provisional-Work';

function shared(repo, { base, branch }) {
  const { run } = repo;
  let tip = '';
  const S = {
    base, branch, repo,
    get tip() { return tip; },
    // The newest of both branches: a shared branch that is not there yet starts at the base.
    async open() {
      await repo.fetch();
      tip = repo.tip(branch);
      const began = !tip;
      if (began) tip = repo.tip(base);
      if (!tip) throw new Error(`the repository has no branch ${base}; expected the integration branch runner_base; remedy: fix runner_base in the project's settings`);
      return began;
    },
    // What came in and has not gone out, oldest first: { commit, onto, work, at, number, id, message }.
    live() {
      const out = [];
      const all = run(['log', '--first-parent', '--reverse', '--format=%H%x1f%P%x1f%ct%x1f%B%x1e', `${repo.tip(base)}..${tip}`]).split('\x1e').map((x) => x.trim()).filter(Boolean);
      for (const [commit, parents, time, message] of all.map((x) => x.split('\x1f'))) {
        // Work that came in with no branch of its own is its commit.
        const [onto, work = commit] = parents.split(' ');
        const m = JOINED.exec(message);
        if (m) out.push({ commit, onto, work, at: Number(time), number: Number(m[2]), id: m[1] || m[2], message });
        const gone = OUT.exec(message) || IN.exec(message);
        if (gone) for (const j of out) if (j.number === Number(gone[1]) && !j.gone) j.gone = OUT.test(message) ? commit : 'base';
      }
      S.gone = out.filter((j) => j.gone && j.gone !== 'base');
      return out.filter((j) => !j.gone && !repo.holds(repo.tip(base), j.work));
    },
    of: (n) => S.live().filter((j) => j.number === n),
    files: (j) => run(['diff', '--name-only', '--no-renames', '-z', j.onto, j.commit]).split('\0').filter(Boolean),
    // What was taken out comes back before a branch that still holds it is merged: git takes such work for merged, and would drop it.
    revive(ours, head) {
      S.live();
      let at = ours;
      for (const j of S.gone.filter((x) => repo.holds(head, x.work) && !repo.holds(head, x.gone) && repo.holds(ours, x.gone))) {
        const t = repo.three(j.onto, at, j.commit);
        if (t.conflicts) return t;
        at = repo.commit(t.tree, [at], `Take up ${j.id} #${j.number} again`);
      }
      return { commit: at };
    },
    // `head` merged into the shared branch as `message`: { conflicts } where git cannot.
    bring(head, message) {
      const with_ = S.revive(tip, head);
      if (with_.conflicts) return with_;
      const m = repo.merge(with_.commit, head, message);
      if (m.conflicts) return m;
      tip = repo.commit(repo.tree(m.commit), [tip, head], message);
      return { commit: tip };
    },
    join(n, work, message) {
      if (S.of(n).some((j) => j.work === work)) return { there: true };
      if (repo.holds(repo.tip(base), work)) return { there: true };
      return S.bring(work, message);
    },
    // The base, wherever it moved. The work of an issue that went there alone is here already: only its commit is noted.
    takeIn() {
      const got = [];
      const to = repo.tip(base);
      const commits = run(['log', '--first-parent', '--reverse', `--format=%H%x1f%(trailers:key=${WORK},valueonly)%x1e`, `${tip}..${to}`]).split('\x1e').map((x) => x.trim()).filter(Boolean).map((x) => x.split('\x1f'));
      const plain = (head) => {
        if (!head || repo.holds(tip, head)) return null;
        if (repo.holds(head, tip)) { tip = head; return null; }
        const m = S.bring(head, `Take in ${base}`);
        if (!m.conflicts) got.push(base);
        return m.conflicts ? m : null;
      };
      let last = '';
      for (const [commit, work] of commits) {
        const j = work && S.live().find((x) => x.work === work.trim());
        if (!j) { last = commit; continue; }
        const bad = plain(last);
        if (bad) return { got, ...bad };
        last = '';
        tip = repo.commit(repo.tree(tip), [tip, commit], `Take in ${j.id} #${j.number}: it is in ${base}`);
        got.push(`#${j.number}`);
      }
      const bad = plain(last);
      return bad ? { got, ...bad } : { got };
    },
    // Takes the work of an issue out again: { conflicts } where later work changed the same lines.
    takeOut(n, why) {
      const mine = S.of(n);
      let at = tip;
      for (const j of [...mine].reverse()) {
        const t = repo.three(j.commit, at, j.onto);
        if (t.conflicts) return t;
        at = repo.commit(t.tree, [tip], `Take out ${j.id} #${n}: ${why}`);
      }
      tip = at;
      return { commit: tip };
    },
    // It needs no way to the base any more.
    settle(n, why) { tip = repo.commit(repo.tree(tip), [tip], `Take in #${n}: ${why}`); },
    // The own work of some issues, in the order it came in, on top of `onto`: { tree } or { conflicts, at }.
    on(onto, numbers) {
      let at = onto;
      for (const j of S.live().filter((x) => numbers.includes(x.number))) {
        const t = repo.three(j.onto, at, j.commit);
        if (t.conflicts) return { ...t, at: j };
        at = repo.commit(t.tree, [at], j.id);
      }
      return { tree: repo.tree(at) };
    },
    // The issues whose work must be in the base before that of `n` can go there: `needs`, those it names, and those whose lines it changes.
    // null where even all of them do not help: then it conflicts with the base itself.
    first(n, needs = []) {
      const all = S.live();
      const set = [...new Set(needs.filter((x) => x !== n && all.some((j) => j.number === x)))];
      for (;;) {
        const t = S.on(repo.tip(base), [...set, n]);
        if (!t.conflicts) return set.sort((a, b) => a - b);
        const next = all.slice(0, all.findIndex((j) => j.commit === t.at.commit)).reverse().find((j) => j.number !== n && !set.includes(j.number) && S.files(j).some((f) => t.conflicts.includes(f)));
        if (!next) return null;
        set.push(next.number);
      }
    },
    // The live work that came in before that of `n`, and the later work that changes the same files.
    before: (n) => { const all = S.live(); return [...new Set(all.slice(0, all.findIndex((j) => j.number === n)).map((j) => j.number))].filter((x) => x !== n); },
    after(n) {
      const all = S.live();
      const mine = all.filter((j) => j.number === n);
      const files = mine.flatMap(S.files);
      return mine.length ? [...new Set(all.slice(all.indexOf(mine[0])).filter((j) => j.number !== n && S.files(j).some((f) => files.includes(f))).map((j) => j.number))] : [];
    },
    // Whether a branch of `n` would bring the unmerged work of others along.
    carries: (n) => S.of(n).some((j) => !repo.holds(repo.tip(base), run(['merge-base', j.onto, j.work]))),
    // The own work of `n` alone, as one commit on the newest base: { commit } or { conflicts }.
    alone(n, id) {
      const mine = S.of(n);
      const from = repo.tip(base);
      const t = S.on(from, [n]);
      if (t.conflicts) return t;
      const work = mine[mine.length - 1].work;
      const authors = [...new Set(mine.flatMap((j) => repo.authors(j.onto, j.work)))].map((a) => `\nCo-authored-by: ${a}`).join('');
      return { commit: repo.commit(t.tree, [from], `${id}: its own work, from ${branch}\n\n${WORK}: ${work}${authors}`) };
    },
    // The commit of the branch that such a commit is from; '' for any other.
    workIn: (commit) => (commit ? run(['log', '-1', `--format=%(trailers:key=${WORK},valueonly)`, commit]).trim() : ''),
    // The start of a rework: the shared branch as it is, and on it the work that was taken out. '' where it no longer fits there.
    again(n, id) {
      if (S.of(n).length) return tip;
      const last = S.gone.filter((j) => j.number === n).pop();
      let at = tip;
      for (const j of S.gone.filter((x) => last && x.number === n && x.gone === last.gone)) {
        const t = repo.three(j.onto, at, j.commit);
        if (t.conflicts) return '';
        at = repo.commit(t.tree, [tip], `Take up ${id} #${n} again`);
      }
      return at;
    },
    push: () => repo.push(tip, branch),
  };
  return S;
}

// Does `work` on the newest shared branch and pushes it; somebody else's push in between starts it again.
async function change(S, work) {
  for (let i = 1; ; i += 1) {
    const began = await S.open();
    const was = S.tip;
    const got = await work(S);
    if (S.tip === was && !began) return got;
    try { await S.push(); return got; } catch (e) { if (i === 3 || !/rejected|failed to push/.test(e.message)) throw e; }
  }
}

module.exports = { shared, change, WORK };
