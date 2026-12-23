// Provisional work in random order (SPEC R5.z), with real git and fixed seeds: builds, a no, reworks, a yes, drops, merges by hand, main on the move, a red
// check, the shared branch gone. After each step main holds no line, and lacks none, without a yes of the person; in the end nothing that they
// blessed is lost. FLOW_SEEDS=<from>-<to> runs others, FLOW_STEPS=<n> longer ones.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { sh } = require('./actions.js');
const { DEV, bodyOf, start } = require('./provisional-world.js');

const [FROM, TO] = (process.env.FLOW_SEEDS || '1-3').split('-').map(Number);
const STEPS = Number(process.env.FLOW_STEPS || 14);
const FILES = ['f.txt', 'g.txt', 'shared.txt'];

// mulberry32: the same numbers for the same seed, everywhere.
function dice(seed) {
  let a = seed * 0x9E3779B1 | 0;
  const next = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { of: (list) => list[Math.floor(next() * list.length)], under: (p) => next() < p, int: (n) => Math.floor(next() * n) };
}

async function play(seed) {
  const d = dice(seed);
  const numbers = [1, 2, 3, 4];
  const w = await start(numbers.map((n) => ({ n })));
  const log = [`seed ${seed}`];
  const text = (ref, f) => { try { return sh(['show', `${ref}:${f}`], w.git).split('\n').filter(Boolean); } catch (e) { return []; } };
  const lines = (ref) => FILES.flatMap((f) => text(ref, f));
  // What the person said yes to: each line that an issue adds, and each that it takes away.
  const yes = new Set();
  const gone = new Set();
  const takes = Object.fromEntries(numbers.map((n) => [n, []]));
  const dropped = new Set();
  let known = new Set();
  let version = 0;
  const safe = (step) => {
    const now = new Set(lines('main'));
    for (const l of now) assert.ok(!/^#\d/.test(l) || yes.has(l), `${step}: main holds "${l}", and nobody blessed it\n${log.join('\n')}`);
    for (const l of known) assert.ok(now.has(l) || gone.has(l), `${step}: main lacks "${l}", and nobody blessed that\n${log.join('\n')}`);
    known = new Set([...known].filter((l) => !gone.has(l)).concat([...now]));
  };
  // A worker's change: a line of its own somewhere in a file, and sometimes another line goes.
  const edit = (n, at) => {
    const f = d.of(FILES);
    const all = [...at(f)];
    if (all.length > 1 && d.under(0.25)) takes[n].push(...all.splice(d.int(all.length), 1));
    all.splice(d.int(all.length + 1), 0, `#${n} v${version += 1}`);
    return { [f]: `${all.join('\n')}\n` };
  };
  // It merges a branch into its own, as the words on its issue say, and keeps its own lines.
  const merge = (n, branch) => {
    const m = w.clone(`work/ER1.${n}`);
    const [mine, theirs, both] = [`work/ER1.${n}`, branch, sh(['merge-base', `work/ER1.${n}`, branch], w.git)].map(lines);
    try { sh(['merge', '-q', '--no-edit', '-X', 'ours', `origin/${branch}`], m); } catch (x) {
      // Where its side has no such file, the file goes.
      for (const f of FILES) try { sh(['checkout', '-q', '--ours', f], m); } catch (y) { if (/does not have our version/.test(y.message)) sh(['rm', '-q', f], m); }
      sh(['add', '-A'], m); sh(['commit', '-q', '--no-edit'], m); }
    sh(['push', '-q', 'origin', `work/ER1.${n}`], m);
    // What its hand took away: a line of one side that the other side did not take away.
    const now = lines(`work/ER1.${n}`);
    for (const [a, b] of [[mine, theirs], [theirs, mine]]) takes[n].push(...a.filter((l) => !now.includes(l) && !(both.includes(l) && !b.includes(l))));
    // And what git shows as taken away in the merge itself.
    takes[n].push(...sh(['show', '--remerge-diff', '-U0', '--format=', 'HEAD'], m).split('\n').filter((l) => /^-(?!--|<<<|===|>>>|\|\|\|)/.test(l)).map((l) => l.slice(1)));
  };
  // It takes the lines out that the refusal names, and puts back what is missing.
  const mend = (n, words) => {
    // What it lacks goes the other way.
    const bad = [...words.matchAll(/(\w+\.txt) "(lacks )?([+-]) ([^"]*)"/g)].map(([, f, lacks, sign, l]) => ['', f, lacks ? { '+': '-', '-': '+' }[sign] : sign, l]);
    log.push(`mend #${n}: ${words}`);
    const to = FILES.map((f) => [f, text(`work/ER1.${n}`, f), text(`work/ER1.${n}`, f).filter((l) => !bad.some((b) => b[1] === f && b[2] === '+' && b[3] === l)).concat(bad.filter((b) => b[1] === f && b[2] === '-').map((b) => b[3]))]).filter(([, a, b]) => String(a) !== String(b));
    if (to.length) w.write(n, Object.fromEntries(to.map(([f, , b]) => [f, `${b.join('\n')}\n`])));
  };
  const build = async (n) => {
    const again = state(n) === 'sent-back';
    await w.claim(n);
    if (again) merge(n, 'main');
    // The words of the tool say which lines are not what was read.
    const why = again && w.issues[n].notes.map((c) => c.body).filter((t) => t.includes('se:answer')).pop();
    if (why && why.includes('is not what the yes was for')) mend(n, why.replace(/<!--[^]*?-->/g, ''));
    w.write(n, edit(n, (f) => text(`work/ER1.${n}`, f)));
    const push = () => w.push(n, bodyOf(n));
    try { await push(); } catch (e) {
      if (/changes what no commit of it says/.test(e.message)) mend(n, e.message);
      else if (/which is not on provisional\/dev/.test(e.message)) await w.sync();
      else if (/conflicts with provisional\/dev/.test(e.message)) merge(n, DEV);
      else throw e;
      // The refusal names a few lines at a time.
      for (let i = 0; ; i += 1) try { await push(); break; } catch (x) { if (i > 4 || !/changes what no commit of it says/.test(x.message)) throw x; mend(n, x.message); }
    }
  };
  const state = (n) => w.at(n).replace(/se:|provisional ?/g, '');
  const bless = async (n) => {
    // The lines of its own that its branch holds now, and what it takes away.
    for (const l of lines(`work/ER1.${n}`)) if (l.startsWith(`#${n} `)) yes.add(l);
    for (const l of takes[n]) gone.add(l);
    // Its own older lines may go too.
    for (let v = 1; v <= version; v += 1) gone.add(`#${n} v${v}`);
    await w.answer(n, 'bless');
  };
  const byHand = (n) => { w.hand(n, edit(n, (f) => text(DEV, f)), `Provisional ER1.${n} #${n}`); };
  try {
    await w.sync();
    known = new Set(lines('main'));
    for (let i = 0; i < STEPS; i += 1) {
      const waits = numbers.filter((n) => state(n) === 'wait-output');
      const can = numbers.filter((n) => ['wait-input', 'sent-back'].includes(state(n)));
      const [kind, n] = d.of([
        ...can.flatMap((x) => [['build', x], ['build', x]]), ...waits.flatMap((x) => [['yes', x], ['yes', x], ['no', x]]),
        ...can.filter((x) => state(x) === 'wait-input' && lines(DEV).length).map((x) => ['hand', x]), ...(waits.length > 1 ? [['drop', d.of(waits)]] : []),
        ['main', 0], ['sync', 0], ['look', 0], ['look', 0], ['red', 0], ...(d.under(0.2) ? [['branch gone', 0]] : [])]);
      const step = `${i}. ${kind}${n ? ` #${n}` : ''}`;
      log.push(step);
      w.shift += 2000;
      if (kind === 'build') await build(n);
      else if (kind === 'yes') await bless(n);
      else if (kind === 'no') await w.answer(n, 'send back', { text: 'No.' });
      else if (kind === 'hand') byHand(n);
      else if (kind === 'drop') { Object.assign(w.issues[n], { state: 'closed', state_reason: 'not_planned' }); dropped.add(n); }
      else if (kind === 'main') { const f = d.of(FILES); const all = text('main', f); all.splice(d.int(all.length + 1), 0, `main ${i}`); w.main({ [f]: `${all.join('\n')}\n` }); }
      else if (kind === 'branch gone') { try { sh(['branch', '-D', DEV], w.git); } catch (e) { /* it is not there */ } }
      else if (kind === 'red') { w.check = () => 'failure'; log.push(await w.look()); w.check = () => 'success'; }
      else if (kind === 'look') log.push(await w.look());
      if (kind === 'sync' || d.under(0.3)) log.push((await w.sync()).did.join('\n'));
      if (process.env.FLOW_SHOW) log.push(sh(['log', '--graph', '--format=%h %s', '--branches', '^main'], w.git), ...FILES.map((f) => `${f}: ${text(DEV, f)} | ${text('main', f)}`));
      safe(step);
    }
    // The person reads all that is left, and workers do what they get back.
    for (let i = 0; i < 12 && numbers.some((n) => w.at(n) !== 'closed'); i += 1) {
      w.shift += 2000;
      log.push(`end ${i}: ${numbers.map(w.at).join(', ')}`, (await w.sync()).did.join('\n'));
      for (const n of numbers) if (['wait-input', 'sent-back'].includes(state(n))) { w.shift += 2000; await build(n); }
      for (const n of numbers) if (state(n) === 'wait-output') await bless(n);
      log.push(await w.look());
      safe(`end ${i}`);
    }
    assert.deepStrictEqual(numbers.map(w.at), numbers.map(() => 'closed'), log.join('\n'));
    const now = lines('main');
    for (const n of numbers) if (!dropped.has(n)) for (const l of lines(`work/ER1.${n}`)) if (l.startsWith(`#${n} `)) assert.ok(now.includes(l) || Object.keys(takes).some((x) => takes[x].includes(l)), `"${l}" is lost\n${log.join('\n')}`);
  } catch (e) { e.message += `\n${log.join('\n')}`; throw e; } finally { await w.close(); }
}

for (let seed = FROM; seed <= TO; seed += 1) test(`R5.z: seed ${seed}: main gets what the person blessed, no more and no less, in whatever order it comes`, () => play(seed));
