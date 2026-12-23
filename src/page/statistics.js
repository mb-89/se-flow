// The tab Statistics (SPEC R5.e): the burn-down, the lines of code and the tests of a repository over time (src/statistics.js). It
// asks GitHub only when the person clicks Update, and keeps the last numbers on the device.
//
// A click asks: the file that the command `statistics` writes (with its ETag), the issues (100 a call; later only those that changed), the
// newest commit, and, where the file ends before it, one comparison. That one comes compressed, with 300 files at most: where it is not
// whole, the lines and the tests end at the last day of the file, and their charts say so.
'use strict';
const N = require('../statistics.js');
const STORE = require('./store.js');
const { chart } = require('./chart.js');
const { PACKAGE } = require('./labels.js');

const SHAPE = 2;                  // of what is kept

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
    const ask = async (path, o) => { try { return await gh(path, o); } finally { said.done += 1; tell(); } };
    const more = (n) => { said.all += n; tell(); };
    const lastPage = (link) => { const m = /[?&]page=(\d+)[^>]*>;\s*rel="last"/.exec(link || ''); return m ? Number(m[1]) : 1; };
    // The issues.
    const issues = { ...(was && was.issues) };
    let since = (was && was.since) || '';
    more(3);
    for (let path = at + '/issues?state=all&labels=' + encodeURIComponent(PACKAGE) + '&sort=updated&direction=asc&per_page=100' + (since ? '&since=' + encodeURIComponent(since) : ''), first = true; path; first = false) {
      const a = await ask(path);
      if (first) more(lastPage(a.link) - 1);
      for (const i of a.data) if (!i.pull_request) { issues[i.number] = N.issueOf(i); if (i.updated_at > since) since = i.updated_at; }
      path = p.nextLink(a.link);
    }
    // The counts of the days, up to a commit of the main branch.
    let file = was && was.file;
    try {
      const a = await ask(at + '/contents/' + N.FILE + '?ref=' + encodeURIComponent(N.BRANCH), { raw: true, etag: file && file.etag });
      if (a.status !== 304) { const counts = N.read(a.data); file = counts && { etag: a.etag, ...counts }; }
    } catch (e) { if (e.status !== 404) throw e; file = null; }
    // The commits after it, as one point: now. ends: they are too many to count here.
    let head = null, ends = false;
    const [newest] = (await ask(at + '/commits?per_page=1')).data;
    if (file && newest && newest.sha !== file.last) {
      more(1);
      // 404: a history that was written anew does not have the last counted commit.
      const c = (await ask(at + '/compare/' + file.last + '...' + newest.sha + '?per_page=1').catch((e) => { if (e.status !== 404) throw e; return { data: {} }; })).data;
      const changes = c.status === 'ahead' ? N.changesIn(c.files) : null;
      if (changes) head = { day: N.dayOf(newest.commit.committer.date), ...N.sumOf(N.apply(file.files, changes)) };
      ends = !changes;
    }
    return { shape: SHAPE, at: Date.now(), issues, since, file, head, ends };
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
      const today = N.dayOf(s.at), [burn, code] = N.sameDays(N.burnDown(s.issues, today), s.file ? N.everyDay(s.file.points, s.head, s.ends ? null : today) : []);
      if (burn.length) figures.push(chart({ el, title: 'Burn-down', series: [{ key: 'open', name: 'Open' }, { key: 'finished', name: 'Finished' }], points: burn }));
      for (const [title, key] of [['Lines of code', 'lines'], ['Tests', 'tests']]) figures.push(chart({ el, title, series: [{ key }], points: code, none: 'No count in Git yet' }));
    }
    charts.replaceChildren(...figures.map((f) => f.fig));
    for (const f of figures) f.draw();
  }
  // The tab opens, or another repository: what the device has shows, and GitHub is not asked.
  async function show() { draw(); await load(repo); if (!root.hidden) draw(); }
  // "Clear cache" and "Forget tokens" take these numbers too.
  async function forget() { kept.clear(); try { await db.stateDo('readwrite', (st) => st.clear()); } catch (e) { /* none there */ } if (!root.hidden) draw(); }

  button.addEventListener('click', update);
  let width = 0;
  new ResizeObserver(() => { if (charts.clientWidth && charts.clientWidth !== width) { width = charts.clientWidth; for (const f of figures) f.draw(); } }).observe(charts);
  return { show, forget };
}

module.exports = { statistics };
