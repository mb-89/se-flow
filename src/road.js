// The road of the Plan (SPEC R5.x): which line each open issue stands on, and where on it. A line is a branch of the work. It runs from
// what is done at the top down to its last open issue, and all lines end at one height: so a line whose front stands higher has more
// to go. Two borders cross the lines: how far the work is built, and how far it is designed. Provisional work stands under the first
// one, for it is not done. Pure. Shared: no node built-ins.
//
//   phaseOf(card, provisional)     how far an issue is, one of PHASES. provisional: it has that mark, which goes before its state
//   branchOf(issue)                the name of its branch
//   fit(width)                     how many lines a map of that width has
//   build(stops, { lines, done, keep, cols, hidden, settled }) -> the road:
//     stops: the open issues in plan order, { key, id, repo, phase, level: its depth in the plan, held: how many wait for it, also through
//       others, blockers: the keys of its open ones, known: false while some of these are not read, waits: how many open ones GitHub counts,
//       total: the done ones too, goal: it says that it is one }
//     lines: how many fit; done: the done issues, { key, id, repo }; keep: the names of the lines as they stood, which stay; cols: the goals as
//       they stood, their keys, which stay until all links are read; hidden: the open issues that have no stop, { key, blockers, known };
//       settled: false while the lists still come in
//     -> { lanes: [{ name, others, stops, rows: [[stop]], built, end: how many rows stand above each border, done }],
//          goals: [[stop]]: in columns, one that leads into another above it,
//          thick: [{ from: key, lane, to: [keys] }]: a stop that holds many issues of one other line,
//          by: Map key -> stop, next(key): what waits for it, way(key): all that is open before it, as far as it is known,
//          sure(key): all of that is known, whole: of each one }
//   place(road, width) -> where all of it stands, in px: { wide: of a line, r: of a stop, end: where the lines end, at: Map key -> { x, y },
//     lines: [{ lane, x, top: of its first stop, ys: of its rows, yBuilt, yEnd: of the two borders }], and the measures dx, pitch, head, bead }
'use strict';
const { reworkPhase } = require('./engine.js');
const { path } = require('./order.js');

const PHASES = ['built', 'provisional', 'blessed', 'design', 'none'];
const FEW = 3;                     // a branch with fewer open issues stands on the line "others"
const MANY = 5;                    // a stop that so many wait for shows the number, and so many of one line make a link thick
const GOAL = 10;                   // an issue that so many were put before is a goal
const OTHERS = 'others';

function phaseOf(card, provisional) {
  if (provisional) return 'provisional';
  if (card.state === 'wait-output') return 'built';
  if (['input-blessed', 'build'].includes(card.state) || (card.state === 'sent-back' && reworkPhase(card) === 'build')) return 'blessed';
  return card.state === 'wait-input' ? 'design' : 'none';
}

const by = (...keys) => (a, b) => { for (const k of keys) { const x = k(a), y = k(b); if (x !== y) return x < y ? -1 : 1; } return 0; };
const at = (phase) => PHASES.indexOf(phase);
// The letters of its ID; without one, the last word of its repository.
const branchOf = (x) => (/^[A-Za-z]+/.exec(x.id || '') || [x.repo.split(/[/-]/).pop().slice(0, 6)])[0];

function build(given, { lines, done = [], keep = null, cols = [], hidden = [], settled = true }) {
  const stops = given.map((s) => ({ ...s, isGoal: s.goal || (s.total >= GOAL && s.waits > 0), wide: s.held >= MANY }));
  const all = new Map(stops.map((s) => [s.key, s]));
  const waiting = new Map();
  for (const s of stops) for (const b of s.blockers) waiting.set(b, (waiting.get(b) || []).concat(s.key));
  const next = (key) => waiting.get(key) || [];
  // A way goes on through what has no stop; an issue that the page does not hold ends it.
  const there = new Map([...hidden, ...stops].map((x) => [x.key, x])), ways = new Map();
  const isKnown = (k) => !there.has(k) || there.get(k).known !== false;
  const way = (key) => {
    if (!ways.has(key)) { const seen = path([key], (k) => (there.get(k) || { blockers: [] }).blockers); seen.delete(key); ways.set(key, seen); }
    return ways.get(key);
  };
  const whole = settled && [...there.keys()].every(isKnown);
  const sure = (key) => whole || (settled && isKnown(key) && [...way(key)].every(isKnown));

  const groups = new Map();
  for (const s of stops) if (!s.isGoal) { const n = branchOf(s); if (!groups.has(n)) groups.set(n, []); groups.get(n).push(s); }
  let own = keep ? keep.filter((n) => n !== OTHERS) : ownLines(groups, lines);
  if (keep) for (const n of groups.keys()) if (!keep.includes(OTHERS) && !own.includes(n) && own.length < lines) own.push(n);
  // The line "others" needs a place too.
  if (own.length >= lines && [...groups.keys()].some((n) => !own.includes(n))) own = own.slice(0, Math.max(0, lines - 1));
  const lanes = own.map((n) => laneOf(n, groups.get(n) || []));
  const rest = [...groups].filter(([n]) => !own.includes(n)).flatMap(([, l]) => l);
  // The longest way to go first.
  if (!keep) lanes.sort(by((l) => l.stops.filter((s) => s.phase === 'built').length - l.stops.length, (l) => -l.stops.length, (l) => l.name));
  if (rest.length || (keep && keep.includes(OTHERS))) lanes.push({ ...laneOf(OTHERS, rest), others: true });
  const last = lanes[lanes.length - 1];
  for (const l of lanes) for (const s of l.stops) s.lane = l;
  // What is done of a branch where nothing is open is on no line.
  for (const d of done) { const n = branchOf(d), l = lanes.find((x) => !x.others && x.name === n) || (last && last.others && groups.has(n) ? last : null); if (l) l.done.push(d); }

  const thick = [];
  for (const s of stops) {
    if (!s.lane) continue;
    const to = new Map();
    for (const k of next(s.key)) { const l = all.get(k).lane; if (l && l !== s.lane && !l.others) to.set(l, (to.get(l) || []).concat(k)); }
    for (const [lane, keys] of to) if (keys.length >= MANY) thick.push({ from: s.key, lane, to: keys });
  }
  const goals = stops.filter((s) => s.isGoal);
  return { lanes, goals: whole ? columns(goals, way) : asTheyStood(goals, cols), thick, by: all, next, way, sure, whole };
}

