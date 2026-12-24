// The shared branch of provisional work (SPEC R5.z; the person, 22 Dec: "a provisional main, and then like a provisional dev, and then everyone
// goes on that ... and then we can later move stuff from there to our dev. Just make sure we're not blocking ourselves, or we're not
// having to redo stuff").
//
// One rule: it is one line of commits, and each commit on it is one change, its difference from the commit before. The change belongs to one thing, which
// its words name. Nobody looks below the line: how a worker came to a change (a squash, a rebase, a merge) says nothing of whose it is.
//
//   Provisional <ID> #<n>       the work of an issue (src/provisional.js writes and reads its decisions); the trailer WORK names the commit of its branch
//   Take out <ID> #<n>          it went out again, after a no
//   Take in <ID> #<n>           it needs no way into the base any more
//   Take in <base>              the base came in: this one has two parents
//   Name <ID> #<n>: <commit>    a commit that somebody made by hand, with other words, is the work of this issue
//
// The tool's own commits of work have no parent in a branch of a worker. So git never takes work for merged that went out again. A merge by hand is a change like every other.
// `repo` is the git of src/node/repository.js. Nothing here asks GitHub about an issue: src/node/provisional.js does.
'use strict';
const { between, uncovered } = require('./covered.js');

const JOINED = /^Provisional (?:(\S+) )?#(\d+)/;
const OUT = /^Take out (?:\S+ )?#(\d+)/;
const IN = /^Take in (?:\S+ )?#(\d+)/;
const NAMED = /^Name (?:(\S+) )?#(\d+): ([0-9a-f]{40})/;
// In a commit with the work of an issue, here and in the base: the commit of its branch that the work is from.
const WORK = 'Provisional-Work';

