// The repositories at the top of the page (SPEC R5.q), as one drop-down. Closed: how many there are, and a light. Open:
// a row for each with its light, one sentence that says why it is not green, a line for each red run on main, what repairs it, and Remove.
// The list itself and what a light means come from the cockpit; this file draws them.
'use strict';

const REPO_RE = /^[\w.-]+\/[\w.-]+$/;
// The colour is never alone: each light has a shape and a word of its own.
const LIGHT = { ok: ['●', 'green'], warn: ['▲', 'yellow'], error: ['■', 'red'], checking: ['○', 'not asked yet'] };

// One owner/name for each line or comma, each once.
function parseRepos(text) {
  const out = [];
  for (const line of String(text || '').split(/[\n,]+/)) { const r = line.trim(); if (r && !out.includes(r)) out.push(r); }
  return out;
}
// What a person types or pastes: owner/name, or an address on GitHub. '' when it is neither.
function repoName(text) {
  const m = /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/)?([\w.-]+\/[\w.-]+?)(?:\.git)?(?:[/?#].*)?$/.exec(String(text || '').trim());
  return m && REPO_RE.test(m[1]) ? m[1] : '';
}

// p: { $, el, repos(), status(repo) -> { state, why, fix: { text, href } or { text, run }, runs: [{ name, href, says, task }], note }, label(repo), remove(repo), add(), opened() }
function repoList(p) {
  const { $, el } = p;
  const box = $('#where'), rows = $('#where .conns'), head = box.querySelector('summary');
  let drawn = '';
  const link = (text, href) => el('a', { href, target: '_blank', rel: 'noopener noreferrer', text });
  const button = (attrs, f) => { const b = el('button', Object.assign({ type: 'button' }, attrs)); b.addEventListener('click', f); return b; };
  function draw() {
    const all = p.repos().map((repo) => Object.assign({ repo, label: p.label(repo) }, p.status(repo)));
    // Drawn again only on a change: a button under the finger stays.
    const now = JSON.stringify(all);
    if (now === drawn) return;
    drawn = now;
    const count = (s) => all.filter((x) => x.state === s).length;
    const states = Object.keys(LIGHT).filter(count);
    const loud = states.length > 1 ? states.filter((s) => s !== 'ok') : states;
    const n = (one, many) => all.length + ' ' + (all.length === 1 ? one : many);
    head.replaceChildren(n('repo', 'repos'), ...loud.map((s) => el('span', { class: 'light', 'data-dot': s, text: LIGHT[s][0] + (s === 'ok' ? '' : ' ' + count(s)) })));
    head.setAttribute('aria-label', n('repository', 'repositories') + (states.length ? ': ' + states.map((s) => count(s) + ' ' + LIGHT[s][1]).join(', ') : ''));
    rows.replaceChildren(...all.map(({ repo, label, state, why, fix, runs = [], note }) => el('li', { class: 'conn', 'data-repo': repo, 'data-state': state },
      el('span', { class: 'light', 'data-dot': state, role: 'img', 'aria-label': LIGHT[state][1], text: LIGHT[state][0] }),
      el('div', {}, el('b', { text: label }), el('span', { class: 'why', text: why }),
        ...runs.map((x) => el('p', { class: 'run' }, link(x.name, x.href), `: ${x.says}${x.task ? ` ${x.task}` : ''}`)), note ? el('p', { class: 'run', text: note }) : null,
        !fix ? null : fix.href ? link(fix.text, fix.href)
          : button({ 'data-act': 'fix', text: fix.text }, () => { box.open = false; fix.run(); })),
      button({ 'data-remove': repo, 'aria-label': 'Remove ' + repo + ' from the list', text: 'Remove' }, () => {
        p.remove(repo);
        say(repo + ' is off the list. Its token stays, so adding it again needs none.');
      }))));
  }
  const say = (text) => { $('#where .said').textContent = text; };
  $('#where [data-act="add"]').addEventListener('click', () => { box.open = false; p.add(); });
  box.addEventListener('toggle', () => { if (box.open) p.opened(); else say(''); });
  document.addEventListener('click', (ev) => { if (box.open && !ev.composedPath().includes(box)) box.open = false; });
  return { draw };
}

module.exports = { repoList, parseRepos, repoName, REPO_RE };