// The branches with a line of their own: the largest, as far as they fit. A single one that is left keeps its name too.
function ownLines(groups, lines) {
  const names = [...groups.keys()].sort(by((n) => -groups.get(n).length));
  const big = names.filter((n) => groups.get(n).length >= FEW), own = big.slice(0, lines);
  if (names.length <= lines && names.length - own.length <= 1) return names;
  return own.slice(0, Math.max(0, lines - 1));
}

// Two stops side by side make a row; one that many wait for, or that alone is left of its phase, has its own.
function laneOf(name, given) {
  const stops = given.slice().sort(by((s) => at(s.phase), (s) => s.level, (s) => -s.held));
  const rows = [];
  for (const s of stops) {
    const row = rows[rows.length - 1];
    if (!row || row.length === 2 || s.wide || row[0].wide || row[0].phase !== s.phase) rows.push([s]); else row.push(s);
  }
  const before = (phase) => rows.filter((r) => at(r[0].phase) < at(phase)).length;
  return { name, others: false, stops, rows, built: before('provisional'), end: before('none'), done: [] };
}

function columns(goals, way) {
  const cols = [];
  for (const g of goals.slice().sort(by((x) => x.level, (x) => -way(x.key).size))) {
    const [mine, ...more] = cols.filter((c) => c.some((x) => way(g.key).has(x.key)));
    if (!mine) { cols.push([g]); continue; }
    for (const c of more) mine.push(...cols.splice(cols.indexOf(c), 1)[0]);
    mine.push(g);
  }
  return cols;
}

// Until the links are read nobody knows which goal leads into which: each stays in its place, and a new one comes last.
function asTheyStood(goals, cols) {
  const left = new Map(goals.map((g) => [g.key, g])), take = (k) => { const g = left.get(k); left.delete(k); return g ? [g] : []; };
  return [...cols.map((c) => c.flatMap(take)).filter((c) => c.length), ...[...left.values()].map((g) => [g])];
}

// ---------- Where it stands ----------
const LEAST = 44, MOST = 84;       // px: a line, as wide as a thumb needs and no wider than reads as a line
const HEAD = 38;                   // px: its name and its numbers
const GAP = 13;                    // px: the room of a border
const BEAD = 6.6, BEADS = 24;      // px: a done issue; so many of them may make the map higher, none of "others"
const PILL = 19;                   // px: a row with a number
const fit = (width) => Math.max(1, Math.floor(width / LEAST));

function place(road, width) {
  const n = Math.max(1, road.lanes.length), wide = Math.min(width / n, MOST), left = (width - wide * n) / 2;
  const r = Math.min(8, wide * 0.15), pitch = 2 * r + 2.6, dx = r + 1.1;
  const tall = (row) => (row[0].wide ? Math.max(pitch, PILL) : pitch);
  const high = (l) => l.rows.reduce((sum, row) => sum + tall(row), 0) + 2 * GAP + (l.others ? 0 : Math.min(BEADS, l.done.length) * BEAD);
  const end = HEAD + 18 + Math.max(0, ...road.lanes.map(high));
  const spots = new Map();
  const lines = road.lanes.map((lane, i) => {
    const x = left + wide * (i + 0.5), ys = [], count = lane.rows.length;
    let y = end, yEnd = end - GAP / 2, yBuilt = null;
    if (lane.end === count) y -= GAP;
    for (let k = count - 1; k >= 0; k -= 1) {
      ys[k] = y - tall(lane.rows[k]) / 2;
      y -= tall(lane.rows[k]);
      if (k === lane.end) { yEnd = y - GAP / 2; y -= GAP; }
      if (k === lane.built) { yBuilt = y - GAP / 2; y -= GAP; }
    }
    if (yBuilt == null) yBuilt = yEnd;
    // Nothing between the borders: they stand on each other.
    if (lane.built === lane.end) yBuilt = yEnd = Math.min(yBuilt, yEnd);
    lane.rows.forEach((row, k) => row.forEach((s, j) => spots.set(s.key, { x: row.length === 1 ? x : x + (j ? dx : -dx), y: ys[k] })));
    return { lane, x, top: y, ys, yBuilt, yEnd };
  });
  return { wide, r, dx, pitch, head: HEAD, bead: BEAD, end, lines, at: spots };
}

module.exports = { PHASES, phaseOf, branchOf, build, fit, place, LEAST };
