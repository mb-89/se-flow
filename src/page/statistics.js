// The tab Statistics (SPEC R5.e): when a repository arrives, and what may hold it up, over its days (src/statistics.js). It
// asks GitHub only when the person clicks Update, and keeps the last numbers on the device.
//
// A click asks GraphQL for what the charts need and nothing else: of the issues the times (later only of those that changed, for some days);
// the commits of the main branch back to the last known one; for the last commit of each new day the folders that no other day and no
// click before had, each file with its number of lines; and the texts of the tests of the newest day that were not counted yet, for only a
// text tells how many tests it has. REST gives the runs of the check on the main branch and the jobs of its newest green one. Only numbers are kept. GraphQL answers many objects at once, in ten seconds or not at all, and at times in
// part: what does not come is asked again in smaller parts.
//
// The issues come first, and the burn-down needs nothing else: it is drawn and saved before the next question. Each later part is saved
// when it ends. What is saved says of each part how far that one was read (`since` of the issues, `last` of the lines, `check.at` of the
// runs), so a click that was cut off leaves the others to the next one.
'use strict';
const N = require('../statistics.js');
const STORE = require('./store.js');
const { chart, spark, svg, dayText } = require('./chart.js');
const { PACKAGE, LABEL } = require('./labels.js');

const SHAPE = 7;                  // of what is kept
const ANEW_MS = 3 * 86400000;     // after so long the issues are read as a whole again
const WAIT_MS = 60000;            // for one answer
const NO_ANSWER = 'GitHub gave no answer in a minute';
const DAYS = 40;                  // the most days that one click counts
const PAGES = 200;                // the most pages of 100 commits
const AT_ONCE = { folders: 60, texts: 100 }; // the most objects of one question
const CALLS = 400;                // the most questions of one click
const BYTES = 1500000;            // the most text of one question
const LINE = 40;                  // the signs of a line, about: the size of a text is not asked
const SINGLE = 50;                // the most texts that one click asks one by one: the calls of the hour are for the polls and the answers too
// A question that was too much for GitHub, whichever way it says so.
const tooMuch = (e) => [500, 502, 503, 504].includes(e.status) || /RESOURCE_LIMITS|NODE_LIMIT|timed? ?out|something went wrong|too (large|complex|many)/i.test(`${e.type || ''} ${e.message}`);
const refusal = (list) => { const [e] = list; const type = e.type || (e.extensions || {}).code || ''; return Object.assign(new Error(e.message || type || 'an error without a word'), { type, status: { NOT_FOUND: 404, FORBIDDEN: 403, INSUFFICIENT_SCOPES: 403, RATE_LIMITED: 429 }[type] || 200 }); };

const DAY_MS = 86400000;
const CHART_DAYS = 42;            // the days of the burn-down and of the check

