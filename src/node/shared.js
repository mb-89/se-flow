// The shared branch of provisional work (SPEC R5.z; the person, 22 Dec: "a provisional main, and then like a provisional dev, and then everyone
// goes on that ... and then we can later move stuff from there to our dev. Just make sure we're not blocking ourselves, or we're not
// having to redo stuff"). It holds the base and, on top, one merge commit for each hand-in; no push to it is forced. An issue's own
// work is what its merge commit changed there, so git can apply it elsewhere, or take it out, without the work it stands next to.
//
//   Provisional <ID> #<n>       an issue's work came in (src/provisional.js writes and reads its decisions)
//   Take out <ID> #<n>          it went out again, after a no, or for its rework, which comes in one commit with it
//   Take in <ID> #<n>           it needs no way into the base any more
//   Take up <ID> #<n> again     what went out comes back, as the start of its rework
//   Name <ID> #<n>: <commit>    a commit that somebody made by hand, with other words, is the work of this issue
//
// `repo` is the git of src/node/repository.js. Nothing here asks GitHub about an issue: src/node/provisional.js does. That nothing goes into the
// base without a yes does not hang on this file: src/node/covered.js looks at each change once more, by git alone.
'use strict';
const { TOOLS } = require('./repository.js');

const JOINED = /^Provisional (?:(\S+) )?#(\d+)/;
const OUT = /^Take out (?:\S+ )?#(\d+)/;
const IN = /^Take in (?:\S+ )?#(\d+)/;
const NAMED = /^Name (?:(\S+) )?#(\d+): ([0-9a-f]{40})/;
const NOTE = /^(?:Take up|Name) (?:\S+ )?#\d+/;
// In the commit that brings an issue's own work into the base: the commit of its branch that the work is from.
const WORK = 'Provisional-Work';

// Every commit of `tos` that `from` does not hold, oldest first, and by its hash. `inside`: the commits that one of them holds, with itself; `line`: those
// on its own line. `tool`: it has the name of the tool. On the shared branch that is the tool; on another one a worker's session may write under it too.
function commitsOf(run, from, tos) {
  const all = run(['log', '--topo-order', '--reverse', '--format=%H%x1f%P%x1f%ct%x1f%at%x1f%ce%x1f%B%x1e', ...tos, `^${from}`]).split('\x1e').map((x) => x.trim()).filter(Boolean)
    .map((x) => { const [commit, parents, time, written, who, message] = x.split('\x1f'); return { commit, parents: parents.split(' ').filter(Boolean), at: Number(time), written: Number(written), tool: TOOLS.includes(who), message: message || '', subject: (message || '').split('\n')[0] }; });
  const by = new Map(all.map((c) => [c.commit, c]));
  const inside = (commit) => { const seen = new Set(), next = [commit]; while (next.length) { const x = next.pop(); if (seen.has(x) || !by.has(x)) continue; seen.add(x); next.push(...by.get(x).parents); } return seen; };
  const line = (commit) => { const own = new Set(); for (let c = by.get(commit); c; c = by.get(c.parents[0])) own.add(c.commit); return own; };
  return { all, by, inside, line };
}
// The merge commits among them that brought the work of an issue in, by their words or by a commit that names them: { commit, onto, work, number, id, .. }.
// `line`: the shared branch's own line. `named`: when somebody gave it to an issue that its own words do not name.
function joinsOf({ all }, line) {
  const names = new Map(all.map((c) => [NAMED.exec(c.message), c.at]).filter(([m]) => m).map(([m, at]) => [m[3], { m, at }]));
  return all.flatMap((c) => {
    const [own, said] = [JOINED.exec(c.message), names.get(c.commit)];
    const m = said ? said.m : own;
    const [onto, work = c.commit] = c.parents;
    // Work that came in with no branch of its own is its commit, on the shared branch's own line.
    return m && (work !== c.commit || line.has(c.commit)) ? [{ ...c, onto, work, number: Number(m[2]), id: m[1] || m[2], named: said && !(own && own[2] === m[2]) ? said.at : 0 }] : [];
  });
}
// The issue whose work a commit of the shared branch takes out, 0 for none.
const outOf = (c) => Number((OUT.exec(c.message) || [])[1] || 0);

