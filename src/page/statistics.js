// The tab Statistics (SPEC R5.e): the burn-down, the lines of code and the tests of a repository over time (src/statistics.js). It
// asks GitHub only when the person clicks Update, and keeps the last numbers on the device.
//
// A click asks: the issues (100 a call; later only those that changed, for some days); the commits of the main branch back to the last known
// one; the list of files at the last commit of each new day; and of the texts that no click has counted yet, the lines (GraphQL's lineCount,
// by folder) and, for tests, the text itself. Only numbers are kept, by the ID of each text. GraphQL answers many objects at once, in ten
// seconds or not at all, and at times in part: what does not come is asked again in smaller parts.
'use strict';
const N = require('../statistics.js');
const STORE = require('./store.js');
const { chart } = require('./chart.js');
const { PACKAGE } = require('./labels.js');

const SHAPE = 3;                  // of what is kept
const ANEW_MS = 3 * 86400000;     // after so long the issues are read as a whole again
const WAIT_MS = 60000;            // for one answer
const DAYS = 40;                  // the most days that one click counts
const PAGES = 200;                // the most pages of 100 commits
const AT_ONCE = { folders: 60, texts: 100 }; // the most objects of one question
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
    const at = p.repoPath(r);
    const said = going;
    const ask = async (path, o) => {
      let timer = null;
      const late = new Promise((ok, no) => { timer = setTimeout(() => no(new Error('GitHub gave no answer in a minute')), WAIT_MS); });
      try { return await Promise.race([gh(path, o), late]); } finally { clearTimeout(timer); said.done += 1; tell(); }
    };
    const more = (n) => { said.all += n; tell(); };
    const lastPage = (link) => { const m = /[?&]page=(\d+)[^>]*>;\s*rel="last"/.exec(link || ''); return m ? Number(m[1]) : 1; };
    // The issues: those of the flow, or, since the last click, each that changed, for one may have lost its label.
    const fresh = !was || !was.since || Date.now() - was.anew > ANEW_MS;
    const issues = fresh ? {} : { ...was.issues };
    let since = fresh ? '' : was.since;
    more(1);
    for (let path = at + '/issues?state=all&sort=created&direction=asc&per_page=100' + (fresh ? '&labels=' + encodeURIComponent(PACKAGE) : '&since=' + encodeURIComponent(since)), first = true; path; first = false) {
      const a = await ask(path);
      if (first) more(lastPage(a.link) - 1);
      for (const i of a.data) {
        if (!i.pull_request && i.labels.some((l) => (l.name || l) === PACKAGE)) issues[i.number] = N.issueOf(i); else delete issues[i.number];
        if (i.updated_at > since) since = i.updated_at;
      }
      path = p.nextLink(a.link);
    }
    const now = { shape: SHAPE, at: Date.now(), issues, since, anew: fresh ? Date.now() : was.anew };
    // The lines and the tests need more of GitHub than the issues: without them the burn-down stands alone. What was counted stays counted.
    const code = { points: (was && was.points) || [], last: was && was.last, counts: { ...(was && was.counts) } };
    try { await count(r, code, ask, more); return { ...now, ...code }; } catch (e) { return { ...now, ...code, ends: true, why: e }; }
  }

  // Counts the days after code.last into `code`.
  async function count(r, code, ask, more) {
    const at = p.repoPath(r), [owner, name] = r.split('/').map((x) => JSON.stringify(x)), { counts } = code;
    // One question: the answer's repository, with null for each object that did not come, and {} for one of another kind.
    const graph = async (what, inner, whole) => {
      const good = (x) => { if (!(x && x.data && x.data.repository)) throw refusal((x && x.errors) || [{ message: 'an answer without data' }]); };
      try { const x = (await ask('/graphql', { method: 'POST', body: { query: `query{repository(owner:${owner},name:${name}){${inner}}}` }, any: true, of: r, good })).data; if (whole && x.errors) throw refusal(x.errors); return x.data.repository; } catch (e) { e.message = `GraphQL, ${what}: ${e.message}`; throw e; }
    };
    // Asks for each of these objects, as many at once as come back. take(object, of) gets each; the ones that do not come alone either are the answer.
    const objects = async (what, list, most, fields, weigh, take) => {
      const lost = [];
      let rest = list, size = most, alone = 0;
      for (let asked = 0; rest.length;) {
        let n = 1;
        for (let sum = weigh(rest[0]); n < Math.min(size, rest.length) && (sum += weigh(rest[n])) <= BYTES;) n += 1;
        const part = rest.slice(0, n);
        const left = Math.ceil((rest.length - n) / n);
        if (left + 1 > asked) { more(left + 1 - asked); asked = left + 1; }
        asked -= 1;
        let got = {};
        try { got = await graph(what, part.map((x, i) => `o${i}:object(oid:"${x.sha}"){${fields}}`).join(' ')); } catch (e) { if (!tooMuch(e) || alone > 3) throw e; }
        const missing = part.filter((x, i) => { if (!Object.keys(got[`o${i}`] || {}).length) return true; take(got[`o${i}`], x); return false; });
        // One by one, and still none comes: then GitHub is down, and the question is not too big.
        alone = missing.length && n === 1 ? alone + 1 : 0;
        if (alone) lost.push(...missing);
        rest = (n === 1 ? [] : missing).concat(rest.slice(n));
        if (lost.length >= SINGLE) return lost.concat(rest);
        size = missing.length ? Math.max(1, Math.floor(n / 2)) : Math.min(most, size * 2);
      }
      return lost;
    };

    // The commits.
    const commits = [];
    let way = { way: [], met: false, whole: true };
    more(1);
    for (let after = '', n = 0, first = 100; n < PAGES; n += 1) {
      let ref = null;
      try { ({ defaultBranchRef: ref } = await graph('the commits', `defaultBranchRef{target{... on Commit{history(first:${first}${after && `,after:${JSON.stringify(after)}`}){totalCount pageInfo{hasNextPage endCursor} nodes{oid committedDate tree{oid} parents(first:1){nodes{oid}}}}}}}`, true)); } catch (e) { if (!tooMuch(e) || first < 20) throw e; first = Math.floor(first / 2); more(1); continue; }
      if (!ref) return;
      const h = (ref.target || {}).history;
      if (!h) throw new Error('GraphQL, the commits: the main branch came without its history');
      if (!n && !code.last) more(Math.min(PAGES, Math.ceil(h.totalCount / 100)) - 1); else if (n && code.last) more(1);
      commits.push(...h.nodes.map((c) => ({ sha: c.oid, date: c.committedDate, top: c.tree.oid, parent: (c.parents.nodes[0] || {}).oid })));
      way = N.mainWay(commits, code.last);
      if (way.met || !h.pageInfo.hasNextPage) break;
      after = h.pageInfo.endCursor;
    }
    // A history that was written anew begins again.
    if (!way.met) {
      if (!way.whole) throw new Error(`the main branch has more than ${PAGES * 100} commits, and this page reads no more`);
      code.points = [];
    }
    const { points } = code, top = new Map(commits.map((c) => [c.sha, c.top])), days = N.spread(N.daysOf(way.way, points.length ? points[points.length - 1].day : undefined), DAYS);
    if (!days.length) return;

    // The files of each day. The list is asked by the ID of the folder at the top: asked by the commit, GitHub names it by the commit.
    more(days.length);
    const queue = days.slice();
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let d; (d = queue.shift());) {
        try { d.tree = (await ask(`${at}/git/trees/${top.get(d.sha)}?recursive=1`, { any: true })).data; } catch (e) { queue.length = 0; throw e; }
        if (d.tree.truncated) throw new Error('GitHub gives no whole list of so many files');
      }
    }));
    const all = days.flatMap((d) => d.tree.tree);
    const need = N.needs(all, counts);
    // The lines come by folder: only an entry of a folder has them.
    const folders = new Map(), wanted = new Set(need.lines.concat(need.tests).map((f) => f.sha));
    for (const d of days) {
      const by = new Map([['', top.get(d.sha)]].concat(d.tree.tree.filter((f) => f.type === 'tree').map((f) => [f.path, f.sha])));
      for (const f of d.tree.tree) if (N.kindOf(f.path) === 'code' && wanted.has(f.sha)) { const sha = by.get(f.path.slice(0, Math.max(0, f.path.lastIndexOf('/')))); folders.set(sha, { sha }); }
    }
    const said = new Map(), seen = [];
    let single = 0;
    // What a text says: its lines, and its tests by the name of the file.
    const take = (text, f) => {
      counts[f.sha] = [N.linesOf(text), N.testsOf(f.path, text)];
      if (said.get(f.sha)) seen.push([said.get(f.sha), text]);
    };
    const texts = async (list) => {
      const odd = [];
      const lost = await objects('the texts', list, AT_ONCE.texts, '... on Blob{isBinary isTruncated text}', (f) => f.size || 0, (o, f) => {
        if (o.isBinary) counts[f.sha] = [0, 0]; else if (o.text == null || o.isTruncated) odd.push(f); else take(o.text, f);
      });
      // A text that is too big for GraphQL comes by itself.
      for (const f of odd.concat(lost)) {
        if (single >= SINGLE) throw new Error(`GraphQL, the texts: more than ${SINGLE} did not come; the next click goes on`);
        single += 1; more(1); take((await ask(`${at}/git/blobs/${f.sha}`, { raw: true, any: true })).data, f);
      }
    };
    await objects('the lines', [...folders.values()], AT_ONCE.folders, '... on Tree{entries{oid lineCount}}', () => 0, (o) => { for (const x of o.entries || []) if (wanted.has(x.oid)) said.set(x.oid, x.lineCount); });
    await texts(need.tests);
    // How GitHub counts, some texts of code tell where few tests did, for one may be odd. Those that it does not count are read, too, and those that hold
    // something and have no line, it says.
    const by = need.lines.filter((f) => !counts[f.sha]), isBlank = (f) => !said.get(f.sha) && !(said.get(f.sha) === 0 && f.size === 0), blank = by.filter(isBlank);
    if (by.length > blank.length && seen.length < 5) await texts(by.filter((f) => !isBlank(f)).slice(0, 5));
    await texts(blank);
    const rest = by.filter((f) => !counts[f.sha]), extra = (rest.length && N.surplus(seen)) || 0;
    for (const f of rest) counts[f.sha] = [Math.max(0, said.get(f.sha) - extra), null];

    const now = days.map((d) => ({ day: d.day, ...N.sumOf(d.tree.tree, counts) }));
    code.points = points.filter((x) => x.day < now[0].day).concat(now);
    code.last = days[days.length - 1].sha;
    // Only the texts of the last day may come again.
    const last = new Set(days[days.length - 1].tree.tree.map((f) => f.sha));
    code.counts = Object.fromEntries(Object.entries(counts).filter(([id]) => last.has(id)));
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
      if (now.why) now.why = 'Lines and tests not updated: ' + because(now.why);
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
      for (const [title, key] of [['Lines of code', 'lines'], ['Tests', 'tests']]) figures.push(chart({ el, title, series: [{ key }], points: code, none: 'Not counted yet' }));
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