// p: { $, el, gh, repoPath, nextLink, repos(), turn(repo): { waits, ready, backlog } of the open issues, or null while they are not read, list(): opens the tab List }
function statistics(p) {
  const { $, el, gh } = p;
  const root = $('#statistics');
  const db = STORE.open('se-flow-statistics');
  const button = el('button', { type: 'button', 'data-act': 'update-statistics', text: 'Update' });
  const when = el('span', { class: 'when', role: 'status' });
  const names = el('div', { class: 'names', role: 'group', 'aria-label': 'Repository' });
  const charts = el('div', { class: 'charts' });
  const empty = el('p', { class: 'meta empty', text: 'Tap Update to count: when the work is done at this pace, what waits, and the size of the code. It reads GitHub only then.' });
  root.append(names, el('p', { class: 'bar' }, when, button), empty, charts);
  const kept = new Map();         // repository -> what is saved of it, or null
  const failed = new Map();       // repository -> why its last update did not end
  let repo = '', going = null, figures = [], opened = '', times = 0, drawn = '';
  const keyOf = (r) => r.toLowerCase();

  async function load(r) {
    if (kept.has(keyOf(r))) return;
    let was = null;
    try { was = await db.stateDo('readonly', (st) => st.get(keyOf(r))); } catch (e) { /* no saved numbers */ }
    if (!kept.has(keyOf(r))) kept.set(keyOf(r), was && was.shape === SHAPE ? was : null);
  }

  // The cause of a failure in plain words, with GitHub's own behind them. what: what was asked; right: the permission that a 403 lacks.
  function because(e, what, right) {
    const said = String((e && e.message) || (e && e.status) || e).replace(/\.+$/, ''), its = (text) => `${text} (${said}).`;
    if (!e || !e.status) return said + '.'; // the page's own words
    if (e.status === -1) return /no answer$/.test(said) ? NO_ANSWER + '.' : 'the connection broke off.';
    if (e.status === 429 || /rate limit/i.test(said)) return its('GitHub takes no more questions for now');
    if (e.status === 403) return `the token may not read ${right}.`;
    if (e.status === 401) return its('GitHub lets no token in');
    return its(`GitHub ${tooMuch(e) ? 'could not answer' : 'refused'} the question about ${e.what || what}`);
  }
  // Which numbers are old, and why: [[names, cause]]. Those with one cause stand together.
  function oldOnes(broken) {
    const by = new Map();
    for (const [names, cause] of broken) by.set(cause, (by.get(cause) || []).concat(names));
    return [...by].map(([cause, names]) => { const all = names.join(', ').replace(/, ([^,]*)$/, ' and $1'); return `${all[0].toUpperCase()}${all.slice(1)} not updated: ${cause}`; }).join(' ');
  }

  // ---------- The read ----------
  // save(state): draws and keeps what is there so far.
  async function read(r, was, save) {
    const said = going;
    const ask = async (path, o, most = CALLS) => {
      if (said.done >= most) throw new Error(`this click asked ${CALLS} questions, and there are more`);
      let timer = null;
      const late = new Promise((ok, no) => { timer = setTimeout(() => no(new Error(NO_ANSWER)), WAIT_MS); });
      try { return await Promise.race([gh(path, o), late]); } finally { clearTimeout(timer); said.done += 1; tell(); }
    };
    const more = (n) => { said.all += n; tell(); };
    const at = p.repoPath(r), [owner, name] = r.split('/').map((x) => JSON.stringify(x));
    // One question: the answer's repository, with null for each object that did not come, and {} for one of another kind.
    const graph = async (what, inner, whole) => {
      const good = (x) => { if (!(x && x.data && x.data.repository)) throw refusal((x && x.errors) || [{ message: 'an answer without data' }]); };
      try { const x = (await ask('/graphql', { method: 'POST', body: { query: `query{repository(owner:${owner},name:${name}){${inner}}}` }, any: true, of: r, good })).data; if (whole && x.errors) throw refusal(x.errors); return x.data.repository; } catch (e) { e.what = what; throw e; }
    };
    // A list by its pages: inner(the arguments) is the question, listOf(repository) its list or null for none. take(nodes, all) says true when it has enough.
    const list = async (what, inner, listOf, take) => {
      for (let after = '', n = 0, first = 100; n < PAGES; n += 1) {
        more(1);
        let x;
        try { x = listOf(await graph(what, inner(`first:${first}${after && `,after:${JSON.stringify(after)}`}`), true)); } catch (e) { if (!tooMuch(e) || first < 20) throw e; first = Math.floor(first / 2); continue; }
        if (x && (x.nodes || [null]).includes(null)) throw new Error(`one of ${what} came empty`);
        if (!x || take(x.nodes) || !x.pageInfo.hasNextPage) return;
        after = x.pageInfo.endCursor;
      }
    };

    // The issues: those of the flow, or, since the last click, each that changed, for one may have lost its label.
    const fresh = !was || !was.since || Date.now() - was.anew > ANEW_MS;
    const start = () => ({ issues: fresh ? {} : { ...was.issues }, since: fresh ? '' : was.since });
    const flow = JSON.stringify(PACKAGE);
    const put = (out, number, labels, ...times) => { if (N.inPlan(labels)) out.issues[number] = N.issueOf(...times, labels); else delete out.issues[number]; };
    // What the repository takes at GitHub with all its branches and its history, in kilobytes.
    let size = null;
    const byGraph = async () => {
      const out = start();
      let since = '';
      await list('the issues', (args) => `${since ? '' : 'diskUsage last:issues(first:1,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{updatedAt}} '}issues(${args},orderBy:{field:CREATED_AT,direction:ASC},filterBy:{${fresh ? `labels:[${flow}]` : `since:${JSON.stringify(out.since)}`}}){pageInfo{hasNextPage endCursor} nodes{number createdAt closedAt stateReason labels(first:100){nodes{name}}}}`,
        (x) => { if (x.diskUsage != null) size = x.diskUsage; if (x.last) since = ((x.last.nodes || [])[0] || {}).updatedAt || out.since; if (!x.issues) throw new Error('GitHub gave no list of the issues'); return x.issues; },
        (nodes) => { for (const i of nodes) put(out, i.number, ((i.labels || {}).nodes || []).filter(Boolean).map((l) => l.name), i.createdAt, i.closedAt, i.stateReason); });
      return { ...out, since };
    };
    const byRest = async () => {
      const out = start();
      for (let path = at + '/issues?state=all&sort=created&direction=asc&per_page=100' + (fresh ? '&labels=' + encodeURIComponent(PACKAGE) : '&since=' + encodeURIComponent(out.since)); path;) {
        more(1);
        const a = await ask(path, { any: true, of: r }); // the link to the next page may name the repository by its number
        for (const i of a.data) {
          put(out, i.number, i.pull_request ? [] : i.labels.map((l) => l.name || l), i.created_at, i.closed_at, i.state_reason);
          if (i.updated_at > out.since) out.since = i.updated_at;
        }
        path = p.nextLink(a.link);
      }
      return out;
    };
    // Nobody has seen GraphQL give the issues to this page: until then REST, which sends them whole, stands behind it.
    let long = null;
    const got = await byGraph().catch((e) => { long = e; return byRest(); });
    const anew = fresh ? Date.now() : was.anew;
    const code = { points: [], folders: {}, tests: {}, last: undefined, extra: null, big: null };
    if (was) for (const k of Object.keys(code)) code[k] = was[k];
    code.tests = { ...code.tests };
    const check = { ...(was && was.check) }, broken = [];
    // What is not read yet, and old where the page closes now. GraphQL gives the size with the issues.
    let left = [...(long ? ['size'] : []), 'lines', 'tests', 'check time'], ends = true;
    const state = () => {
      const today = N.dayOf(Date.now()), sizes = ((was && was.sizes) || []).filter((x) => size == null || x.day !== today).concat(size == null ? [] : [{ day: today, size: size * 1024 }]);
      const why = oldOnes(left.length ? [...broken, [left, 'the last update did not end.']] : broken) || (long ? `All is updated, but the issues came the slow way: ${because(long, 'the issues', 'Issues')}` : '');
      // The list of the largest files may have come during this click.
      return { shape: SHAPE, at: Date.now(), ...got, anew, ...code, tests: { ...code.tests }, check: { ...check }, sizes, heavy: (kept.get(keyOf(r)) || {}).heavy || null, ends, why, turn: p.turn(r) || (was && was.turn) || null };
    };
    // Each part after the issues may fail alone: its old numbers stay, and the parts after it are asked.
    const part = async (names, what, right, f) => {
      let whole = true;
      try { await f(); } catch (e) { whole = false; broken.push([names, because(e, what, right)]); }
      left = left.filter((x) => !names.includes(x));
      if (names.includes('lines')) ends = !whole;
      await save(state());
    };
    await save(state());
    if (long) await part(['size'], 'the size', 'Metadata', async () => { more(1); size = (await ask(at, { any: true })).data.size; });
    await part(['lines', 'tests'], 'the lines', 'Contents', () => count(code, check, { ask, more, graph, list, at }));
    await part(['check time'], 'the check', 'Actions', () => runs(check, { ask, more, at, of: r }));
  }

  // The runs of the check into `check`: { branch, workflow, at: when they were read, runs: [N.runOf], jobs: { run, list: [[name, minutes, link]] } }.
  async function runs(check, { ask, more, at, of: r }) {
    // Some questions are left for it, whatever the count took. A public repository shows its runs to anybody: where the token may not read them, the page asks without it.
    let open = false;
    const get = async (path) => {
      const one = (o) => { more(1); return ask(path, o, CALLS + 20); };
      if (open) return one({ anon: true });
      try { return await one({ any: true, of: r }); } catch (e) {
        if (e.status !== 403 || /rate limit/i.test(e.message)) throw e;
        try { const a = await one({ anon: true }); open = true; return a; } catch (x) { throw e; }
      }
    };
    if (!check.branch) check.branch = (await get(at)).data.default_branch;
    const of = `?branch=${encodeURIComponent(check.branch)}&event=push&status=completed&per_page=`;
    const newest = () => check.runs[check.runs.length - 1];
    // The check is the workflow whose green runs take the longest; where none is green, the one with the most runs.
    const find = async () => {
      const by = new Map();
      for (const x of (await get(`${at}/actions/runs${of}30`)).data.workflow_runs) { const run = N.runOf(x); if (run) by.set(x.workflow_id, (by.get(x.workflow_id) || []).concat([run])); }
      const rank = ([, list]) => { const green = list.filter((x) => !x[3]).map((x) => x[2]); return [green.length ? N.median(green) : -1, list.length]; };
      const [best] = [...by].sort((a, b) => { const [x, y] = [rank(a), rank(b)]; return y[0] - x[0] || y[1] - x[1]; });
      const id = best ? best[0] : null;
      if (id !== check.workflow) Object.assign(check, { workflow: id, runs: [], jobs: null, at: 0 });
    };
    const fetchRuns = async () => {
      const got = new Map(check.runs.map((x) => [x[0], x]));
      const begun = Date.now();
      for (let path = `${at}/actions/workflows/${check.workflow}/runs${of}100${check.at ? `&created=${encodeURIComponent('>=' + new Date(check.at - 6 * 3600000).toISOString().slice(0, 19) + 'Z')}` : ''}`; path;) {
        const a = await get(path);
        for (const x of a.data.workflow_runs) { const run = N.runOf(x); if (run) got.set(run[0], run); }
        // The first read takes the newest 100, and no more.
        path = check.at ? p.nextLink(a.link) : null;
      }
      check.runs = [...got.values()].filter((x) => Date.parse(x[1]) > Date.now() - CHART_DAYS * DAY_MS).sort((x, y) => (x[1] < y[1] ? -1 : 1));
      check.at = begun;
    };
    let looked = !check.workflow || !check.runs.length || Date.parse(newest()[1]) < Date.now() - 14 * DAY_MS;
    if (looked) await find();
    if (check.workflow) {
      // A workflow that is gone is looked for anew, once.
      try { await fetchRuns(); } catch (e) { if (e.status !== 404 || looked) throw e; looked = true; await find(); if (check.workflow) await fetchRuns(); }
    }
    const green = (check.runs || []).filter((x) => !x[3]).pop();
    if (green && (check.jobs || {}).run !== green[0]) {
      const jobs = (await get(`${at}/actions/runs/${green[0]}/jobs?per_page=100`)).data.jobs;
      const list = jobs.map((j) => [j.name, (Date.parse(j.completed_at) - Date.parse(j.started_at)) / 60000, j.html_url]).filter((j) => j[1] >= 1);
      check.jobs = { run: green[0], list: list.sort((a, b) => b[1] - a[1]).slice(0, 5) };
    }
  }

  // Counts the days after code.last into `code`.
  async function count(code, check, { ask, more, graph, list, at }) {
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
    await list('the commits', (args) => `defaultBranchRef{name target{... on Commit{history(${args}){pageInfo{hasNextPage endCursor} nodes{oid committedDate parents(first:1){nodes{oid}}}}}}}`, (x) => {
      if (!x.defaultBranchRef) return null;
      if (x.defaultBranchRef.name && x.defaultBranchRef.name !== check.branch) { for (const k of Object.keys(check)) delete check[k]; check.branch = x.defaultBranchRef.name; }
      const h = (x.defaultBranchRef.target || {}).history;
      if (!h) throw new Error('the main branch came without its history');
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
    const entries = new Map(), ENTRIES = 'oid entries{name type oid lineCount}';
    const come = async (what, wanted, fields, of) => {
      const lost = await objects(what, wanted, AT_ONCE.folders, fields, () => 0, (o, x) => { const tree = of(o); if (!tree || !tree.entries) return false; x.top = tree.oid; entries.set(tree.oid, tree.entries); return true; });
      if (lost.length) throw lost.why || new Error(`${lost.length} of the folders did not come`);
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
      const lost = await objects('the texts', by, AT_ONCE.texts, '... on Blob{isBinary isTruncated text}', (f) => (f.lineCount || 1000) * LINE, (o, f) => {
        if (o.isBinary) take('', f); else if (o.text == null || o.isTruncated) odd.push(f); else take(o.text, f);
      });
      // A text that is too big for GraphQL comes by itself.
      for (const f of odd.concat(lost)) {
        if (single >= SINGLE) throw new Error(`more than ${SINGLE} of the texts did not come; the next click goes on`);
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
    code.big = sums.of('', newest.top).big;
    // Only what the newest day has may come again.
    ({ folders: code.folders, tests: code.tests } = sums.kept(newest.top));
  }

  async function update() {
    if (going || !repo) return;
    const r = repo, k = keyOf(r), time = times;
    going = { repo: r, done: 0, all: 0 };
    failed.delete(k);
    tell();
    const save = async (now) => {
      // "Forget tokens" or "Clear cache" came in between: nothing comes back.
      if (time !== times) return;
      kept.set(k, now);
      if (repo === r && !root.hidden) draw();
      try { await db.stateDo('readwrite', (st) => st.put(now, k)); } catch (e) { /* full or blocked: the numbers stand until the page closes */ }
      if (time !== times) await forget();
    };
    try {
      await load(r);
      await read(r, kept.get(k), save);
    } catch (e) { if (time === times) failed.set(k, 'No chart updated: ' + because(e, 'the issues', 'Issues')); }
    going = null;
    tell();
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
    charts.replaceChildren(...(s ? [...arrives(s), ...rows(s)] : []));
    empty.hidden = !!s;
    for (const f of figures) f.draw();
  }
  const figure = (o) => { const f = chart({ el, ...o }); figures.push(f); return f; };

  // When the plan arrives, the numbers behind it, and the burn-down. Nothing where there never was an issue in it.
  function arrives(s) {
    const burn = N.burnDown(s.issues, N.dayOf(s.at)), says = N.arrival(burn, dayText);
    const sign = overdue(s) ? [signOf()] : [];
    if (!says) return sign;
    const pace = (n) => (n >= 10 ? Math.round(n) : Math.round(n * 10) / 10).toLocaleString();
    const tile = (name, n) => el('span', {}, el('b', { text: n }), name);
    return [
      el('p', { class: 'arrive' + (Date.now() - s.at > 7 * DAY_MS ? ' old' : '') }, says.head, says.small ? el('small', { text: says.small }) : null),
      ...sign,
      el('div', { class: 'pace' }, tile('Open', burn[burn.length - 1].open.toLocaleString()), ...(says.pace ? [tile('New a day', pace(says.pace.work)), tile('Finished a day', pace(says.pace.finished))] : [])),
      figure({ title: 'Burn-down', series: [{ key: 'open', name: 'Open' }], bars: [{ key: 'new', name: 'New', up: true }, { key: 'finished', name: 'Finished' }, { key: 'dropped', name: 'Dropped', frame: true }], points: burn.slice(-CHART_DAYS) }).fig,
    ];
  }
  // The row Size. GitHub's number is of all branches and the history; the largest things on the main branch are asked when the row opens, once for each commit.
  function sizeRow(s, row, linked) {
    const sizes = N.everyDay(s.sizes.map(({ day, size }) => ({ day, mb: size / 1048576 })), null), r = repo, now = s.heavy && s.heavy.of === s.last ? s.heavy : null;
    const link = (kind, path) => linked(kind === 'tree' ? path : path.split('/').pop(), `https://github.com/${r}/${kind}/HEAD/${path.split('/').map(encodeURIComponent).join('/')}`);
    const d = row({
      name: 'Size', value: N.sizeText(s.sizes[s.sizes.length - 1].size), line: spark(sizes.slice(-CHART_DAYS), 'mb'),
      fig: s.sizes.length > 1 ? figure({ title: 'Size', series: [{ key: 'mb', name: 'MB' }], points: sizes.map((x) => ({ ...x, mb: Math.round(x.mb * 10) / 10 })) }) : null,
      more: [[el('span', { text: 'Files on ' + (s.check.branch || 'main') }), now && !now.cut ? N.sizeText(now.all) : '–'], ...(now && !now.cut ? [...now.folders.map(([path, n]) => [link('tree', path), N.sizeText(n)]), ...now.files.map(([path, n]) => [link('blob', path), N.sizeText(n)])] : [])],
    });
    d.addEventListener('toggle', () => { if (d.open && !now) weigh(r); });
    return d;
  }
  const weighing = new Set();
  async function weigh(r) {
    const s = kept.get(keyOf(r)), time = times;
    if (!s || weighing.has(keyOf(r))) return;
    weighing.add(keyOf(r));
    let heavy = null;
    // No answer: the row keeps its number, and the next tap asks again. A list that GitHub cuts off is none, and it is not asked again for this commit.
    try { const { tree, truncated } = (await gh(`${p.repoPath(r)}/git/trees/${s.last || 'HEAD'}?recursive=1`, { any: true })).data; heavy = { of: s.last, ...(truncated ? { cut: true } : N.heaviest(tree)) }; } catch (e) { /* as above */ }
    weighing.delete(keyOf(r));
    // An update may have ended in between.
    const now = kept.get(keyOf(r));
    if (!heavy || time !== times || !now) return;
    if (heavy.of === now.last) now.heavy = heavy;
    try { await db.stateDo('readwrite', (st) => st.put(now, keyOf(r))); } catch (e) { /* it is asked again after a restart */ }
    if (repo === r && !root.hidden) draw();
  }
  const overdue = (s) => N.cleanUp(N.checkDays(s.check.runs || []));
  // The one sign; a tap opens the row that it is about.
  function signOf() {
    const b = el('button', { type: 'button', class: 'due' }, svg('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true' }, svg('path', { d: 'M8 1 15.5 14.5H.5ZM7.2 6v4h1.6V6Zm0 5.2v1.6h1.6v-1.6Z', 'fill-rule': 'evenodd' })), 'Clean up: check time');
    b.addEventListener('click', () => { const d = $('.over', charts).parentNode; d.open = true; d.scrollIntoView({ block: 'center' }); });
    return b;
  }

  // The rows, always in this order. One that opens has its chart behind it, drawn when it opens; a tap asks GitHub nothing, but Size for its list.
  function rows(s) {
    const { runs = [], jobs } = s.check, today = N.dayOf(s.at), minutes = (n) => Math.max(1, Math.round(n)).toLocaleString() + ' min';
    const out = [];
    const cells = (name, value, line) => [el('span', { text: name }), line, el('b', { text: value })];
    const still = (name, value) => el('div', { class: 'row still' }, ...cells(name, value));
    const linked = (text, href) => el('a', { href, target: '_blank', rel: 'noopener noreferrer', text });
    const row = ({ name, value, line, due, fig, more = [] }) => {
      const d = el('details', { name: 'stat' }, el('summary', { class: 'row' + (due ? ' over' : '') }, ...cells(name, value, line)), fig && fig.fig, more.length ? el('ul', { class: 'more' }, ...more.map(([what, n]) => el('li', {}, what, el('span', { text: n })))) : null);
      d.open = opened === name;
      d.addEventListener('toggle', () => { if (d.open) { opened = name; if (fig) fig.draw(); } else if (opened === name) opened = ''; });
      return d;
    };
    if (s.turn) {
      for (const [name, n] of [['Waiting for you', s.turn.waits], ['Ready for agents', s.turn.ready]]) {
        const b = el('button', { type: 'button', class: 'row' }, ...cells(name, n.toLocaleString()));
        b.addEventListener('click', p.list);
        out.push(b);
      }
      out.push(el('a', { class: 'row', target: '_blank', rel: 'noopener noreferrer', href: `https://github.com/${repo}/issues?q=${encodeURIComponent(`is:issue is:open label:${PACKAGE} label:${LABEL.backlog}`)}` }, ...cells('Backlog', s.turn.backlog.toLocaleString())));
    }
    if (runs.length) {
      const days = N.checkDays(runs), [points] = N.sameDays(days), last = runs.slice(-10);
      out.push(row({
        name: 'Check time', value: days.length ? minutes(days[days.length - 1].minutes) : '–', due: overdue(s), line: days.length ? spark(points, 'minutes') : null,
        fig: days.length ? figure({ title: 'Check time', series: [{ key: 'minutes', name: 'Minutes' }], points: points.map((x) => (x.minutes == null ? x : { ...x, minutes: Math.max(1, Math.round(x.minutes)) })) }) : null,
        more: [...((days.length && jobs && jobs.list) || []).map(([name, n, href]) => [linked(name, href), minutes(n)]), [el('span', { text: 'Red runs' }), `${last.filter((x) => x[3]).length} of the last ${last.length}`]],
      }));
    }
    const [code] = N.sameDays(N.everyDay(s.points, s.ends ? null : today), [{ day: today }]), newest = s.points[s.points.length - 1], counted = s.points.filter((x) => x.tests != null);
    const size = s.sizes.length ? [sizeRow(s, row, linked)] : [];
    if (!newest) return [el('div', { class: 'stats' }, ...out, still('Lines of code', '–'), ...size, still('Tests', '–'))];
    out.push(row({
      name: 'Lines of code', value: newest.lines.toLocaleString(), line: spark(code.slice(-CHART_DAYS), 'lines'), fig: figure({ title: 'Lines of code', series: [{ key: 'lines', name: 'Code' }, { key: 'testLines', name: 'Tests' }], points: code }),
      more: s.big && s.big[1] ? [[linked('Biggest file: ' + s.big[1].split('/').pop(), `https://github.com/${repo}/blob/HEAD/${s.big[1].split('/').map(encodeURIComponent).join('/')}`), s.big[0].toLocaleString()]] : [],
    }), ...size);
    const tests = counted.length ? counted[counted.length - 1].tests.toLocaleString() : '–';
    out.push(counted.length < 2 ? still('Tests', tests) : row({ name: 'Tests', value: tests, line: spark(code.slice(-CHART_DAYS), 'tests'), fig: figure({ title: 'Tests', series: [{ key: 'tests' }], points: code }) }));
    return [el('div', { class: 'stats' }, ...out)];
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
