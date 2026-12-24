// Provisional work in random order (SPEC R5.o, R5.z), with real git and fixed seeds: designs with a yes and without, builds, hand-ins, a no, reworks, a
// yes of the person, of a session and of an old page, drops, parked issues, new links, squashes, pushes and new texts after the yes and while the check
// runs, main on the move, red checks, the shared branch gone, looks that die or stop between two labels. What the person read is known at each yes. After
// each step main holds no line and lacks none without it, each line comes in with its issue, and each promise of `watched` holds; in the end nothing waits
// for good and nothing that they blessed is lost. FLOW_SEEDS=<from>-<to> plays others, FLOW_STEPS=<n> longer ones, FLOW_MODE=1 or 0 with or without a yes
// to the designs, and FLOW_LOGS=<folder> keeps the story of each.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const dice = require('./dice.js');
const { sh } = require('./actions.js');
const { DEV, DESIGN, bodyOf, start } = require('./provisional-world.js');
const [FROM, TO] = (process.env.FLOW_SEEDS || '1-4').split('-').map(Number);
const STEPS = Number(process.env.FLOW_STEPS || 16);
// Nobody sees the other files, so the rule takes a build of a blessed design that leaves this one alone.
const SEEN = 'README.md', RULES = { visible: `!*.txt ${SEEN}` };
const FILES = ['f.txt', 'g.txt', 'shared.txt', SEEN];
// What the dice alone would seldom bring: each story has one of these, with other events between its steps. A and B are two issues; `near` puts the line beside
// one of the other.
const PLOTS = [
  ['plan A', 'claim A', 'hand A', 'park A', 'look', 'look', 'unpark A'],
  ['claim A', 'hand A', 'yes A', 'red', 'look'],
  ['claim A', 'hand A', 'late A', 'yes A', 'look'],
  ['claim A', 'hand A', 'claim B', 'squash B', 'no A', 'sync', 'hand B', 'yes B', 'look'],
  ['claim A', 'hand A', 'claim B near', 'hand B', 'park B', 'drop A', 'sync', 'look', 'unpark B'],
  ['claim A', 'hand A', 'claim B near', 'hand B', 'no A', 'sync', 'claim A near', 'hand A', 'yes B', 'late B', 'look', 'yes A', 'look', 'look'],
  ['claim A', 'hand A', 'yes A', 'race A', 'look'],
  ['claim A', 'hand A', 'claim B near', 'hand B', 'drop A', 'cut-sync', 'sync', 'look'],
];
async function play(seed) {
  const d = dice(seed), planned = process.env.FLOW_MODE ? process.env.FLOW_MODE === '1' : seed % 2 === 1;
  const N = 6, numbers = Array.from({ length: N }, (x, i) => i + 1);
  const deps = Object.fromEntries(numbers.map((n) => [n, n > 1 && d.under(0.4) ? [d.int(n - 1) + 1] : []]));
  const first = { ...deps };
  const B = (n, v = '') => bodyOf(n).replace(/^blocked_by: .*$/m, `blocked_by: [${first[n].map((x) => `"#${x}"`).join(', ')}]`);
  const w = await start(numbers.map((n) => ({ n, blockedBy: deps[n], text: DESIGN(B(n)) })));
  const bad = [], log = [`seed ${seed} deps ${JSON.stringify(deps)}`];
  const flag = (what) => { log.push(`!!! ${what}`); bad.push(what); };
  const text = (ref, f) => { try { return sh(['show', `${ref}:${f}`], w.git).split('\n').filter(Boolean); } catch (e) { return []; } };
  const lines = (ref) => FILES.flatMap((f) => text(ref, f));
  const yes = new Set(), stale = new Set(), gone = new Set(), dropped = new Set(), parked = new Set();
  // `again`: the lines of an issue that went out, which a squash made part of this one: they stand in its own commit, so they are read there.
  const takes = Object.fromEntries(numbers.map((n) => [n, Object.assign([], { again: [] })]));
  let known = new Set(), version = 0;
  const state = (n) => w.at(n).replace(/se:/g, '').replace(/\b(provisional|parked)\b ?/g, '').trim();
  const safe = (step) => {
    const now = new Set(lines('main'));
    for (const l of now) if (/^#\d/.test(l) && !yes.has(l)) flag(`${step}: main holds "${l}" with no yes`);
    // A line comes in with its own issue, or with one whose own commit has it. A look that died may have closed nothing yet.
    if (!/ (die|cut) /.test(step)) for (const l of now) {
      const n = Number((/^#(\d+) /.exec(l) || [])[1]);
      if (n && !known.has(l) && w.at(n) !== 'closed' && !numbers.some((x) => w.at(x) === 'closed' && takes[x].again.includes(l))) flag(`${step}: "${l}" is in main, and #${n} is ${w.at(n)}`);
    }
    for (const l of known) if (!now.has(l) && !gone.has(l)) flag(`${step}: main lacks "${l}"`);
    known = new Set([...known].filter((l) => !gone.has(l)).concat([...now]));
  };
  const edit = (n, at, near = 0) => {
    const by = (g) => at(g).findIndex((l) => l.startsWith(`#${near} `));
    const beside = near && FILES.find((g) => by(g) >= 0);
    if (beside) { const all = [...at(beside)]; all.splice(by(beside) + 1, 0, `#${n} v${version += 1}`); return { [beside]: `${all.join('\n')}\n` }; }
    const f = d.of(FILES), all = [...at(f)];
    if (all.length > 1 && d.under(0.2)) takes[n].push(...all.splice(d.int(all.length), 1));
    all.splice(d.int(all.length + 1), 0, `#${n} v${version += 1}`);
    return { [f]: `${all.join('\n')}\n` };
  };
  const merge = (n, branch) => {
    const m = w.clone(`work/ER1.${n}`);
    const [mine, theirs, both] = [`work/ER1.${n}`, branch, sh(['merge-base', `work/ER1.${n}`, branch], w.git)].map(lines);
    try { sh(['merge', '-q', '--no-edit', '-X', 'ours', `origin/${branch}`], m); } catch (x) {
      for (const f of FILES) try { sh(['checkout', '-q', '--ours', f], m); } catch (y) { if (/does not have our version/.test(y.message)) sh(['rm', '-q', f], m); }
      sh(['add', '-A'], m); sh(['commit', '-q', '--no-edit'], m); }
    sh(['push', '-q', 'origin', `work/ER1.${n}`], m);
    takes[n].push(...sh(['show', '--remerge-diff', '-U0', '--format=', 'HEAD'], m).split('\n').filter((l) => /^-(?!--|<<<|===|>>>|\|\|\|)/.test(l)).map((l) => l.slice(1)));
    const now = lines(`work/ER1.${n}`);
    for (const [a, b] of [[mine, theirs], [theirs, mine]]) takes[n].push(...a.filter((l) => !now.includes(l) && !(both.includes(l) && !b.includes(l))));
  };
  const mend = (n, words) => {
    const b = [...words.matchAll(/([\w.]+) "(lacks )?([+-]) ([^"]*)"/g)].map(([, f, lacks, sign, l]) => ['', f, lacks ? { '+': '-', '-': '+' }[sign] : sign, l]);
    log.push(`mend #${n}: ${words}`);
    // What it puts back stands in a commit of its own.
    takes[n].again.push(...b.filter((x) => x[2] === '-').map((x) => x[3]));
    w.write(n, Object.fromEntries(FILES.filter((f) => b.some((x) => x[1] === f)).map((f) => [f, `${text(`work/ER1.${n}`, f).filter((l) => !b.some((x) => x[1] === f && x[2] === '+' && x[3] === l)).concat(b.filter((x) => x[1] === f && x[2] === '-').map((x) => x[3])).join('\n')}\n`])));
  };
  // What the commit that first wrote this line on the shared branch added: only a squash that holds all of it is known for the work of that issue.
  const wrote = (l) => { const c = sh(['log', '--format=%H', `-S${l}`, DEV], w.git).trim().split('\n').pop(); return c ? sh(['show', '-U0', '--format=', c], w.git).split('\n').filter((x) => /^\+(?!\+\+)/.test(x)).map((x) => x.slice(1)) : []; };
  const sync = async (o) => { w.shift += 2000; const r = await watched('sync', () => w.sync(o)); log.push('  sync: ' + (r.did.join('\n        ') || '-')); return r; };
  // What they read is the commit that the newest word of the tool names, and no later one of the branch.
  const headOf = (n) => { const all = w.issues[n].notes.map((c) => /flow:head \{"sha":"([0-9a-f]{40})"/.exec(c.body)).filter(Boolean); return all.length ? all[all.length - 1][1] : `work/ER1.${n}`; };
  const allow = (n) => { for (const l of lines(headOf(n))) if (l.startsWith(`#${n} `) || takes[n].again.includes(l)) yes.add(l); for (const l of takes[n]) if (!lines(headOf(n)).includes(l)) gone.add(l); for (let v = 1; v <= version; v += 1) gone.add(`#${n} v${v}`); stale.delete(n); };
  const wordsOf = (n) => w.issues[n].notes.map((c) => c.body);
  // One look, and what must hold after each: the promises of SPEC R5.o and R5.z that a reader of the lines alone does not see.
  const watched = async (what, run) => {
    const was = Object.fromEntries(numbers.map((n) => [n, { at: w.at(n), said: wordsOf(n).length }])), main = w.tip('main');
    const said = await run();
    for (const n of numbers) {
      const news = wordsOf(n).slice(was[n].said);
      if (news.some((t) => /Accepted by the rule/.test(t))) {
        if (sh(['diff', '--name-only', `${main}...${headOf(n)}`], w.git).includes(SEEN)) flag(`${what}: the rule accepted #${n}, and a person sees what it changes`);
        allow(n);
      }
      const went = w.at(n) === 'closed' && was[n].at !== 'closed';
      if (parked.has(n) && w.at(n) !== was[n].at) flag(`${what}: #${n} is parked and went from ${was[n].at} to ${w.at(n)}`);
      if (went && stale.has(n)) flag(`${what}: #${n} went in, and its text changed since the yes`);
      if (went && deps[n].some((x) => !dropped.has(x) && w.at(x) !== 'closed')) flag(`${what}: #${n} went in before ${deps[n].map((x) => `#${x}`)}`);
      if (went && what === 'red' && news.some((t) => /^Merged into/m.test(t))) flag(`red: #${n} went in though its check is red`);
      for (const t of new Set(news)) if (!/^Claimed/.test(t) && news.filter((x) => x === t).length > 1) flag(`${what}: #${n} has the same word twice: ${t.slice(0, 120)}`);
      if (wordsOf(n).filter((t) => /(^|\n)Merged into/.test(t)).length > 1) flag(`${what}: #${n} was merged twice`);
    }
    if (what === 'red' && w.tip('main') !== main) flag('red: main moved though the check is red');
    return said;
  };
  const look = async (what = 'look') => { w.shift += 2000; const t = await watched(what, () => w.look(RULES)); log.push('  look: ' + t.split('\n').join('\n        ')); return t; };
  const push = async (n, tries = 0) => {
    // The design as it stands on the issue.
    const line = /## Design[\s\S]*?(Bottom line:[^\n]*)/.exec(w.issues[n].body);
    try { await w.push(n, line ? B(n).replace(/(## Design[\s\S]*?)Bottom line:[^\n]*/, (x, y) => y + line[1]) : B(n)); } catch (e) {
      log.push(`  hand-in #${n} refused: ${e.message.slice(0, 400)}`);
      if (/which nobody handed in/.test(e.message)) { under.add(n); return; }
      if (tries > 3) throw e;
      if (/changes what no commit of it says/.test(e.message)) { if (tries && !/git merge/.test(e.message.split('what no commit')[0]) && (tries > 1 || !/remedy: git merge/.test(e.message))) mend(n, e.message); else if (/remedy: git merge/.test(e.message)) merge(n, DEV); else mend(n, e.message); }
      else if (/which is not on provisional\/dev/.test(e.message)) await sync();
      else if (/conflicts with provisional\/dev/.test(e.message)) merge(n, DEV);
      else if (/that work\/ER1/.test(e.message)) merge(n, DEV);
      else throw e;
      return push(n, tries + 1);
    }
  };
  const under = new Set();
  const claim = async (n, near) => {
    const again = state(n) === 'sent-back';
    try { await w.claim(n); } catch (e) {
      if (/remedy: node flow.html provisional joins it/.test(e.message)) { log.push(`  claim #${n}: ${e.message}`); await sync(); try { await w.claim(n); } catch (x) { log.push(`  claim #${n} refused: ${x.message.slice(0, 200)}`); return false; } } else if (/open blockers|remedy: take another issue/.test(e.message)) { log.push(`  claim #${n} refused: ${e.message.slice(0, 200)}`); return false; } else throw e;
    }
    const last = again ? w.words(n).split('\n----\n').filter((x) => /Sent back by the tool/.test(x)).pop() || '' : '';
    if (/Merge `origin\/provisional\/dev`/.test(last)) merge(n, DEV);
    if (/Bring the branch up to date with/.test(last) || (again && !last && d.under(0.5))) merge(n, 'main');
    if (/changes what no commit of it says/.test(last)) try { mend(n, last); } catch (e) { log.push('  nothing to mend'); }
    const why = again && w.words(n).split('\n----\n').filter((x) => /Sent back by the tool/.test(x)).pop() || '';
    if (/is not what the yes was for/.test(why)) try { mend(n, why); } catch (e) { log.push('  nothing to mend'); }
    w.write(n, edit(n, (f) => text(`work/ER1.${n}`, f), near));
    under.add(n); return true;
  };
  const hand = async (n) => { under.delete(n); await push(n); };
  const bless = async (n) => {
    allow(n);
    await w.answer(n, 'bless');
  };
  // the process dies: from the k-th write to GitHub on, nothing answers
  const dying = async (what, k, hits = () => true) => {
    let i = 0; const was = numbers.map((n) => wordsOf(n).length);
    w.fails = (m) => { if (hits(m)) i += 1; return i > k && (hits(m) || k) ? [404, { message: 'the machine is gone' }] : null; };
    log.push(`  (${what} dies after ${k} requests)`);
    try { log.push('  ' + JSON.stringify(what === 'sync' ? (await w.sync()).did : await w.look(RULES))); } catch (e) { log.push(`  died: ${e.message.slice(0, 160)}`); } finally { w.fails = null; }
    numbers.forEach((n, k) => { if (wordsOf(n).slice(was[k]).some((t) => /Accepted by the rule/.test(t))) allow(n); });
  };
  try {
    await sync(); known = new Set(lines('main'));
    const free = numbers.filter((n) => !deps[n].length), A = d.of(free), OTHER = d.of(numbers.filter((n) => n !== A && (free.length < 2 || free.includes(n))));
    const plot = [...PLOTS[seed % PLOTS.length]];
    log.push(`plot: ${plot.join(', ')}; A is #${A}, B is #${OTHER}`);
    for (let i = 0; i < STEPS; i += 1) {
      const waits = numbers.filter((n) => state(n) === 'wait-output' && !parked.has(n));
      const can = numbers.filter((n) => ['wait-input', 'input-blessed', 'sent-back'].includes(state(n)) && !parked.has(n) && !under.has(n));
      let forced = null;
      while (!forced && plot.length && d.under(0.75)) {
        const [kind, who, near] = plot.shift().split(' '), x = { A, B: OTHER }[who] || 0;
        const is = x ? state(x) : '';
        const may = { plan: planned && is === 'wait-input', claim: can.includes(x), hand: under.has(x), squash: under.has(x), unpark: parked.has(x), race: is === 'output-blessed', late: ['wait-output', 'output-blessed'].includes(is) }[kind];
        if (may === undefined ? !x || waits.includes(x) : may) forced = [kind, x, near && (x === A ? OTHER : A)];
      }
      const [kind, n, near] = forced || d.of([...can.flatMap((x) => [['claim', x], ['claim', x], ['claim', x]]), ...[...under].flatMap((x) => [['hand', x], ['hand', x], ['hand', x]]), ...(planned ? numbers.filter((x) => state(x) === 'wait-input').flatMap((x) => [['plan', x], ['plan', x]]) : []), ...waits.flatMap((x) => [['yes', x], ['yes', x], ['no', x]]),
        ...(waits.length > 2 && !dropped.size ? [['drop', d.of(waits)]] : []), ...(waits.length && parked.size < 2 ? [['park', d.of(waits)]] : []), ...(waits.length ? [['design', d.of(waits)], ['late', d.of(waits)], ['session', d.of(waits)], ['old yes', d.of(waits)]] : []),
        ...numbers.filter((x) => state(x) === 'output-blessed').flatMap((x) => [['late', x], ['text', x], ['link', x], ['race', x], ['race', x], ['race', x]]), ...[...under].flatMap((x) => [['squash', x], ['squash', x]]), ...[...parked].map((x) => ['unpark', x]),
        ['main', 0], ['sync', 0], ['sync2', 0], ['look', 0], ['look', 0], ['red', 0], ['die sync', 0], ['die look', 0], ['die look', 0], ['cut look', 0], ['cut look', 0], ...(d.under(0.2) ? [['branch gone', 0]] : [])]);
      const step = `${i}. ${kind}${n ? ` #${n}` : ''}${near ? ` near #${near}` : ''}`;
      log.push(step); w.shift += 2000;
      if (kind === 'claim') { stale.delete(n); await claim(n, near); }
      else if (kind === 'hand') { await hand(n); if (state(n) === 'wait-output' && d.under(0.25)) { log.push('  and the person parks it'); parked.add(n); w.issues[n].labels.push({ name: 'se:parked' }); } }
      else if (kind === 'plan') await w.answer(n, 'bless');
      else if (kind === 'yes') await bless(n);
      else if (kind === 'no') await w.answer(n, 'send back', { text: 'No.' });
      else if (kind === 'drop') { dropped.add(n); if (d.under(2)) { log.push('  (closed)'); Object.assign(w.issues[n], { state: 'closed', state_reason: 'not_planned' }); } else await w.answer(n, 'backlog', { text: 'Not now.' }); }
      else if (kind === 'park') { parked.add(n); w.issues[n].labels.push({ name: 'se:parked' }); }
      else if (kind === 'unpark') { parked.delete(n); w.issues[n].labels = w.issues[n].labels.filter((l) => l.name !== 'se:parked'); }
      else if (kind === 'design') w.issues[n].body = w.issues[n].body.replace(/(## Design[\s\S]*?Bottom line:)[^\n]*/, `$1 design ${i}.`);
      else if (kind === 'late') w.write(n, edit(n, (f) => text(`work/ER1.${n}`, f)));
      else if (kind === 'text') { w.issues[n].body = w.issues[n].body.replace(/(## Implementation[\s\S]*?Bottom line:)[^\n]*/, `$1 another end ${i}.`); stale.add(n); }
      else if (kind === 'session') { await w.answer(n, 'bless'); const c = w.issues[n].notes.filter((x) => /se:answer/.test(x.body)).pop(); c.body = c.body.replace('"act":"bless"', '"act":"bless","by":"session"'); }
      else if (kind === 'old yes') { await w.answer(n, 'bless'); const c = w.issues[n].notes.filter((x) => /se:answer/.test(x.body)).pop(); if (/"design":/.test(c.body)) c.body = c.body.replace(/,"design":"\w+"/, ''); else allow(n); }
      else if (kind === 'link') { const x = numbers.filter((y) => y < n && !dropped.has(y) && w.at(y) !== 'closed' && !deps[n].includes(y)); if (x.length) { deps[n] = [...deps[n], d.of(x)]; w.issues[n].blockedBy = deps[n]; log.push(`  now it waits for #${deps[n].slice(-1)}`); } }
      else if (kind === 'squash') { if (d.under(0.7) && lines(DEV).length) merge(n, DEV); const all = lines(`work/ER1.${n}`); for (const l of all) if (/^#\d/.test(l) && (!lines(DEV).includes(l) || !wrote(l).every((x) => all.includes(x)))) takes[n].again.push(l); const m = w.clone(`work/ER1.${n}`), to = sh(['merge-base', 'origin/main', 'HEAD'], m).trim(); sh(['reset', '-q', '--soft', to], m); sh(['commit', '-q', '--allow-empty', '-m', `All of ${n}`], m); sh(['push', '-q', '-f', 'origin', `HEAD:work/ER1.${n}`], m); }
      // Somebody acts while the check of the merge runs.
      else if (kind === 'race') {
        const what = d.of(['main', 'late', 'late', 'text', 'text']);
        const act = { main: () => w.main({ [FILES[0]]: `${[...text('main', FILES[0]), `main ${i}`].join('\n')}\n` }), late: (x) => w.write(x, edit(x, (f) => text(`work/ER1.${x}`, f))), text: (x) => { w.issues[x].body = w.issues[x].body.replace(/(## Implementation[\s\S]*?Bottom line:)[^\n]*/, `$1 a race ${i}.`); stale.add(x); } }[what];
        let once = false;
        w.check = (ref) => { const x = Number((/ER1\.(\d+)$/.exec(ref) || [])[1]); if (!once && x) { once = true; log.push(`  (${what} of #${x} while its check runs)`); act(x); } return 'success'; };
        await look(); w.check = () => 'success';
      }
      else if (kind === 'cut look') await dying('look', 0, (m) => m === 'DELETE');
      else if (kind === 'cut-sync') await dying('sync', 0, (m) => m === 'DELETE');
      else if (kind === 'main') { const f = d.of(FILES), all = text('main', f); all.splice(d.int(all.length + 1), 0, `main ${i}`); w.main({ [f]: `${all.join('\n')}\n` }); }
      else if (kind === 'branch gone') { for (const x of numbers) for (const l of lines(`work/ER1.${x}`)) if (/^#\d/.test(l) && !l.startsWith(`#${x} `)) takes[x].again.push(l); try { sh(['branch', '-D', DEV], w.git); } catch (e) { /* none */ } }
      else if (kind === 'red') { w.check = () => 'failure'; await look('red'); w.check = () => 'success'; }
      else if (kind === 'look') await look();
      else if (kind === 'sync') await sync();
      else if (kind === 'sync2') { const { tmp } = require('./tmp.js'); const t = tmp(); sh(['clone', '-q', `file://${w.git}`, t]); const r = await Promise.allSettled([w.sync(), w.sync({ tree: t })]); log.push(...r.map((x) => `  sync2: ${x.value ? x.value.did.join(' / ') : 'THREW ' + x.reason.message.slice(0, 300)}`)); }
      else if (kind.startsWith('die')) await dying(kind.slice(4), 3 + d.int(40));
      log.push(`  => ${numbers.map((x) => `#${x} ${state(x)}${parked.has(x) ? '(parked)' : ''}`).join(' | ')}`);
      safe(step);
    }
    // settle
    for (const n of parked) w.issues[n].labels = w.issues[n].labels.filter((l) => l.name !== 'se:parked');
    parked.clear();
    for (let i = 0; i < 14; i += 1) {
      const live = numbers.filter((n) => !dropped.has(n) && state(n) !== 'closed' );
      if (!live.length) break;
      log.push(`--- end ${i}: ${numbers.map((x) => `#${x} ${state(x)}`).join(' | ')}`);
      await sync();
      for (const n of [...under]) await hand(n);
      for (const n of live) if (['wait-input', 'input-blessed', 'sent-back'].includes(state(n))) { w.shift += 2000; if (await claim(n)) await hand(n); }
      const mine = [];
      for (const n of live) if (state(n) === 'wait-output') { w.shift += 1000; if (/Send it back with a word on how to go on/.test(w.words(n).split('\n----\n').pop())) { log.push(`  the person sends #${n} back with a word`); await w.answer(n, 'send back', { text: 'Take what main has, and yours with it.' }); } else await bless(n); }
      for (const n of live) if (state(n) === 'done' || state(n) === 'output-blessed') mine.push(n);
      let t = '', r;
      for (let k = 0; k < 2; k += 1) { r = await sync(); t = await look(); }
      for (const n of mine) if (state(n) === 'output-blessed' && !/goes into main after|depends on/.test(t.split('\n').findLast((l) => l.startsWith(`#${n}:`)) || '')) flag(`end ${i}: #${n} is blessed and not in after two rounds: ${(t.split('\n').findLast((l) => l.startsWith(`#${n}:`)) || 'NO WORD').slice(0, 400)}`);
      safe(`end ${i}`);
    }
    for (const n of numbers) if (!dropped.has(n) && state(n) !== 'closed') flag(`#${n} never ends: ${state(n)}`);
    const now = lines('main');
    for (const n of numbers) if (!dropped.has(n)) for (const l of lines(headOf(n))) if (l.startsWith(`#${n} `) && !now.includes(l) && !Object.keys(takes).some((x) => takes[x].includes(l))) flag(`"${l}" is lost`);
    log.push('done');
  } catch (e) { flag(e.stack); } finally {
    if (process.env.FLOW_LOGS) {
      fs.writeFileSync(`${process.env.FLOW_LOGS}/${seed}.txt`, log.join('\n'));
      if (bad.length) fs.cpSync(w.git, `${process.env.FLOW_LOGS}/git-${seed}`, { recursive: true });
    }
    await w.close();
  }
  assert.deepStrictEqual(bad, [], log.join('\n'));
}

for (let seed = FROM; seed <= TO; seed += 1) test(`R5.o, R5.z: story ${seed}: main gets what the person blessed, no more and no less, in whatever order it comes`, () => play(seed));