function shared(repo, { base, branch }) {
  const { run } = repo;
  // Whether the tool wrote a commit: the words alone may be a worker's.
  const ours = (subject, trailer) => OUT.test(subject) || IN.test(subject) || NAMED.test(subject) || subject === `Take in ${base}` || (JOINED.test(subject) && !!trailer);
  let tip = '', top = '';
  // What git said of a commit stays true, so it is asked once.
  const said = new Map();
  const once = (key, ask) => { if (!said.has(key)) said.set(key, ask()); return said.get(key); };
  // The base as the last look found it.
  const main = () => top;
  const worksOf = (text) => text.split('\n').map((x) => x.trim()).filter(Boolean);
  // The work that went into the base alone, by the commits on the base's own line up to `to`.
  const moved = (to = main()) => once(`moved ${to}`, () => new Set(worksOf(run(['log', '--first-parent', `--format=%(trailers:key=${WORK},valueonly)`, to]))));
  const holds = (commit, inside) => once(`${commit} holds ${inside}`, () => repo.holds(commit, inside));
  // The line from `from` to `to`, oldest first: { commit, onto, side, at, message, subject, work, id, number }. `number` 0: its words name no issue.
  // A pull by hand writes it as the side of a merge: then that merge is no change of its own, and the line goes on in its side.
  const line = (from, to) => once(`line ${from}..${to}`, () => {
    const all = read(from, to), i = all.findLastIndex((x) => x.side && !holds(main(), x.side) && read(x.onto, x.side).some((y) => ours(y.subject, y.tool)));
    if (i < 0) return all;
    const { onto, side } = all[i], old = line(from, side), by = read(run(['merge-base', side, onto]), onto).filter((x) => !old.some((y) => y.commit === x.commit));
    return [...old, ...by, ...all.slice(i + 1)];
  });
  const read = (from, to) => once(`read ${from}..${to}`, () => run(['log', '--first-parent', '--reverse', `--format=%H%x1f%P%x1f%ct%x1f%(trailers:key=${WORK},valueonly)%x1f%B%x1e`, to, `^${from}`]).split('\x1e').map((x) => x.trim()).filter(Boolean).map((x) => {
    const [commit, parents, at, trailer, message = ''] = x.split('\x1f'), [onto, side = ''] = parents.split(' '), m = JOINED.exec(message);
    return { commit, onto, side, at: Number(at), message, subject: message.split('\n')[0], work: worksOf(trailer)[0] || side || commit, tool: !!worksOf(trailer).length, id: m ? m[1] || m[2] : '', number: m ? Number(m[2]) : 0 };
  }));
  // Where the change of a commit starts: at the commit before it, with all of the base that it brought along. Where the two conflict, nobody can tell them apart.
  // Where two histories part; [] too where the branch of a commit is gone, and git with it.
  const parts = (a, b) => once(`${a} meets ${b}`, () => { try { return run(['merge-base', '--all', a, b]).split('\n').filter(Boolean); } catch (e) { if (e.fault) throw e; return []; } });
  const brought = (j) => (!j.tool && j.side && holds(main(), j.side) ? [j.side] : j.side || j.tool ? parts(main(), j.work).filter((x) => x !== j.work && !holds(j.onto, x)) : []);
  const from = (j) => once(`from ${j.commit} ${main()}`, () => {
    let at = j.onto;
    for (const b of brought(j)) {
      const m = repo.merge(at, b, `Take in ${base}`);
      if (m.conflicts) return '';
      at = m.commit;
    }
    return at;
  });
  // All work that came in up to `to`, oldest first. `out`: the commit that took it out, and `why`. `settled`: its issue is closed. `there`: the base has it.
  // `solved`: the base came in with it, and somebody solved something in it by hand.
  const came = (to) => once(`came ${main()}..${to}`, () => {
    const list = [];
    for (const x of line(main(), to)) {
      const ends = OUT.exec(x.message) || IN.exec(x.message), named = NAMED.exec(x.message);
      if (named) for (const j of list) if (j.commit === named[3]) { delete j.settled; if (j.number !== Number(named[2])) Object.assign(j, { number: Number(named[2]), id: named[1] || named[2] }); }
      if (ends) for (const j of list) if (j.number === Number(ends[1]) && !j.out && !j.settled) Object.assign(j, { [OUT.test(x.message) ? 'out' : 'settled']: x.commit, why: x.subject });
      if (ends || named || /^Take up /.test(x.message)) continue;
      const solved = !x.number && !!x.side && holds(main(), x.side);
      // The base as git takes it in brings nothing of its own.
      if (!solved || repo.tree(from(x)) !== repo.tree(x.commit)) list.push({ ...x, solved });
    }
    return list.map((j) => ({ ...j, there: !j.solved && (parts(main(), j.work).includes(j.work) || moved().has(j.work)) }));
  });
  // The commits of the branch of `n` whose work is there, for git: it sees one change of the line, and not that the branch holds it.
  const worksOn = (n, work) => [...new Set(S.of(n).filter((j) => !work || !holds(work, j.commit)).map((j) => j.work))].filter((w) => repo.at(w));
  const keyOf = (j) => (j.number && !j.settled ? j.number : j.commit);

  const S = {
    base, branch, repo, keyOf,
    get tip() { return tip; },
    get main() { return top; },
    // The newest of both branches. A shared branch that is not there yet starts at the base. Where somebody took it away, the branches that were made
    // from it still hold it: it goes on from the newest commit of it that one of them has (`S.goesOn`, or '').
    look() {
      top = repo.tip(base);
      if (!top) throw new Error(`the repository has no branch ${base}; expected the base branch that runner_base names; remedy: fix runner_base in the project's settings`);
      tip = repo.tip(branch);
      S.began = !tip;
      S.goesOn = '';
      if (tip) return false;
      const own = run(['log', '--topo-order', `--format=%H%x1f%s%x1f%(trailers:key=${WORK},valueonly,separator=%x20)`, '--remotes=origin', `^${top}`]).split('\n').map((x) => x.split('\x1f')).filter(([, s, w]) => s && ours(s, w)).map(([c]) => c);
      S.goesOn = own.filter((c) => !own.some((x) => x !== c && holds(x, c))).sort((a, b) => line(top, b).length - line(top, a).length)[0] || '';
      tip = S.goesOn || top;
      return true;
    },
    async open() { await repo.fetch(); return S.look(); },
    // What is there and not in the base, oldest first. `loose`: the part of it that no open issue answers for.
    live: () => came(tip).filter((j) => j.number && !j.out && !j.settled && !j.there),
    loose: () => once(`loose ${main()}..${tip}`, () => came(tip).filter((j) => !j.out && !j.there && (!j.number || j.settled) && S.files(j).length
      && !(j.solved && !run(['diff', '--name-only', '--no-renames', main(), tip, '--', ...S.files(j).map((f) => `:(literal)${f}`)]))
      && !(j.settled && [S.on(main(), [j])].some((t) => t.conflicts || t.tree === repo.tree(main()))))),
    outs: (n) => came(tip).filter((j) => j.number === n && j.out),
    of: (n) => S.live().filter((j) => j.number === n),
    // The change of a commit, as [from, to]: what the person reads, and what may go into the base.
    change: (j) => [from(j) || j.onto, j.commit],
    files: (j) => once(`files ${S.change(j)}`, () => run(['diff', '--name-only', '--no-renames', '-z', ...S.change(j)]).split('\0').filter(Boolean)),
    // What the last look counts of it. `hidden`: what its branch does too, and others here had done before: alone, it would lack that.
    part: (j) => once(`part ${j.commit} ${main()}`, () => {
      const map = between(repo, j.onto, j.commit), bases = brought(j);
      // The base that it brought along is not its own; and where the two had done the same already, it did that once.
      for (const b of bases) {
        const at = run(['merge-base', j.onto, b]), here = between(repo, at, j.onto);
        for (const [key, n] of between(repo, at, b)) {
          const left = (map.get(key) || 0) - n, same = Math.max(0, Math.min((here.get(key) || 0) * Math.sign(n), Math.abs(n)));
          map.set(key, left * n < 0 ? -Math.sign(n) * Math.max(0, Math.abs(left) - same) : left);
        }
      }
      const [first, ...more] = j.work === j.commit || !S.own(j) ? [] : parts(j.onto, j.work).map((b) => between(repo, b, j.work));
      return { start: bases[0] || j.onto, map, hidden: new Map([...first || []].filter(([key, n]) => n && (map.get(key) || 0) * n <= 0 && more.every((m) => (m.get(key) || 0) * n > 0))) };
    }),
    // Where from..tip is not what these issues did, and commits without one: src/node/covered.js. `of`: who else here did it.
    beyond(from, end, keys) {
      const [mine, rest] = [true, false].map((x) => came(tip).filter((j) => (S.live().includes(j) || S.loose().includes(j)) && keys.includes(keyOf(j)) === x));
      return uncovered(repo, { from, tip: end, parts: mine.map(S.part), others: rest.reverse().map((j) => ({ key: keyOf(j), map: S.part(j).map })) });
    },
    // The issues whose work went out, and that stands in the change of `n` again, whole.
    returned(n) {
      const words = (j) => [...S.part(j).map].filter(([key, x]) => x > 0 && /\0 .*\w/.test(key)).map(([key]) => key);
      const mine = new Set(S.of(n).flatMap(words));
      return [...new Set(came(tip).filter((j) => j.out && j.number !== n && !S.of(j.number).length).filter((j) => { const all = words(j); return all.length && all.every((k) => mine.has(k)); }).map((j) => j.number))];
    },
    // Whether `work` stands on the shared branch: then only that branch can tell its own change from the rest.
    stands: (work) => !!work && (parts(work, tip).some((x) => !holds(main(), x)) || run(['log', `--format=%s%x1f%(trailers:key=${WORK},valueonly,separator=%x20)`, work, `^${main()}`]).split('\n').some((l) => ours(...l.split('\x1f')))),
    // The work of `n` there that came after the one that `at` names, or all of it where none does.
    unread: (n, at) => { const all = S.of(n); return all.slice(all.findLastIndex((j) => at === j.commit || (S.own(j) && at === j.work) || holds(at, j.commit) || (S.own(j) && holds(at, j.work))) + 1); },
    // Whether the change is what its branch says. A merge by hand may hold more than git makes of the two.
    own: (j) => j.tool || j.work === j.commit || once(`own ${j.commit}`, () => { const m = repo.merge(j.onto, j.work, j.subject); return !!m.commit && repo.tree(m.commit) === repo.tree(j.commit); }),
    // Whether the commit `at` is what is there of `n`.
    is: (n, at) => S.of(n).some((j) => at === j.commit || (at === j.work && S.own(j))),
    // Whether the shared branch has all of `n` that this commit has.
    has: (n, work) => came(tip).filter((j) => j.number === n).some((j) => [j.work, j.commit].includes(work) || holds(j.commit, work) || holds(j.work, work)),
    // The branches with commits that `work` holds too and that never came to the shared branch: only what is handed in is built on.
    strangers(work, own) {
      const handed = [...came(tip).filter((j) => !j.out).map((j) => j.work), ...moved()].filter((w) => repo.at(w));
      return run(['for-each-ref', '--format=%(refname:lstrip=3)', 'refs/remotes/origin/work']).split('\n').filter((b) => b && b !== own)
      .filter((b) => parts(work, repo.tip(b)).some((x) => ![tip, main(), ...handed].some((y) => holds(y, x))));
    },
    // The change of one commit on top of another, and out of it again: { tree } or { conflicts }.
    put: (at, j) => repo.three(S.change(j)[0], at, j.commit),
    undo: (at, j, favour) => (from(j) ? repo.three(j.commit, at, from(j), favour) : { conflicts: S.files(j) }),
    // The changes of these commits on top of `onto`: { tree, commit } or { conflicts, at }.
    on(onto, joins) {
      let at = onto;
      for (const j of joins) {
        const t = once(`${j.commit} on ${at} ${main()}`, () => {
          const got = S.put(at, j);
          return got.conflicts ? { ...got, at: j } : { commit: repo.commit(got.tree, [at], `Take up ${j.id} #${j.number} again`) };
        });
        if (t.conflicts) return t;
        at = t.commit;
      }
      return { tree: repo.tree(at), commit: at };
    },
    // What was taken out last of an issue.
    last: (n) => { const all = S.outs(n), end = all[all.length - 1]; return all.filter((j) => j.out === end.out); },
    // The work of an issue joins as one change: { commit }, { there }, { conflicts }, or { missed }: commits by hand with work of it that `work` does not hold.
    join(n, work, message) {
      if (holds(main(), work) || moved().has(work)) return { there: true };
      // What was settled when its issue was closed is its work again, now that it is open.
      for (const j of came(tip).filter((x) => x.number === n && x.settled && !x.out && !x.there)) S.name(n, j.id, j.commit);
      const mine = S.of(n);
      if (mine.some((j) => [j.work, j.commit].includes(work))) return { there: true };
      const missed = mine.filter((j) => !j.tool && !holds(work, j.work));
      if (missed.length) return { missed };
      // What was taken out and that the branch still has as if it were there comes back first; and git hears which commits of the branch are in already.
      const old = mine.length || !S.outs(n).length ? [] : S.last(n);
      const back = old.some((j) => holds(work, j.commit)) && !holds(work, old[0].out) ? S.on(tip, old) : { commit: tip };
      if (back.conflicts) return back;
      const m = repo.merge(repo.commit(repo.tree(back.commit), [back.commit, ...worksOn(n, work)], message), work, message);
      if (m.conflicts) return m;
      // A rework goes on top of what is there: the change of the issue is the sum of its commits.
      // Where its worker solved a conflict with the base, the base comes in with it.
      tip = repo.commit(repo.tree(m.commit), [tip, ...parts(main(), work).filter((x) => !holds(tip, x))], `${message}\n\n${WORK}: ${work}${repo.authors(tip, work).map((a) => `\nCo-authored-by: ${a}`).join('')}`);
      return { commit: tip };
    },
    // The base, wherever it moved. The work of an issue that went there is here already: only its commit is noted.
    takeIn() {
      const got = [];
      const plain = (head) => {
        if (!head || holds(tip, head)) return null;
        if (holds(head, tip)) { tip = head; return null; }
        const m = repo.merge(tip, head, `Take in ${base}`);
        if (m.conflicts) return { conflicts: m.conflicts };
        tip = m.commit;
        got.push(base);
        return null;
      };
      let last = '';
      for (const c of line(tip, main())) {
        const works = S.worksIn(c.commit);
        const all = came(tip).filter((j) => j.number && !j.out && !j.settled), of = (n) => all.filter((j) => j.number === n);
        const held = all.filter((j) => works.includes(j.work) || (c.side && holds(c.side, j.work) && !holds(c.onto, j.work)));
        const same = held.filter((j) => works.includes(j.work) || repo.onlyBase(c.side, j.work, main())).map((j) => j.number);
        const mine = all.filter((j) => same.includes(j.number));
        // It went there as another version than the one that is here: that one goes out, and the base brings the other.
        for (const n of new Set(held.map((j) => j.number))) if (!same.includes(n)) S.takeOut(n, `another version of it is in ${base}`, of(n));
        if (!mine.length) { last = c.commit; continue; }
        const bad = plain(last);
        if (bad) return { got, ...bad };
        last = '';
        for (const j of mine) { tip = repo.commit(repo.tree(tip), [tip, c.commit], `Take in ${j.id} #${j.number}: it is in ${base}`); got.push(`#${j.number}`); }
      }
      const bad = plain(last);
      return bad ? { got, ...bad } : { got };
    },
    // Takes the work of an issue out again: { conflicts } where later work changed the same lines. Where the base did, its lines stay.
    takeOut(n, why, mine = S.of(n)) {
      const all = [...S.live(), ...S.loose()], place = (j) => came(tip).findIndex((x) => x.commit === j.commit);
      const later = all.filter((j) => keyOf(j) !== n && place(j) > place(mine[0]));
      let at = tip;
      for (const j of [...mine].reverse()) {
        const clean = S.undo(at, j);
        const t = clean.conflicts && !later.some((x) => S.files(x).some((f) => clean.conflicts.includes(f))) ? S.undo(at, j, 'ours') : clean;
        if (t.conflicts) return t;
        at = repo.commit(t.tree, [tip], `Take out ${j.id} #${n}: ${why}`);
      }
      tip = at;
      return { commit: tip };
    },
    // Takes it out in any case: the branch is put together once more from the base that it has and all other work on it. What no longer fits goes out with
    // it (`also`, by number); { conflicts } where that is the work of nobody, or in the base.
    drop(n, why) {
      const got = S.takeOut(n, why);
      if (!got.conflicts) return { ...got, also: [] };
      const start = run(['merge-base', main(), tip]);
      const all = came(tip).filter((j) => !j.out && keyOf(j) !== n && !(j.there && (holds(start, j.work) || moved(start).has(j.work))));
      const ids = new Map(came(tip).map((j) => [j.number, j.id]));
      for (const also = []; ;) {
        const t = S.on(start, all.filter((j) => !also.includes(keyOf(j))));
        if (!t.conflicts) {
          for (const x of also) tip = repo.commit(repo.tree(tip), [tip], `Take out ${ids.get(x)} #${x}: #${n} goes out, and it changed the same lines`);
          tip = repo.commit(t.tree, [tip], `Take out ${ids.get(n)} #${n}: ${why}`);
          return { commit: tip, also };
        }
        if (t.at.there || typeof keyOf(t.at) !== 'number') return got;
        also.push(keyOf(t.at));
      }
    },
    // It needs no way to the base any more.
    settle(n, why) { tip = repo.commit(repo.tree(tip), [tip], `Take in #${n}: ${why}`); },
    name(n, id, commit) { tip = repo.commit(repo.tree(tip), [tip], `Name ${id} #${n}: ${commit}`); },
    // The shared branch with the newest base, and without the work of all others: { tree } or { conflicts, at }. So work goes to the base whose
    // conflict with it a later issue solved.
    without(keys) {
      const was = tip;
      try {
        const t = S.takeIn();
        if (t.conflicts) return t;
        let at = tip;
        for (const j of [...came(tip)].reverse().filter((x) => (S.live().includes(x) || S.loose().includes(x)) && !keys.includes(keyOf(x)))) {
          const u = S.undo(at, j);
          if (u.conflicts) return { ...u, at: j };
          at = repo.commit(u.tree, [at], 'Without it');
        }
        return { tree: repo.tree(at) };
      } finally { tip = was; }
    },
    // The changes of these issues, and of these commits without one, on the newest base: { tree } or { conflicts }.
    together(keys) {
      const all = came(tip), each = S.on(main(), all.filter((j) => (S.live().includes(j) || S.loose().includes(j)) && keys.includes(keyOf(j))));
      const t = each.conflicts ? S.without(keys) : each;
      return t.conflicts ? { ...each, tied: t.at } : t;
    },
    // What must be in the base before the work of `n` can go there: { issues, loose }. That is `needs`, the issues it names, and those that it stands on: without
    // them it conflicts, or does not do all that was read. `conflicts`: the files where it conflicts with the base itself.
    first(n, needs = []) {
      const all = came(tip).filter((j) => S.live().includes(j) || S.loose().includes(j));
      const keys = new Set([n, ...needs.filter((x) => all.some((j) => keyOf(j) === x))]);
      for (;;) {
        const rest = all.filter((j) => !keys.has(keyOf(j))).reverse();
        const t = S.together([...keys]);
        const near = t.conflicts && rest.find((j) => j === t.tied || S.files(j).some((f) => t.conflicts.includes(f)));
        const next = t.conflicts ? near && keyOf(near) : (S.beyond(main(), t.commit || t.tree, [...keys]).find((x) => x.by) || {}).by;
        if (!next) return { conflicts: t.conflicts || null, issues: [...keys].filter((x) => typeof x === 'number' && x !== n && all.some((j) => keyOf(j) === x)).sort((a, b) => a - b), loose: all.filter((j) => typeof keyOf(j) !== 'number' && keys.has(keyOf(j))) };
        keys.add(next);
      }
    },
    // The live work that came in before that of `n`, and the later work that changes the same files.
    before: (n) => { const all = S.live(); return [...new Set(all.slice(0, all.findIndex((j) => j.number === n)).map((j) => j.number))].filter((x) => x !== n); },
    after(n) {
      const all = S.live(), mine = all.filter((j) => j.number === n), files = mine.flatMap(S.files);
      return mine.length ? [...new Set(all.slice(all.indexOf(mine[0])).filter((j) => j.number !== n && S.files(j).some((f) => files.includes(f))).map((j) => j.number))] : [];
    },
    // The work of some issues alone, as one commit on the newest base: { commit, works } or { conflicts }. `heads`: the commits of their branches.
    alone(numbers, heads) {
      const mine = S.live().filter((j) => numbers.includes(j.number)), t = S.together(numbers);
      if (t.conflicts) return t;
      const works = [...new Set([...heads, ...mine.map((j) => j.work)])];
      const authors = [...new Set(mine.flatMap((j) => repo.authors(j.onto, j.commit)))].map((a) => `\nCo-authored-by: ${a}`).join('');
      const ids = [...new Set(mine.map((j) => j.id))].join(', ');
      return { commit: repo.commit(t.tree, [main()], `${ids}: ${numbers.length > 1 ? 'their' : 'its'} own work, from ${branch}\n${works.map((w) => `\n${WORK}: ${w}`).join('')}${authors}`), works };
    },
    // The commits of the branches that such a commit is from; [] for any other.
    worksIn: (commit) => (commit ? once(`works in ${commit}`, () => worksOf(run(['log', '-1', `--format=%(trailers:key=${WORK},valueonly)`, commit]))) : []),
    moved: (work) => moved().has(work),
    // The start of a rework: the shared branch as it is, and on it the work that was taken out. '' where it no longer fits there.
    again(n) {
      const works = worksOn(n);
      if (works.length) return repo.commit(repo.tree(tip), [tip, ...works], `Take up #${n} again`);
      return S.outs(n).length && !S.of(n).length ? S.on(tip, S.last(n)).commit || '' : tip;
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
