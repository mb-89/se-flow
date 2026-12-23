// The tab Statistics (SPEC R5.e): the burn-down, the lines of code and the tests of a repository over time (src/statistics.js). It
// asks GitHub only when the person clicks Update, and keeps the last numbers on the device.
//
// A click asks: the file that the command `statistics` writes (with its ETag), the issues (100 a call; later only those that changed, for some days), the
// newest commit, and, where the file ends before it, one comparison. That one comes compressed, with 300 files at most: where it is not
// whole, the lines and the tests end at the last day of the file, and their charts say so.
'use strict';
const N = require('../statistics.js');
const STORE = require('./store.js');
const { chart } = require('./chart.js');
const { PACKAGE } = require('./labels.js');

const SHAPE = 2;                  // of what is kept
const ANEW_MS = 3 * 86400000;     // after so long the issues are read as a whole again
const WAIT_MS = 60000;            // for one answer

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
    more(3);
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
    // The lines and the tests need a right that the cockpit's token need not have: without them the burn-down stands alone.
    try { return { ...now, ...(await counts(at, was, ask, more)) }; } catch (e) { return { ...now, file: was && was.file, head: null, ends: true, why: e }; }
  }
  async function counts(at, was, ask, more) {
    // The counts of the days, up to a commit of the main branch.
    let file = was && was.file;
    try {
      const a = await ask(at + '/contents/' + N.FILE + '?ref=' + encodeURIComponent(N.BRANCH), { raw: true, any: true, etag: file && file.etag });
      if (a.status !== 304) { const read = N.read(a.data); file = read && { etag: a.etag, ...read }; }
    } catch (e) { if (e.status !== 404) throw e; file = null; }
    // The commits after it, as one point: now. ends: they are too many to count here.
    let head = null, ends = false;
    const [newest] = (await ask(at + '/commits?per_page=1', { any: true })).data;
    if (file && newest && newest.sha !== file.last) {
      more(1);
      // 404: a history that was written anew does not have the last counted commit.
      const c = (await ask(at + '/compare/' + file.last + '...' + newest.sha + '?per_page=1', { any: true }).catch((e) => { if (e.status !== 404) throw e; return { data: {} }; })).data;
      const changes = c.status === 'ahead' ? N.changesIn(c.files) : null;
      if (changes) head = { day: N.dayOf(newest.commit.committer.date), ...N.sumOf(N.apply(file.files, changes)) };
      ends = !changes;
    }
    return { file, head, ends };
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
      const { why, ...now } = await read(r, kept.get(k));
      // "Forget tokens" or "Clear cache" came in between: nothing comes back.
      if (time === times) {
        kept.set(k, now);
        if (why) failed.set(k, 'Lines and tests not updated: ' + because(why));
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
    when.textContent = mine ? 'Reading ' + going.done + ' of ' + Math.max(going.all, going.done) : failed.get(keyOf(repo)) || (was ? 'Last updated ' + new Date(was.at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Not updated yet');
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
      const today = N.dayOf(s.at), [burn, code] = N.sameDays(N.burnDown(s.issues, today), s.file ? N.everyDay(s.file.points, s.head, s.ends ? null : today) : []);
      if (burn.length) figures.push(chart({ el, title: 'Burn-down', series: [{ key: 'open', name: 'Open' }, { key: 'finished', name: 'Finished' }], points: burn }));
      for (const [title, key] of [['Lines of code', 'lines'], ['Tests', 'tests']]) figures.push(chart({ el, title, series: [{ key }], points: code, none: 'No count in Git yet' }));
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
