// Which cases of the page's tests a change reaches, by their ties (SPEC R10.d; ties.js). The change is taken apart into units (outline.js), by a
// comparison of each changed source with its text at the merge base. A case is reached where Chromium saw it run
//   - a function that changed, has a new name, or is gone; or a rule of the look, likewise;
//   - a file whose code outside any function changed: it runs when the page loads that file. So do flow.json and the markup of index.html;
//   - a function that uses the name of a changed, new or gone value, export or function with a name, also in another file that loads it. For a
//     new function that is the only proof: nobody has seen it run. A name that is only written in a text ('--edge') is not followed.
// A function that moved to another file is gone in the one and new in the other. A comment and a line break are no change.
'use strict';
const path = require('node:path');
const { outlines, pair, sha } = require('./outline.js');

const LOOK = 'src/page/look';        // the look of three files is one text in the browser, and one outline here
const LOOKS = ['src/page/tokens.css', 'src/page/look.css', 'src/page/index.html']; // as build.js puts them together
const MARKUP = 'src/page/index.html';
const isPart = (f) => /^(src\/.*\.(js|json|css|html)|flow\.json)$/.test(f); // what the page is built from; not how (build.js, package.json)
const stylesOf = (f, text) => (f.endsWith('.html') ? [...(text || '').matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n') : text || '');
const hashOf = (text) => sha(text.trim());
const isName = (n) => /^(--)?[\w$-]+$/.test(n);
const none = [{ name: '', kind: 'module', up: -1, hash: '', deep: '', uses: [], props: [], loads: [], binds: [] }];

// files: the changed ones; before(f), now(f): the text of a file at the merge base and now, or null; sources: every file under src/ now.
// cases: what ties.js reads. Gives [{ file, name, what, cases: Set of the names of the cases that it reaches }], one for each changed unit.
function changesOf({ files, before, now, sources, cases }) {
  const changed = files.filter(isPart);
  if (!changed.length) return [];
  const was = {}, is = {};
  for (const f of changed) if (!f.endsWith('.css')) { was[f] = before(f); is[f] = now(f); }
  if (changed.some((f) => LOOKS.includes(f))) {
    const look = (read) => LOOKS.map((f) => stylesOf(f, changed.includes(f) ? read(f) : now(f))).join('\n');
    was[LOOK] = look(before);
    is[LOOK] = look(now);
  }
  for (const f of sources) if (/\.js$/.test(f) && !(f in is)) is[f] = now(f);
  const cut = (texts) => { const there = Object.entries(texts).filter(([, t]) => t != null); return outlines(Object.fromEntries(there.map(([f, t]) => [f === LOOK ? `${f}.css` : f, t]))); };
  const old = cut(was), cur = cut(is);
  for (const all of [old, cur]) if (all[`${LOOK}.css`]) all[LOOK] = all[`${LOOK}.css`];
  const unitsOld = (f) => (f in was ? old[f] || none : cur[f] || none), unitsNow = (f) => cur[f] || none;

  // Who uses a name: along the names, over any number of values and files, up to the functions.
  const find = (from, name) => { const at = path.posix.join(path.posix.dirname(from), name); return [at, `${at}.js`, `${at}.json`, `${at}/index.js`].find((f) => cur[f] || f in was); };
  const inside = (units, k, scope) => { for (let u = k; u >= 0; u = units[u].up) if (u === scope) return true; return false; };
  const under = new Map(); // file -> for each unit the names declared in it
  const declared = (f) => { if (!under.has(f)) { const l = unitsNow(f).map((u) => new Set(u.binds)); for (const u of unitsNow(f)) if (u.up >= 0 && u.kind !== 'export') l[u.up].add(u.name); under.set(f, l); } return under.get(f); };
  function usersOf(file, name, scope) {
    const hit = new Set(), seen = new Set(), todo = [{ file, name, scope }];
    const touch = (f, k) => {
      const u = unitsNow(f)[k];
      if (u.kind === 'value') todo.push({ file: f, name: u.name, scope: u.up });
      else if (u.kind === 'export') todo.push({ file: f, name: u.name, scope: -1 });
      else hit.add(`${f}\n${k}`);
    };
    while (todo.length) {
      const t = todo.pop(), key = `${t.file}\n${t.name}\n${t.scope}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (t.scope >= 0) {
        unitsNow(t.file).forEach((u, k) => {
          if (!u.uses.includes(t.name) || !inside(unitsNow(t.file), k, t.scope)) return;
          // The same name again nearer to its use is another one.
          for (let up = k; up !== t.scope; up = unitsNow(t.file)[up].up) if (declared(t.file)[up].has(t.name)) return;
          touch(t.file, k);
        });
        continue;
      }
      for (const f of Object.keys(cur)) {
        unitsNow(f).forEach((u, k) => {
          const has = t.name === '*' || u.props.includes(t.name);
          if (u.from && find(f, u.from[0]) === t.file) {
            if (u.from[1] === t.name || t.name === '*') touch(f, k);
            else if (u.from[1] === '*') unitsNow(f).forEach((x, i) => { if (x.uses.includes(u.name) && x.props.includes(t.name) && inside(unitsNow(f), i, u.up)) touch(f, i); });
          } else if (has && u.loads.some((l) => find(f, l) === t.file)) touch(f, k);
        });
      }
    }
    return hit;
  }

  // Each changed unit: what it is, and the places of units that prove it, at the merge base (`o`) and now (`n`).
  const items = [];
  for (const f of Object.keys(was)) {
    const a = old[f] || none, b = cur[f] || none, to = pair(a, b), from = new Map([...to].map(([x, y]) => [y, x]));
    const item = (u, what, proof, users) => items.push({ file: f, name: nameOf(f, users === false ? a : b, u), what, proof: new Set(proof), units: users === false ? a : b, at: u });
    const runs = (u) => ['function', 'module', 'rule'].includes(u.kind);
    // What stands in a new function, or in a gone one, runs only with it.
    const within = (l, u, paired) => u.up > 0 && l[u.up].kind === 'function' && !paired(u.up);
    b.forEach((u, k) => {
      if (within(b, u, (x) => from.has(x))) return undefined;
      const x = from.has(k) ? a[from.get(k)] : null;
      if (x && x.hash === u.hash && x.name === u.name) return undefined;
      if (x && x.kind === u.kind && runs(u)) return item(k, x.name === u.name ? 'changed' : 'renamed', [`o${f}\n${from.get(k)}`, `n${f}\n${k}`]);
      // A function with no name of its own stands in the text around it, which changed too. A new rule has no name that anyone uses.
      const users = u.kind === 'rule' || !isName(u.name) && u.name !== '*' ? [] : usersOf(f, u.name, u.kind === 'export' ? -1 : u.up);
      return item(k, x ? 'changed' : 'new', [...[...users].map((h) => `n${h}`), ...(runs(u) ? [`n${f}\n${k}`] : []), ...(x && runs(x) ? [`o${f}\n${from.get(k)}`] : [])]);
    });
    a.forEach((u, k) => {
      if (to.has(k) || within(a, u, (x) => to.has(x))) return;
      const up = to.get(u.up), users = isName(u.name) || u.name === '*' ? (u.kind === 'export' ? usersOf(f, u.name, -1) : up != null ? usersOf(f, u.name, up) : []) : [];
      item(k, 'gone', [...[...users].map((h) => `n${h}`), ...(runs(u) ? [`o${f}\n${k}`] : [])], false);
    });
  }

  // From the units that a case ran, in the text that it ran, to those of the merge base and of now.
  const maps = new Map(), hashes = new Map();
  const hashIn = (side, f) => { const k = side + f; if (!hashes.has(k)) { const t = side === 'o' && f in was ? was[f] : f in is ? is[f] : now(f); hashes.set(k, t == null ? '' : hashOf(t)); } return hashes.get(k); };
  const toSide = (side, f, ran) => {
    const key = `${side}${f}\n${ran.text}`;
    if (!maps.has(key)) maps.set(key, hashIn(side, f) === ran.text ? null : pair(ran.units, side === 'o' ? unitsOld(f) : unitsNow(f)));
    return maps.get(key);
  };
  const wanted = new Map();
  for (const i of items) { i.cases = new Set(); for (const p of i.proof) wanted.set(p, [...(wanted.get(p) || []), i]); }
  const asked = new Set([...wanted.keys()].map((p) => p.slice(1, p.indexOf('\n'))));
  for (const c of cases) {
    for (const [f, ran] of Object.entries(c.files)) {
      if (!asked.has(f)) continue;
      for (const side of ['o', 'n']) {
        const map = toSide(side, f, ran);
        for (const k of ran.ran) for (const i of wanted.get(`${side}${f}\n${map ? map.get(k) : k}`) || []) i.cases.add(c.name);
      }
    }
  }
  // An export says nothing that its value does not say, and a changed value inside a changed one neither.
  return items.filter((i) => i.units[i.at].kind !== 'export' || i.cases.size).map(({ file, name, what, cases: got }) => ({ file, name, what, cases: got }));
}

// The name of a unit with the names around it: `startCockpit > enqueue`.
function nameOf(file, units, k) {
  if (k === 0) return file === MARKUP ? 'the markup of the page' : file.endsWith('.js') ? 'the code outside its functions' : 'the file';
  const names = [];
  for (let u = k; u > 0; u = units[u].up) names.unshift(units[u].name || 'a function');
  return names.join(' > ');
}

module.exports = { changesOf, isPart, LOOK, LOOKS, MARKUP };
