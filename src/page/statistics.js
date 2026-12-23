// The tab Statistics (SPEC R5.e): the burn-down, the lines of code and the tests of a repository over time (src/statistics.js). It
// asks GitHub only when the person clicks Update, and keeps the last numbers on the device.
//
// A click asks GraphQL for what the charts need and nothing else: of the issues the times (later only of those that changed, for some days);
// the commits of the main branch back to the last known one; for the last commit of each new day the folders that no other day and no
// click before had, each file with its number of lines; and the texts of the tests of the newest day that were not counted yet, for only a
// text tells how many tests it has. Only numbers are kept. GraphQL answers many objects at once, in ten seconds or not at all, and at times in
// part: what does not come is asked again in smaller parts.
'use strict';
const N = require('../statistics.js');
const STORE = require('./store.js');
const { chart } = require('./chart.js');
const { PACKAGE } = require('./labels.js');

const SHAPE = 5;                  // of what is kept
const ANEW_MS = 3 * 86400000;     // after so long the issues are read as a whole again
const WAIT_MS = 60000;            // for one answer
const DAYS = 40;                  // the most days that one click counts
const PAGES = 200;                // the most pages of 100 commits
const AT_ONCE = { folders: 60, texts: 100 }; // the most objects of one question
const CALLS = 400;                // the most questions of one click
const BYTES = 1500000;            // the most text of one question
const SINGLE = 50;                // the most texts that one click asks one by one: the calls of the hour are for the polls and the answers too
// A question that was too much for GitHub, whichever way it says so.
const tooMuch = (e) => [500, 502, 503, 504].includes(e.status) || /RESOURCE_LIMITS|NODE_LIMIT|timed? ?out|something went wrong|too (large|complex|many)/i.test(`${e.type || ''} ${e.message}`);
const refusal = (list) => { const [e] = list; const type = e.type || (e.extensions || {}).code || ''; return Object.assign(new Error(e.message || type || 'an error without a word'), { type, status: { NOT_FOUND: 404, FORBIDDEN: 403, INSUFFICIENT_SCOPES: 403, RATE_LIMITED: 429 }[type] || 200 }); };

