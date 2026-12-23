// The tab Statistics (SPEC R5.e): the burn-down, the lines of code and the tests of a repository over time (src/statistics.js). It
// asks GitHub only when the person clicks Update, and keeps the last numbers on the device.
//
// A click asks: the issues (100 a call; later only those that changed), the commits (100 a call; later those since the last click), and
// for each day with a commit the diff since the day before. What cannot change is kept until a click has all of it, so a second try after
// a lost connection asks only for the rest.
'use strict';
const N = require('../statistics.js');
const STORE = require('./store.js');
const { chart } = require('./chart.js');
const { PACKAGE } = require('./labels.js');

const DAYS = 40;                  // the most days of commits that one click reads: one call each
const PAGES = 200;                // the most pages of 100 commits that one click reads
const LANES = 4;                  // calls at once
const SHAPE = 1;                  // of what is kept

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
  const answers = new Map();      // path -> the changes of a diff, which stay the same, until a click has them all
  let repo = '', going = null, failed = '', figures = [];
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
    const ask = async (path) => { const a = await gh(path); said.done += 1; tell(); return a; };
    const more = (n) => { said.all += n; tell(); };
    const lastPage = (link) => { const m = /[?&]page=(\d+)[^>]*>;\s*rel="last"/.exec(link || ''); return m ? Number(m[1]) : 1; };
    const diffOf = async (path) => {
      if (answers.has(path)) { said.done += 1; return answers.get(path); }
      // A diff may have many MB: only what it changes is kept.
      const changes = N.changesOf((await gh(path, { media: 'application/vnd.github.diff', text: true })).data);
      said.done += 1; tell();
      answers.set(path, changes);
      return changes;
    };
    // The issues.
    const issues = { ...(was && was.issues) };
    let since = (was && was.since) || '';
    more(2);
    for (let path = at + '/issues?state=all&labels=' + encodeURIComponent(PACKAGE) + '&sort=updated&direction=asc&per_page=100' + (since ? '&since=' + encodeURIComponent(since) : ''), first = true; path; first = false) {
      const a = await ask(path);
      if (first) more(lastPage(a.link) - 1);
      for (const i of a.data) if (!i.pull_request) { issues[i.number] = N.issueOf(i); if (i.updated_at > since) since = i.updated_at; }
      path = p.nextLink(a.link);
    }
    // The commits of the main branch, back to the last one that is known.
    const known = was && was.last ? was.last.sha : null, commits = [];
    let way = { way: [], whole: true, met: false };
    for (let path = at + '/commits?per_page=100', n = 0; path && n < PAGES; n += 1) {
      const a = await ask(path);
      if (!n && !known) more(Math.min(PAGES, lastPage(a.link)) - 1);
      else if (n && known) more(1);
      commits.push(...a.data);
      way = N.mainWay(commits, known);
      if (way.met) break;
      path = p.nextLink(a.link);
    }
    // The days that are new, each with its files. A history that was written anew begins again.
    const old = way.met ? was : { points: [], last: null };
    const days = N.spread(N.daysOf(way.way), DAYS);
    let files = old.last ? old.last.files : {};
    // The first commit of all has its whole content as its own diff.
    const start = way.way[way.way.length - 1], bases = days.map((d, i) => (i ? days[i - 1].sha : old.last ? old.last.sha : start.sha));
    if (days.length && !old.last && !way.whole) throw new Error('the main branch has more than ' + PAGES * 100 + ' commits, and this page reads no more');
    const work = days.map((d, i) => async () => { d.changes = bases[i] === d.sha ? [] : await diffOf(at + '/compare/' + bases[i] + '...' + d.sha); });
    if (days.length && !old.last) work.push(async () => { files = N.apply({}, await diffOf(at + '/commits/' + start.sha)); });
    more(work.length);
    await Promise.all(Array.from({ length: LANES }, async () => { while (work.length) { const next = work.shift(); try { await next(); } catch (e) { work.length = 0; throw e; } } }));
    const points = days.map((d) => { files = N.apply(files, d.changes); return { day: d.day, ...N.sumOf(files) }; });
    return {
      shape: SHAPE, at: Date.now(), issues, since,
      points: old.points.filter((x) => !points.length || x.day < points[0].day).concat(points),
      last: days.length ? { sha: days[days.length - 1].sha, files } : old.last,
    };
  }

  async function update() {
    if (going || !repo) return;
    const r = repo;
    going = { repo: r, done: 0, all: 0 };
    failed = '';
    tell();
    try {
      await load(r);
      const now = await read(r, kept.get(keyOf(r)));
      kept.set(keyOf(r), now);
      answers.clear();
      try { await db.stateDo('readwrite', (st) => st.put(now, keyOf(r))); } catch (e) { /* full or blocked: the numbers stand until the page closes */ }
    } catch (e) { failed = 'Not updated: ' + (e && e.message || e) + '.'; }
    going = null;
    draw();
  }

  // ---------- What the tab shows ----------
  function tell() {
    const was = kept.get(keyOf(repo));
    button.disabled = !!going || !repo;
    when.textContent = going ? 'Reading ' + going.done + ' of ' + Math.max(going.all, going.done) : failed || (was ? 'Last updated ' + new Date(was.at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Not updated yet');
  }
  function draw() {
    const list = p.repos();
    if (!list.includes(repo)) repo = list[0] || '';
    names.hidden = list.length < 2;
    names.replaceChildren(...list.map((r) => {
      const b = el('button', { type: 'button', 'aria-pressed': String(r === repo), text: r });
      b.addEventListener('click', () => { repo = r; failed = ''; show(); });
      return b;
    }));
    tell();
    const s = kept.get(keyOf(repo));
    figures = [];
    if (s) {
      // The same days in each chart, so that they can be read together.
      const [burn, code] = N.sameDays(N.burnDown(s.issues, N.dayOf(s.at)), N.everyDay(s.points, N.dayOf(s.at)));
      if (burn.length) figures.push(chart({ el, title: 'Burn-down', series: [{ key: 'open', name: 'Open' }, { key: 'finished', name: 'Finished' }], points: burn }));
      if (code.length) figures.push(chart({ el, title: 'Lines of code', series: [{ key: 'lines' }], points: code }), chart({ el, title: 'Tests', series: [{ key: 'tests' }], points: code }));
    }
    charts.replaceChildren(...figures.map((f) => f.fig));
    for (const f of figures) f.draw();
  }
  // The tab opens, or another repository: what the device has shows, and GitHub is not asked.
  async function show() { draw(); await load(repo); if (!root.hidden) draw(); }
  // "Clear cache" and "Forget tokens" take these numbers too.
  async function forget() { kept.clear(); answers.clear(); try { await db.stateDo('readwrite', (st) => st.clear()); } catch (e) { /* none there */ } if (!root.hidden) draw(); }

  button.addEventListener('click', update);
  let width = 0;
  new ResizeObserver(() => { if (charts.clientWidth && charts.clientWidth !== width) { width = charts.clientWidth; for (const f of figures) f.draw(); } }).observe(charts);
  return { show, forget };
}

module.exports = { statistics };