function shared(repo, { base, branch }) {
  const { run } = repo;
  let tip = '', top = '';
  // What git said of a commit stays true, so it is asked once.
  const said = new Map();
  const once = (key, ask) => { if (!said.has(key)) said.set(key, ask()); return said.get(key); };
  // The base as the last look found it.
  const main = () => top;
  // The work that went into the base alone, by the commits on the base's own line up to `to`.
  const moved = (to = main()) => once(`moved ${to}`, () => new Set(run(['log', '--first-parent', `--format=%(trailers:key=${WORK},valueonly)`, to]).split('\n').map((x) => x.trim()).filter(Boolean)));
  // The commits on the shared branch's own line.
  const line = () => once(`line ${main()}..${tip}`, () => new Set(run(['log', '--first-parent', '--format=%H', tip, `^${main()}`]).split('\n').filter(Boolean)));
  // Whether a merge commit is what git makes of its two sides. Else somebody solved it, or changed more in it, and only the commit itself shows that.
  const plain = (j) => (j.tool && line().has(j.commit)) || j.work === j.commit || once(`plain ${j.commit}`, () => { const m = repo.merge(j.onto, j.work, j.subject); return !!m.commit && repo.tree(m.commit) === repo.tree(j.commit); });
  // All that came in, up to `to`, oldest first. `out`: the commit that took it out, and `why`. `settled`: its issue is closed. `number` 0: no issue is named.
  const came = (to) => once(`${main()}..${to} on ${tip}`, () => {
    const c = commitsOf(run, main(), [to]);
    const joins = joinsOf(c, line());
    const is = new Map(joins.map((j) => [j.commit, j]));
    const list = [];
    for (const x of c.all) {
      const [onto, work = x.commit] = x.parents;
      const ends = OUT.exec(x.message) || IN.exec(x.message);
      const said = NAMED.exec(x.message);
      // Its issue is open again.
      if (said) for (const j of list) if (j.commit === said[3]) delete j.settled;
      if (is.has(x.commit)) list.push(is.get(x.commit));
      else if (ends) {
        const held = c.inside(x.commit);
        for (const j of list) if (j.number === Number(ends[1]) && held.has(j.commit) && !j.out && !j.settled) Object.assign(j, { [OUT.test(x.message) ? 'out' : 'settled']: x.commit, why: x.subject });
      }
      // A merge of the base, or of the shared branch into a copy of it, brings nothing of its own, but what somebody solved in it by hand.
      else if (line().has(x.commit) && !NOTE.test(x.message)) {
        const none = !c.by.has(work) || (work !== x.commit && joins.some((j) => !line().has(j.commit) && c.inside(work).has(j.commit)));
        if (!none || !plain({ ...x, onto, work })) list.push({ ...x, onto, work, number: 0, id: '', solved: none });
      }
    }
    return list.map((j) => ({ ...j, there: !j.solved && (!c.by.has(j.work) || moved().has(j.work)) }));
  });
  const keyOf = (j) => (j.number && !j.settled ? j.number : j.commit);

  const S = {
    base, branch, repo, plain,
    get tip() { return tip; },
    get main() { return top; },
    // The newest of both branches. A shared branch that is not there yet starts at the base. Where somebody took it away, the branches that were made
    // from it still hold it: it goes on from the newest commit of it that one of them has (`S.goesOn`, or '').
    look() {
      top = repo.tip(base);
      if (!top) throw new Error(`the repository has no branch ${base}; expected the integration branch runner_base; remedy: fix runner_base in the project's settings`);
      tip = repo.tip(branch);
      S.began = !tip;
      S.goesOn = '';
      if (tip) return false;
      const c = commitsOf(run, top, ['--remotes=origin']);
      const its = new Map(c.all.filter((x) => (JOINED.test(x.message) && x.parents.length > 1) || OUT.test(x.message) || IN.test(x.message)).map((x) => [x.commit, c.inside(x.commit).size]));
      S.goesOn = [...its.keys()].sort((a, b) => its.get(b) - its.get(a))[0] || '';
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
    // Where the own work of a commit starts: { from }: where it came in, with all of the base that it brought along. { conflicts, to }: the two conflict
    // in these files, so its merge solved the conflict of others too, and nobody can tell its own work from theirs.
    own: (j) => once(`own ${j.commit} ${main()}`, () => {
      let at = j.onto;
      // Where the base has the work itself by now, that is no base which it brought along.
      for (const b of j.work === j.commit ? [] : run(['merge-base', '--all', main(), j.work]).split('\n').filter((x) => x && x !== j.work)) {
        if (repo.holds(at, b)) continue;
        const m = repo.merge(at, b, `Take in ${base}`);
        if (m.conflicts) return { ...m, to: b };
        at = m.commit;
      }
      return { from: at };
    }),
    from: (j) => S.own(j).from || j.onto,
    files: (j) => once(`files ${S.from(j)} ${j.commit}`, () => run(['diff', '--name-only', '--no-renames', '-z', S.from(j), j.commit]).split('\0').filter(Boolean)),
    // The other issues whose work `work` holds, and `from` does not: with it, theirs would come along.
    foreign: (from, work, n) => [...new Set(came(work).filter((j) => j.number && j.number !== n && !j.out && !j.there && !repo.holds(from, j.work)).map((j) => j.number))],
    // Whether `work` holds more of the shared branch than the work of `n`: then only that branch can tell its own work from the rest.
    mixed: (work, n) => came(work).some((j) => j.number !== n),
    // The work of `n` on the shared branch that the commit `at` does not show: another commit of it, or one that somebody solved there by hand.
    unread: (n, at) => S.of(n).filter((j) => !repo.holds(at, j.work) || (!plain(j) && !repo.holds(at, j.commit))),
    // The branches whose own line made commits that `work` holds and nobody handed in: with it, unfinished work of others would come along.
    beside(work, own) {
      const mine = commitsOf(run, main(), [work]);
      const its = mine.line(work);
      const all = run(['log', '--first-parent', '--source', '--format=%H%x1f%S', '--remotes=origin/work', `^${main()}`, `^${tip}`]).split('\n').filter(Boolean).map((x) => x.split('\x1f'));
      const theirs = all.filter(([c]) => mine.by.has(c) && !its.has(c)).map(([, ref]) => ref.replace(/^(refs\/remotes\/)?origin\//, '')).filter((b) => b !== own);
      // What went into the base in another form is no unfinished work.
      return [...new Set(theirs)].filter((b) => { const m = repo.merge(main(), repo.tip(b), b); return !m.commit || repo.tree(m.commit) !== repo.tree(main()); });
    },
    // The own work of one commit on top of another, and out of it again: { tree } or { conflicts }.
    put: (at, j) => (S.own(j).from ? repo.three(S.from(j), at, j.commit) : S.own(j)),
    undo: (at, j, favour) => (S.own(j).from ? repo.three(j.commit, at, S.from(j), favour) : S.own(j)),
    // The own work of these commits on top of `onto`: { tree } or { conflicts, at }.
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
    // The work of an issue joins: { conflicts }, { others } whose work it would bring along, { missed }: work of its own that the shared
    // branch has and `work` does not, or { there }.
    join(n, work, message) {
      if (repo.holds(main(), work) || moved().has(work)) return { there: true };
      // What was settled when its issue was closed is its work again, now that it is open.
      for (const j of came(tip).filter((x) => x.number === n && x.settled && !x.out && !x.there)) S.name(n, j.id, j.commit);
      const mine = S.of(n);
      if (mine.some((j) => [j.work, j.commit].includes(work))) return { there: true };
      const others = S.foreign(tip, work, n);
      if (others.length) return { others };
      const missed = mine.filter((j) => !repo.holds(work, j.work));
      if (missed.length) return { missed };
      // What was taken out of this issue comes back first: git takes such work for merged, and would drop it.
      const old = mine.length || !S.outs(n).length ? [] : S.last(n);
      const back = old.length && repo.holds(work, old[old.length - 1].work) && !repo.holds(work, old[0].out) ? S.on(tip, old) : { commit: tip };
      if (back.conflicts) return back;
      const m = repo.merge(back.commit, work, message);
      if (m.conflicts) return m;
      // A rework comes in one commit with what was there, unless later work changed the same lines: then it goes on top.
      const was = tip;
      if (mine.length) S.takeOut(n, 'its rework comes');
      tip = repo.commit(repo.tree(m.commit), [tip, work], message);
      return { commit: tip, was };
    },
    // As it was before a join (`was`) that may not stay.
    back(was) { tip = was; },
    // The base, wherever it moved. The work of an issue that went there alone is here already: only its commit is noted.
    takeIn() {
      const got = [];
      const plain = (head) => {
        if (!head || repo.holds(tip, head)) return null;
        if (repo.holds(head, tip)) { tip = head; return null; }
        // Work that went out here and into the base with its branch comes back.
        const back = [...new Set(came(tip).filter((j) => j.out && repo.holds(head, j.work) && !S.of(j.number).length).map((j) => j.number))].flatMap(S.last).filter((j) => !repo.holds(head, j.out));
        const with_ = S.on(tip, back);
        const m = with_.conflicts ? with_ : repo.merge(with_.commit, head, `Take in ${base}`);
        // These files alone: whose work it was is no answer to what is tied to it (without).
        if (m.conflicts) return { conflicts: m.conflicts };
        tip = repo.commit(repo.tree(m.commit), [tip, head], `Take in ${base}`);
        got.push(base);
        return null;
      };
      const commits = run(['log', '--first-parent', '--reverse', `--format=%H%x1f%(trailers:key=${WORK},valueonly)%x1e`, main(), `^${tip}`]).split('\x1e').map((x) => x.trim()).filter(Boolean).map((x) => x.split('\x1f'));
      let last = '';
      for (const [commit, works = ''] of commits) {
        const mine = came(tip).filter((j) => j.number && !j.out && !j.settled && works.split('\n').some((w) => w.trim() === j.work));
        if (!mine.length) { last = commit; continue; }
        const bad = plain(last);
        if (bad) return { got, ...bad };
        last = '';
        for (const j of mine) { tip = repo.commit(repo.tree(tip), [tip, commit], `Take in ${j.id} #${j.number}: it is in ${base}`); got.push(`#${j.number}`); }
      }
      const bad = plain(last);
      return bad ? { got, ...bad } : { got };
    },
    // Takes the work of an issue out again: { conflicts } where later work changed the same lines. Where the base did, its lines stay.
    takeOut(n, why) {
      const mine = S.of(n);
      const later = [...S.live(), ...S.loose()].filter((j) => keyOf(j) !== n && !repo.holds(mine[0].commit, j.commit));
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
    // Takes it out in any case: what later changed the same lines goes out before it (`also`, by number).
    drop(n, why) {
      const was = tip, also = [];
      let got = S.takeOut(n, why);
      for (const x of got.conflicts ? S.after(n).reverse() : []) if (S.takeOut(x, `#${n} goes out, and it changed the same lines`).commit) also.push(x);
      if (also.length) got = S.takeOut(n, why);
      if (!got.conflicts) return { ...got, also };
      tip = was;
      return S.anew(n, why) || got;
    },
    // The branch without the work of `n`, put together once more from the base that it has and all that this one lacks: also what is in the newest base by
    // now. What no longer fits goes out with it, by its issue; null where that is the work of nobody, or in the base.
    anew(n, why) {
      const start = run(['merge-base', main(), tip]);
      const all = came(tip).filter((j) => !j.out && keyOf(j) !== n && !(j.there && (repo.holds(start, j.work) || moved(start).has(j.work))));
      const ids = new Map(came(tip).map((j) => [j.number, j.id]));
      for (const also = []; ;) {
        const t = S.on(start, all.filter((j) => !also.includes(keyOf(j))));
        if (!t.conflicts) {
          for (const x of also) tip = repo.commit(repo.tree(tip), [tip], `Take out ${ids.get(x)} #${x}: #${n} goes out, and it changed the same lines`);
          tip = repo.commit(t.tree, [tip], `Take out ${ids.get(n)} #${n}: ${why}`);
          return { commit: tip, also };
        }
        if (t.at.there || typeof keyOf(t.at) !== 'number') return null;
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
        const [live, loose] = [S.live(), S.loose()];
        const all = came(tip).filter((j) => live.includes(j) || loose.includes(j)).reverse();
        let at = tip;
        for (const j of all) {
          if (keys.includes(keyOf(j))) continue;
          // What a later merge solved there is no longer the work of this one alone.
          const solved = all.find((x) => all.indexOf(x) < all.indexOf(j) && (S.own(x).conflicts || []).some((f) => S.files(j).includes(f)));
          const u = solved ? { conflicts: S.own(solved).conflicts } : S.undo(at, j);
          if (u.conflicts) return { ...u, at: j };
          at = repo.commit(u.tree, [at], 'Without it');
        }
        return { tree: repo.tree(at) };
      } finally { tip = was; }
    },
    // What must be in the base before the work of `n` can go there: { issues, loose }. That is `needs`, the issues it names, those whose lines it
    // changes, and those whose lines it takes away: alone, such a removal would do nothing there, and be lost. `conflicts`: the files where it conflicts with the base itself.
    first(n, needs = []) {
      const loose = S.loose(), live = S.live();
      const all = came(tip).filter((j) => live.includes(j) || loose.includes(j));
      const mine = all.filter((j) => keyOf(j) === n);
      const set = new Set(needs.filter((x) => x !== n && all.some((j) => keyOf(j) === x)));
      const pick = (...keys) => all.filter((j) => keys.includes(keyOf(j)));
      // Whether the base gets the same with the work of `n` before that of these as after it.
      const apart = (keys) => {
        const [one, two] = [S.on(main(), pick(...set, ...keys, n)), S.on(main(), [...pick(...set, n), ...pick(...keys)])];
        return !one.conflicts && !two.conflicts && one.tree === two.tree;
      };
      const files = new Set(mine.flatMap(S.files));
      const before = mine.length ? all.slice(0, all.indexOf(mine[mine.length - 1])).reverse().filter((j) => keyOf(j) !== n) : [];
      let conflicts = null;
      for (;;) {
        const t = S.on(main(), pick(...set, n));
        const left = before.filter((j) => !set.has(keyOf(j)));
        // What conflicts with the base by itself says nothing of `n`.
        const near = t.conflicts ? [] : left.filter((j) => S.files(j).some((f) => files.has(f)) && !S.on(main(), pick(...set, keyOf(j))).conflicts);
        const next = t.conflicts ? left.find((j) => S.files(j).some((f) => t.conflicts.includes(f)))
          : near.length && !apart([...new Set(near.map(keyOf))]) && near.find((j) => !apart([keyOf(j)]));
        if (!next && t.conflicts) {
          // It does not fit there one after the other: then all that it is tied to, as they stand together on the shared branch.
          const tied = new Set([...set, n]);
          let u = S.without([...tied]);
          while (u.at) { tied.add(keyOf(u.at)); u = S.without([...tied]); }
          if (!u.conflicts) tied.forEach((k) => set.add(k));
          else if (keyOf(t.at) === n) conflicts = t.conflicts;
          set.delete(n);
        }
        if (!next) return { conflicts, issues: [...set].filter((x) => typeof x === 'number').sort((a, b) => a - b), loose: loose.filter((j) => set.has(keyOf(j))) };
        set.add(keyOf(next));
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
    // The own work of some issues alone, as one commit on the newest base: { commit, works } or { conflicts }. `heads`: the commits of their branches.
    alone(numbers, heads) {
      const mine = S.live().filter((j) => numbers.includes(j.number));
      const each = S.on(main(), mine);
      const t = each.conflicts ? S.without(numbers) : each;
      if (t.conflicts) return each;
      const works = [...new Set([...heads, ...mine.map((j) => j.work)])];
      const authors = [...new Set(mine.flatMap((j) => repo.authors(S.from(j), j.work)))].map((a) => `\nCo-authored-by: ${a}`).join('');
      const ids = [...new Set(mine.map((j) => j.id))].join(', ');
      return { commit: repo.commit(t.tree, [main()], `${ids}: ${numbers.length > 1 ? 'their' : 'its'} own work, from ${branch}\n${works.map((w) => `\n${WORK}: ${w}`).join('')}${authors}`), works };
    },
    // The commits of the branches that such a commit is from; [] for any other.
    worksIn: (commit) => (commit ? run(['log', '-1', `--format=%(trailers:key=${WORK},valueonly)`, commit]).split('\n').map((x) => x.trim()).filter(Boolean) : []),
    moved: (work) => moved().has(work),
    // The start of a rework: the shared branch as it is, and on it the work that was taken out. '' where it no longer fits there.
    again: (n) => (S.of(n).length || !S.outs(n).length ? tip : S.on(tip, S.last(n)).commit || ''),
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

module.exports = { shared, change, commitsOf, joinsOf, outOf, WORK };
