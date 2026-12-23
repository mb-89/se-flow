// What is done of the plan (SPEC R5.x): number, title and ID of each issue that closed as done, for the Plan alone. Nothing else of the
// page holds them. They are read once for each repository, when the Plan is open, and kept on the device; each later visit of the Plan
// asks once for what has changed since, and a poll that sees an issue close or open again tells it. A browser that keeps nothing holds
// them for this visit.
//
//   p: { gh, repoPath, nextLink, load(): what was stored, store(text), wait(): so many ms nothing may be asked, changed(): draw again,
//     failed(error) }
//   of(repo)           [{ number, title, pid }], or null: not read yet
//   see(repo, issue)   an issue of the flow as a poll gave it
//   read(repos)        asks for those not asked yet in this visit; while GitHub wants the page to wait, after that
//   forget(repo)       this one, or all of them
'use strict';
const { PACKAGE } = require('./labels.js');
const { dropped } = require('../card.js');
const { packageId } = require('../order.js');

const AGAIN_MS = 60000;            // after a read that failed

function planDone(p) {
  let kept = null;                 // repo -> { at: the newest change read, list: [[number, title, ID]] }
  let later = null;                // the end of a wait
  const asked = new Set();
  // A record of another shape is not one: it is read anew.
  const fits = (k) => !!k && typeof k.at === 'string' && Array.isArray(k.list) && k.list.every(Array.isArray);
  const all = () => { if (!kept) kept = Object.fromEntries(Object.entries(p.load()).filter(([, k]) => fits(k))); return kept; };
  const keep = () => p.store(Object.keys(all()).length ? JSON.stringify(kept) : null);
  function put(was, issues) {
    const list = new Map(was.list.map((x) => [x[0], x]));
    for (const i of issues) {
      if (i.pull_request) continue;
      if (i.state === 'closed' && !dropped(i.state_reason)) list.set(i.number, [i.number, i.title, packageId(i)]); else list.delete(i.number);
    }
    return { at: was.at, list: [...list.values()] };
  }
  const again = () => { if (!later) later = setTimeout(() => { later = null; p.changed(); }, p.wait() + 1); };
  async function readOne(repo) {
    const was = all()[repo] || { at: '', list: [] }, got = [];
    let path = p.repoPath(repo) + '/issues?labels=' + encodeURIComponent(PACKAGE) + '&state=closed&per_page=100' + (was.at ? '&since=' + encodeURIComponent(was.at) : '');
    while (path) { if (p.wait() > 0) { asked.delete(repo); again(); return; } const r = await p.gh(path); got.push(...r.data); path = p.nextLink(r.link); }
    if (!asked.has(repo)) return;  // forgotten meanwhile
    // What a poll said meanwhile stands in the record of now.
    all()[repo] = { ...put(all()[repo] || was, got), at: got.reduce((t, i) => (i.updated_at > t ? i.updated_at : t), was.at) };
    keep();
    p.changed();
  }
  return {
    of: (repo) => { const k = all()[repo]; return k ? k.list.map(([number, title, pid]) => ({ number, title, pid })) : null; },
    see(repo, issue) { const k = all()[repo]; if (k) { all()[repo] = put(k, [issue]); keep(); } },
    read(repos) {
      if (p.wait() > 0) { if (repos.some((r) => !asked.has(r))) again(); return; }
      for (const repo of repos) {
        if (asked.has(repo)) continue;
        asked.add(repo);
        readOne(repo).catch((e) => { setTimeout(() => { asked.delete(repo); p.changed(); }, AGAIN_MS); p.failed(e); });
      }
    },
    forget(repo) { if (repo) { delete all()[repo]; asked.delete(repo); } else { kept = {}; asked.clear(); } keep(); },
  };
}

module.exports = { planDone };
