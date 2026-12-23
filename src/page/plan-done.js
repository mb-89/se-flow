// What is done of the plan (SPEC R5.x): number and title of each issue that closed as done, for the Plan alone. Nothing else of the
// page holds them. They are read once for each repository, when the Plan is open, and kept on the device; each later visit of the Plan
// asks once for what has changed since, and a poll that sees an issue close or open again tells it. A browser that keeps nothing holds
// them for this visit.
//
//   p: { gh, repoPath, nextLink, load(), store(text), changed(): draw again, failed(error) }
//   of(repo)           [{ number, title }], or null: not read yet
//   see(repo, issue)   an issue of the flow as a poll gave it
//   read(repos)        asks for those not asked yet in this visit
//   forget(repo)       this one, or all of them
'use strict';
const { PACKAGE } = require('./labels.js');

const AGAIN_MS = 60000;            // after a read that failed

function planDone(p) {
  let kept = null;                 // repo -> { at: the newest change read, list: [[number, title]] }
  const asked = new Set();
  const all = () => { if (!kept) { try { kept = JSON.parse(p.load() || '{}'); } catch (e) { kept = {}; } } return kept; };
  const keep = () => p.store(Object.keys(all()).length ? JSON.stringify(kept) : null);
  function put(was, issues) {
    const list = new Map(was.list);
    let at = was.at;
    for (const i of issues) {
      if (i.pull_request) continue;
      if (i.state === 'closed' && !['not_planned', 'duplicate'].includes(i.state_reason)) list.set(i.number, i.title); else list.delete(i.number);
    }
    return { at, list: [...list] };
  }
  async function readOne(repo) {
    const was = all()[repo] || { at: '', list: [] }, got = [];
    let path = p.repoPath(repo) + '/issues?labels=' + encodeURIComponent(PACKAGE) + '&state=closed&per_page=100' + (was.at ? '&since=' + encodeURIComponent(was.at) : '');
    while (path) { const r = await p.gh(path); got.push(...r.data); path = p.nextLink(r.link); }
    if (!asked.has(repo)) return;  // forgotten meanwhile
    // What a poll said meanwhile stands in the record of now.
    all()[repo] = { ...put(all()[repo] || was, got), at: got.reduce((t, i) => (i.updated_at > t ? i.updated_at : t), was.at) };
    keep();
    p.changed();
  }
  return {
    of: (repo) => { const k = all()[repo]; return k ? k.list.map(([number, title]) => ({ number, title })) : null; },
    see(repo, issue) { const k = all()[repo]; if (k) { all()[repo] = put(k, [issue]); keep(); } },
    read(repos) {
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