// p: { $, el, gh, repoPath, nextLink, repos() }
function statistics(p) {
  const { $, el, gh } = p;
  const root = $('#statistics');
  const db = STORE.open('se-flow-statistics');
  const button = el('button', { type: 'button', 'data-act': 'update-statistics', text: 'Update' });
  const when = el('span', { class: 'when', role: 'status' });
  const names = el('div', { class: 'names', role: 'group', 'aria-label': 'Repository' });
  const charts = el('div', { class: 'charts' });
  root.append(names, el('p', { class: 'bar' }, when, button), charts);
  const kept = new Map();         // repository -> what is saved of it, or null
  const failed = new Map();       // repository -> why its last update did not end
  let repo = '', going = null, figures = [], times = 0, drawn = '';
  const keyOf = (r) => r.toLowerCase();

  async function load(r) {
    if (kept.has(keyOf(r))) return;
    let was = null;
    try { was = await db.stateDo('readonly', (st) => st.get(keyOf(r))); } catch (e) { /* no saved numbers */ }
    if (!kept.has(keyOf(r))) kept.set(keyOf(r), was && was.shape === SHAPE ? was : null);
  }

  // ---------- The read ----------
  async function read(r, was) {
    const said = going;
    const ask = async (path, o) => {
      if (said.done >= CALLS) throw new Error(`this click asked ${CALLS} questions, and there are more`);
      let timer = null;
      const late = new Promise((ok, no) => { timer = setTimeout(() => no(new Error('GitHub gave no answer in a minute')), WAIT_MS); });
      try { return await Promise.race([gh(path, o), late]); } finally { clearTimeout(timer); said.done += 1; tell(); }
    };
    const more = (n) => { said.all += n; tell(); };
    const at = p.repoPath(r), [owner, name] = r.split('/').map((x) => JSON.stringify(x));
    // One question: the answer's repository, with null for each object that did not come, and {} for one of another kind.
    const graph = async (what, inner, whole) => {
      const good = (x) => { if (!(x && x.data && x.data.repository)) throw refusal((x && x.errors) || [{ message: 'an answer without data' }]); };
      try { const x = (await ask('/graphql', { method: 'POST', body: { query: `query{repository(owner:${owner},name:${name}){${inner}}}` }, any: true, of: r, good })).data; if (whole && x.errors) throw refusal(x.errors); return x.data.repository; } catch (e) { e.message = `GraphQL, ${what}: ${e.message}`; throw e; }
    };
    // A list by its pages: inner(the arguments) is the question, listOf(repository) its list or null for none. take(nodes, all) says true when it has enough.
    const list = async (what, inner, listOf, take) => {
      for (let after = '', n = 0, first = 100; n < PAGES; n += 1) {
        more(1);
        let x;
        try { x = listOf(await graph(what, inner(`first:${first}${after && `,after:${JSON.stringify(after)}`}`), true)); } catch (e) { if (!tooMuch(e) || first < 20) throw e; first = Math.floor(first / 2); continue; }
        if (x && (x.nodes || [null]).includes(null)) throw new Error(`GraphQL, ${what}: one came empty`);
        if (!x || take(x.nodes) || !x.pageInfo.hasNextPage) return;
        after = x.pageInfo.endCursor;
      }
    };

    // The issues: those of the flow, or, since the last click, each that changed, for one may have lost its label.
    const fresh = !was || !was.since || Date.now() - was.anew > ANEW_MS;
    const start = () => ({ issues: fresh ? {} : { ...was.issues }, since: fresh ? '' : was.since });
    const flow = JSON.stringify(PACKAGE);
    const byGraph = async () => {
      const out = start();
      let since = '';
      await list('the issues', (args) => `${since ? '' : 'last:issues(first:1,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{updatedAt}} '}issues(${args},orderBy:{field:CREATED_AT,direction:ASC},filterBy:{${fresh ? `labels:[${flow}]` : `since:${JSON.stringify(out.since)}`}}){pageInfo{hasNextPage endCursor} nodes{number createdAt closedAt stateReason${fresh ? '' : ' labels(first:50){nodes{name}}'}}}`,
        (x) => { if (x.last) since = ((x.last.nodes || [])[0] || {}).updatedAt || out.since; return x.issues; },
        (nodes) => { for (const i of nodes) if (fresh || ((i.labels || {}).nodes || []).some((l) => l && l.name === PACKAGE)) out.issues[i.number] = N.issueOf(i.createdAt, i.closedAt, i.stateReason); else delete out.issues[i.number]; });
      return { ...out, since };
    };
    const byRest = async () => {
      const out = start();
      for (let path = at + '/issues?state=all&sort=created&direction=asc&per_page=100' + (fresh ? '&labels=' + encodeURIComponent(PACKAGE) : '&since=' + encodeURIComponent(out.since)); path;) {
        more(1);
        const a = await ask(path);
        for (const i of a.data) {
          if (!i.pull_request && i.labels.some((l) => (l.name || l) === PACKAGE)) out.issues[i.number] = N.issueOf(i.created_at, i.closed_at, i.state_reason); else delete out.issues[i.number];
          if (i.updated_at > out.since) out.since = i.updated_at;
        }
        path = p.nextLink(a.link);
      }
      return out;
    };
    // Nobody has seen GraphQL give the issues to this page: until then REST, which sends them whole, stands behind it.
    let long = null;
    const got = await byGraph().catch((e) => { long = e; return byRest(); });
    const now = { shape: SHAPE, at: Date.now(), ...got, anew: fresh ? Date.now() : was.anew };
    // The lines and the tests need more of GitHub than the issues: without them the burn-down stands alone. What was counted stays counted.
    const code = { points: [], folders: {}, tests: {}, last: undefined, extra: null };
    if (was) for (const k of Object.keys(code)) code[k] = was[k];
    code.tests = { ...code.tests };
    try { await count(code, { ask, more, graph, list, at }); } catch (e) { return { ...now, ...code, ends: true, why: ['Lines and tests not updated', e] }; }
    return { ...now, ...code, ...(long && { why: ['Issues read whole', long] }) };
  }

  // Counts the days after code.last into `code`.
  async function count(code, { ask, more, graph, list, at }) {
    // Asks for each of these objects, as many at once as come back. take(object, of) gets each, and says false where it is not whole; the
    // ones that do not come alone either are the answer.
    const objects = async (what, wanted, most, fields, weigh, take) => {
      const lost = [], failed = new Set();
      let rest = wanted, size = most, alone = 0; // lost.why: what GitHub said last
      for (let asked = 0; rest.length;) {
        let n = 1;
        for (let sum = weigh(rest[0]); n < Math.min(size, rest.length) && (sum += weigh(rest[n])) <= BYTES;) n += 1;
        const part = rest.slice(0, n);
        const left = Math.ceil((rest.length - n) / n);
        if (left + 1 > asked) { more(left + 1 - asked); asked = left + 1; }
        asked -= 1;
        let got = {};
        try { got = await graph(what, part.map((x, i) => `o${i}:object(oid:"${x.sha}"){${fields}}`).join(' ')); } catch (e) { if (!tooMuch(e) || alone > 3) throw e; lost.why = e; }
        const missing = part.filter((x, i) => { const o = got[`o${i}`]; return !Object.keys(o || {}).length || take(o, x) === false; });
        // One by one, and still none comes: then GitHub is down, and the question is not too big.
        alone = missing.length && n === 1 ? alone + 1 : 0;
        if (alone) lost.push(...missing);
        rest = (n === 1 ? [] : missing).concat(rest.slice(n));
        if (lost.length >= SINGLE) { lost.push(...rest); return lost; }
        const half = Math.max(1, Math.floor(n / 2));
        // A size that failed twice is not tried again.
        if (missing.length && failed.has(n)) most = half;
        if (missing.length) failed.add(n);
        size = missing.length ? half : Math.min(most, size * 2);
      }
      return lost;
    };

    // The commits.
    const commits = [];
    let way = { way: [], met: false, whole: true };
    await list('the commits', (args) => `defaultBranchRef{target{... on Commit{history(${args}){pageInfo{hasNextPage endCursor} nodes{oid committedDate parents(first:1){nodes{oid}}}}}}}`, (x) => {
      if (!x.defaultBranchRef) return null;
      const h = (x.defaultBranchRef.target || {}).history;
      if (!h) throw new Error('GraphQL, the commits: the main branch came without its history');
      return h;
    }, (nodes) => {
      commits.push(...nodes.map((c) => ({ sha: c.oid, date: c.committedDate, parent: (c.parents.nodes[0] || {}).oid })));
      way = N.mainWay(commits, code.last);
      return way.met;
    });
    if (!commits.length) return;
    // A history that was written anew begins again.
    if (!way.met) {
      if (!way.whole) throw new Error(`the main branch has more than ${PAGES * 100} commits, and this page reads no more`);
      code.points = [];
    }
    const { points } = code, days = N.spread(N.daysOf(way.way, points.length ? points[points.length - 1].day : undefined), DAYS);
    if (!days.length) return;

    // The folders, from the top down. One that is known already, from another day or from the last click, is not asked, nor what is below it.
    const entries = new Map(), ENTRIES = 'oid entries{name type oid size lineCount}';
    const come = async (what, wanted, fields, of) => {
      const lost = await objects(what, wanted, AT_ONCE.folders, fields, () => 0, (o, x) => { const tree = of(o); if (!tree || !tree.entries) return false; x.top = tree.oid; entries.set(tree.oid, tree.entries); return true; });
      if (lost.length) throw lost.why || new Error(`GraphQL, ${what}: ${lost.length} of the folders did not come`);
    };
    await come('the lines', days, `... on Commit{tree{${ENTRIES}}}`, (o) => o.tree);
    const newest = days[days.length - 1], seenAt = new Set();
    for (let next = days.map((d) => ['', d.top]); next.length;) {
      const ask_ = new Map(next.filter(([, sha]) => !entries.has(sha)).map(([, sha]) => [sha, { sha }]));
      await come('the lines', [...ask_.values()], `... on Tree{${ENTRIES}}`, (o) => o);
      next = next.flatMap(([path, sha]) => N.foldersIn(path, entries.get(sha))).filter(([path, sha]) => { const k = N.keyOf(path, sha); if (code.folders[k] || seenAt.has(k)) return false; seenAt.add(k); return true; });
    }

    // The texts: of the tests of the newest day, and of what holds something and has no line, GitHub says, or no number of them.
    const need = N.needs(days.map((d) => d.top), newest.top, entries, code);
    if (need.blank.length > SINGLE) throw new Error(`GitHub does not say how many lines ${need.blank.length} of the files have`);
    const own = new Map(), seen = [];
    let single = 0;
    const take = (text, f) => {
      if (!f.lineCount) own.set(f.oid, N.linesOf(text));
      if (N.hasTests(f.path)) code.tests[N.keyOf(f.path, f.oid)] = [N.testsOf(f.path, text), N.linesOf(text)];
      if (f.lineCount) seen.push([f.lineCount, text]);
    };
    const texts = async (files) => {
      const odd = [], by = files.map((f) => ({ ...f, sha: f.oid }));
      const lost = await objects('the texts', by, AT_ONCE.texts, '... on Blob{isBinary isTruncated text}', (f) => f.size || 0, (o, f) => {
        if (o.isBinary) take('', f); else if (o.text == null || o.isTruncated) odd.push(f); else take(o.text, f);
      });
      // A text that is too big for GraphQL comes by itself.
      for (const f of odd.concat(lost)) {
        if (single >= SINGLE) throw new Error(`GraphQL, the texts: more than ${SINGLE} did not come; the next click goes on`);
        single += 1; more(1);
        take((await ask(`${at}/git/blobs/${f.sha}`, { raw: true, any: true })).data, f);
      }
    };
    await texts(need.tests.concat(need.blank));
    // How GitHub counts, the texts of the tests tell; where there are few, for one may be odd, some others do. null: nobody knows yet.
    if (seen.length < 5 && code.extra == null) await texts(need.some);
    if (seen.length >= 5 || code.extra == null) code.extra = N.surplus(seen);

    const sums = N.sums(entries, { known: code.folders, tests: code.tests, own, extra: code.extra || 0 });
    const now = days.map((d) => { const { lines, testLines, tests } = sums.of('', d.top); return { day: d.day, lines, testLines, ...(d === newest && { tests }) }; });
    code.points = points.filter((x) => x.day < now[0].day).concat(now);
    code.last = newest.sha;
    // Only what the newest day has may come again.
    ({ folders: code.folders, tests: code.tests } = sums.kept(newest.top));
  }

  async function update() {
    if (going || !repo) return;
    const r = repo, k = keyOf(r), time = times;
    const because = (e) => String(e && e.status === 403 && !/rate limit/i.test(e.message) ? 'the token may not read Contents' : (e && e.message) || e).replace(/\.+$/, '') + '.';
    going = { repo: r, done: 0, all: 0 };
    failed.delete(k);
    tell();
    try {
      await load(r);
      const now = await read(r, kept.get(k));
      if (now.why) now.why = now.why[0] + ': ' + because(now.why[1]);
      // "Forget tokens" or "Clear cache" came in between: nothing comes back.
      if (time === times) {
        kept.set(k, now);
        try { await db.stateDo('readwrite', (st) => st.put(now, k)); } catch (e) { /* full or blocked: the numbers stand until the page closes */ }
        if (time !== times) await forget();
      }
    } catch (e) { if (time === times) failed.set(k, 'Not updated: ' + because(e)); }
    going = null;
    draw();
  }

  // ---------- What the tab shows ----------
  function tell() {
    const was = kept.get(keyOf(repo)), mine = going && going.repo === repo;
    button.disabled = !!going || !repo;
    when.textContent = mine ? 'Reading ' + going.done + ' of ' + Math.max(going.all, going.done) : failed.get(keyOf(repo)) || (was && was.why) || (was ? 'Last updated ' + new Date(was.at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Not updated yet');
  }
  function draw() {
    const list = p.repos();
    drawn = list.join();
    if (!list.includes(repo)) repo = list[0] || '';
    names.hidden = list.length < 2;
    names.replaceChildren(...list.map((r) => {
      const b = el('button', { type: 'button', 'aria-pressed': String(r === repo), text: r });
      b.addEventListener('click', () => { repo = r; show(); });
      return b;
    }));
    tell();
    const s = kept.get(keyOf(repo));
    figures = [];
    if (s) {
      // The same days in each chart, so that they can be read together.
      const today = N.dayOf(s.at), [burn, code] = N.sameDays(N.burnDown(s.issues, today), N.everyDay(s.points, s.ends ? null : today));
      if (burn.length) figures.push(chart({ el, title: 'Burn-down', series: [{ key: 'open', name: 'Open' }, { key: 'finished', name: 'Finished' }], points: burn }));
      for (const [title, series] of [['Lines of code', [{ key: 'lines', name: 'Code' }, { key: 'testLines', name: 'Tests' }]], ['Number of tests', [{ key: 'tests' }]]]) figures.push(chart({ el, title, series, points: code, none: 'Not counted yet' }));
    }
    charts.replaceChildren(...figures.map((f) => f.fig));
    for (const f of figures) f.draw();
  }
  // The tab opens, or another repository: what the device has shows, and GitHub is not asked.
  async function show() { draw(); await load(repo); if (!root.hidden) draw(); }
  // The list of the repositories may be another one.
  const listed = () => { if (p.repos().join() !== drawn) show(); };
  // "Clear cache" and "Forget tokens" take these numbers too.
  async function forget() { times += 1; kept.clear(); failed.clear(); try { await db.stateDo('readwrite', (st) => st.clear()); } catch (e) { /* none there */ } if (!root.hidden) draw(); }

  button.addEventListener('click', update);
  let width = 0;
  new ResizeObserver(() => { if (charts.clientWidth && charts.clientWidth !== width) { width = charts.clientWidth; for (const f of figures) f.draw(); } }).observe(charts);
  return { show, listed, forget };
}

module.exports = { statistics };
