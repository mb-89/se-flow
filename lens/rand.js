'use strict';
const { sh } = require('../test/actions.js');
const { DEV, DESIGN, bodyOf, start } = require('../test/provisional-world.js');
const [FROM, TO] = (process.env.SEEDS || '1-3').split('-').map(Number);
const STEPS = Number(process.env.STEPS || 24);
const KILL = process.env.KILL !== '0';
const FILES = ['f.txt', 'g.txt', 'shared.txt'];
function dice(seed) {
  let a = seed * 0x9E3779B1 | 0;
  const next = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { of: (l) => l[Math.floor(next() * l.length)], under: (p) => next() < p, int: (n) => Math.floor(next() * n) };
}
const bad = [];
async function play(seed) {
  const d = dice(seed);
  const N = 6, numbers = Array.from({ length: N }, (x, i) => i + 1);
  const deps = Object.fromEntries(numbers.map((n) => [n, n > 1 && d.under(0.4) ? [d.int(n - 1) + 1] : []]));
  const B = (n, v = '') => bodyOf(n).replace(/^blocked_by: .*$/m, `blocked_by: [${deps[n].map((x) => `"#${x}"`).join(', ')}]`);
  const w = await start(numbers.map((n) => ({ n, blockedBy: deps[n], text: DESIGN(B(n)) })));
  const log = [`seed ${seed} deps ${JSON.stringify(deps)}`];
  const flag = (what) => { log.push(`!!! ${what}`); bad.push(`seed ${seed}: ${what}`); };
  const text = (ref, f) => { try { return sh(['show', `${ref}:${f}`], w.git).split('\n').filter(Boolean); } catch (e) { return []; } };
  const lines = (ref) => FILES.flatMap((f) => text(ref, f));
  const yes = new Set(), gone = new Set(), dropped = new Set(), parked = new Set();
  const takes = Object.fromEntries(numbers.map((n) => [n, []]));
  let known = new Set(), version = 0;
  const state = (n) => w.at(n).replace(/se:/g, '').replace(/\b(provisional|parked)\b ?/g, '').trim();
  const safe = (step) => {
    const now = new Set(lines('main'));
    for (const l of now) if (/^#\d/.test(l) && !yes.has(l)) flag(`${step}: main holds "${l}" with no yes`);
    for (const l of known) if (!now.has(l) && !gone.has(l)) flag(`${step}: main lacks "${l}"`);
    known = new Set([...known].filter((l) => !gone.has(l)).concat([...now]));
  };
  const edit = (n, at) => {
    const f = d.of(FILES), all = [...at(f)];
    if (all.length > 1 && d.under(0.2)) takes[n].push(...all.splice(d.int(all.length), 1));
    all.splice(d.int(all.length + 1), 0, `#${n} v${version += 1}`);
    return { [f]: `${all.join('\n')}\n` };
  };
  const merge = (n, branch) => {
    const m = w.clone(`work/ER1.${n}`);
    const [mine, theirs, both] = [`work/ER1.${n}`, branch, sh(['merge-base', `work/ER1.${n}`, branch], w.git)].map(lines);
    try { sh(['merge', '-q', '--no-edit', '-X', 'ours', `origin/${branch}`], m); } catch (x) { sh(['checkout', '-q', '--ours', '.'], m); sh(['add', '-A'], m); sh(['commit', '-q', '--no-edit'], m); }
    sh(['push', '-q', 'origin', `work/ER1.${n}`], m);
    const now = lines(`work/ER1.${n}`);
    for (const [a, b] of [[mine, theirs], [theirs, mine]]) takes[n].push(...a.filter((l) => !now.includes(l) && !(both.includes(l) && !b.includes(l))));
  };
  const mend = (n, words) => {
    const b = [...words.matchAll(/(\w+\.txt) "([+-]) ([^"]*)"/g)];
    log.push(`mend #${n}: ${words}`);
    w.write(n, Object.fromEntries(FILES.filter((f) => b.some((x) => x[1] === f)).map((f) => [f, `${text(`work/ER1.${n}`, f).filter((l) => !b.some((x) => x[1] === f && x[2] === '+' && x[3] === l)).concat(b.filter((x) => x[1] === f && x[2] === '-').map((x) => x[3])).join('\n')}\n`])));
  };
  const sync = async (o) => { w.shift += 2000; const r = await w.sync(o); log.push('  sync: ' + (r.did.join('\n        ') || '-')); return r; };
  const allow = (n) => { for (const l of lines(`work/ER1.${n}`)) if (l.startsWith(`#${n} `)) yes.add(l); for (const l of takes[n]) gone.add(l); for (let v = 1; v <= version; v += 1) gone.add(`#${n} v${v}`); };
  const look = async () => { w.shift += 2000; if (process.env.NORMAL) for (const n of numbers) if (w.at(n) === 'se:wait-output') allow(n); const t = await w.look(); log.push('  look: ' + t.split('\n').join('\n        ')); return t; };
  const push = async (n, tries = 0) => {
    try { await w.push(n, B(n)); } catch (e) {
      log.push(`  hand-in #${n} refused: ${e.message.slice(0, 400)}`);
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
  const claim = async (n) => {
    const again = state(n) === 'sent-back';
    try { await w.claim(n); } catch (e) {
      if (/remedy: node flow.html provisional joins it/.test(e.message)) { log.push(`  claim #${n}: ${e.message}`); await sync(); await w.claim(n); } else if (/open blockers|remedy: take another issue/.test(e.message)) { log.push(`  claim #${n} refused: ${e.message.slice(0, 200)}`); return false; } else throw e;
    }
    if (again && /Merge `origin\/provisional\/dev`/.test(w.words(n))) { merge(n, DEV); const last = w.words(n).split('\n----\n').filter((x) => /Sent back by the tool/.test(x)).pop() || ''; if (/changes what no commit of it says/.test(last)) try { mend(n, last); } catch (e) { log.push('  nothing to mend'); } } else if (again && d.under(0.5)) merge(n, 'main');
    w.write(n, edit(n, (f) => text(`work/ER1.${n}`, f)));
    under.add(n); return true;
  };
  const hand = async (n) => { under.delete(n); await push(n); };
  const bless = async (n) => {
    for (const l of lines(`work/ER1.${n}`)) if (l.startsWith(`#${n} `)) yes.add(l);
    for (const l of takes[n]) gone.add(l);
    for (let v = 1; v <= version; v += 1) gone.add(`#${n} v${v}`);
    await w.answer(n, 'bless');
  };
  // the process dies: from the k-th write to GitHub on, nothing answers
  const dying = async (what, k) => {
    let i = 0; if (process.env.NORMAL) for (const n of numbers) if (w.at(n) === 'se:wait-output') allow(n);
    w.fails = (m) => { i += 1; return i > k ? [404, { message: 'the machine is gone' }] : null; };
    log.push(`  (${what} dies after ${k} requests)`);
    try { log.push('  ' + JSON.stringify(what === 'sync' ? (await w.sync()).did : await w.look())); } catch (e) { log.push(`  died: ${e.message.slice(0, 160)}`); } finally { w.fails = null; }
  };
  try {
    await sync(); known = new Set(lines('main'));
    for (let i = 0; i < STEPS; i += 1) {
      const waits = numbers.filter((n) => state(n) === 'wait-output' && !parked.has(n));
      const can = numbers.filter((n) => ['wait-input', 'input-blessed', 'sent-back'].includes(state(n)) && !parked.has(n) && !under.has(n));
      const [kind, n] = d.of([...can.flatMap((x) => [['claim', x], ['claim', x], ['claim', x]]), ...[...under].flatMap((x) => [['hand', x], ['hand', x], ['hand', x]]), ...(process.env.NORMAL ? numbers.filter((x) => state(x) === 'wait-input').flatMap((x) => [['plan', x], ['plan', x]]) : []), ...waits.flatMap((x) => [['yes', x], ['yes', x], ['no', x]]),
        ...(waits.length > 2 && !dropped.size ? [['drop', d.of(waits)]] : []), ...(waits.length > 1 && !parked.size ? [['park', d.of(waits)]] : []), ...(waits.length ? [['design', d.of(waits)]] : []), ...[...parked].map((x) => ['unpark', x]),
        ['main', 0], ['sync', 0], ['sync2', 0], ['look', 0], ['look', 0], ['red', 0], ...(KILL ? [['die sync', 0], ['die look', 0], ['die look', 0]] : []), ...(d.under(0.2) ? [['branch gone', 0]] : [])]);
      const step = `${i}. ${kind}${n ? ` #${n}` : ''}`;
      log.push(step); w.shift += 2000;
      if (kind === 'claim') await claim(n);
      else if (kind === 'hand') await hand(n);
      else if (kind === 'plan') await w.answer(n, 'bless');
      else if (kind === 'yes') await bless(n);
      else if (kind === 'no') await w.answer(n, 'send back', { text: 'No.' });
      else if (kind === 'drop') { dropped.add(n); if (d.under(2)) { log.push('  (closed)'); Object.assign(w.issues[n], { state: 'closed', state_reason: 'not_planned' }); } else await w.answer(n, 'backlog', { text: 'Not now.' }); }
      else if (kind === 'park') { parked.add(n); w.issues[n].labels.push({ name: 'se:parked' }); }
      else if (kind === 'unpark') { parked.delete(n); w.issues[n].labels = w.issues[n].labels.filter((l) => l.name !== 'se:parked'); }
      else if (kind === 'design') w.issues[n].body = w.issues[n].body.replace(/(## Design[\s\S]*?Bottom line:)[^\n]*/, `$1 design ${i}.`);
      else if (kind === 'main') { const f = d.of(FILES), all = text('main', f); all.splice(d.int(all.length + 1), 0, `main ${i}`); w.main({ [f]: `${all.join('\n')}\n` }); }
      else if (kind === 'branch gone') { try { sh(['branch', '-D', DEV], w.git); } catch (e) { /* none */ } }
      else if (kind === 'red') { w.check = () => 'failure'; await look(); w.check = () => 'success'; }
      else if (kind === 'look') await look();
      else if (kind === 'sync') await sync();
      else if (kind === 'sync2') { const { tmp } = require('../test/tmp.js'); const t = tmp(); sh(['clone', '-q', `file://${w.git}`, t]); const r = await Promise.allSettled([w.sync(), w.sync({ tree: t })]); log.push(...r.map((x) => `  sync2: ${x.value ? x.value.did.join(' / ') : 'THREW ' + x.reason.message.slice(0, 300)}`)); }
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
      for (const n of mine) if (state(n) === 'output-blessed' && !/does not go alone|depends on/.test(t.split('\n').find((l) => l.startsWith(`#${n}:`)) || '')) flag(`end ${i}: #${n} is blessed and not in after two rounds: ${(t.split('\n').find((l) => l.startsWith(`#${n}:`)) || 'NO WORD').slice(0, 400)}`);
      safe(`end ${i}`);
    }
    for (const n of numbers) if (!dropped.has(n) && state(n) !== 'closed') flag(`#${n} never ends: ${state(n)}`);
    const now = lines('main');
    for (const n of numbers) if (!dropped.has(n)) for (const l of lines(`work/ER1.${n}`)) if (l.startsWith(`#${n} `) && !now.includes(l) && !Object.keys(takes).some((x) => takes[x].includes(l))) flag(`"${l}" is lost`);
    log.push('done');
  } catch (e) { flag(`THREW ${e.stack.slice(0, 700)}`); if (process.env.KEEP) require("fs").cpSync(w.git, `${__dirname}/git-${seed}`, { recursive: true }); } finally { await w.close(); }
  require('fs').writeFileSync(`${__dirname}/log-${process.env.NORMAL ? 'n' : ''}${seed}.txt`, log.join('\n'));
  console.log(`seed ${seed}: ${bad.filter((b) => b.startsWith(`seed ${seed}:`)).length} flags`);
}
(async () => { for (let s = FROM; s <= TO; s += 1) await play(s); console.log(bad.join('\n')); })();
