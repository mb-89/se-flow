// What the agent's job hands over (SPEC R7.h): four files of its out folder, which cross to the hand-in as an artifact.
// The agent could write each of them, so the hand-in reads them as data: a plain file with a bound, and only the fields
// it uses, each with a type and a length. Its text goes into comments of the runner, and the tool reads marks in those
// (`unmarked`, src/card.js): a mark in the agent's text is broken, so that only the tool sets one.
const fs = require('fs');
const path = require('path');
const { unmarked } = require('../../card.js');
const { RELEASES } = require('./verdict.js');
const { CLASSES } = require('../../template/tests.js');

// The most of each text the hand-in reads, in characters. GitHub takes 65536 in a card.
const FILES = { 'card.md': 4 * 65536, 'report.md': 6000, 'result.json': 65536 };
const COMMITS = 'commits.bundle';

// A text of the folder; '' where there is none. A link is no file: it could name one of the hand-in's own machine.
function text(dir, name) {
  const file = path.join(dir, name);
  const is = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!is || !is.isFile()) return '';
  const bytes = Buffer.alloc(Math.min(is.size, 4 * FILES[name]));
  const fd = fs.openSync(file, 'r');
  try { fs.readSync(fd, bytes, 0, bytes.length, 0); } finally { fs.closeSync(fd); }
  return bytes.toString('utf8').trim().slice(0, FILES[name]);
}

const line = (x, most = 500) => (typeof x === 'string' ? unmarked(x.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ')).trim().slice(0, most) : undefined);
const number = (x) => (typeof x === 'number' && x >= 0 && x < 1e6 ? x : undefined);
const word = (x) => (typeof x === 'string' && /^[\w.:@[\]-]{1,80}$/.test(x) ? x : undefined);
const TYPES = {
  ended: Boolean, is_error: Boolean, out_of_time: Boolean, cost_usd: number, turns: number, minutes: number, api_error_status: number, exit: number,
  subtype: word, model: word, crash: line, said: line,
  result: (x) => (typeof x === 'string' ? unmarked(x).slice(0, FILES['report.md']) : undefined),
  red: (x) => (Array.isArray(x) ? x.slice(0, 100).map((r) => ({ test: line(r && r.test) || '', file: line(r && r.file) || '', class: r && Object.hasOwn(CLASSES, r.class) ? r.class : 'unknown', line: line(r && r.line) || '' })) : undefined),
  errors: (x) => (Array.isArray(x) ? x.slice(0, 10).map((e) => line(e)).filter(Boolean) : undefined),
};

// Why a part before the agent's work ended the run (run.js `stopBefore`), from its text: { kind, why }, or null.
function stop(text) {
  let x = null;
  try { x = JSON.parse(text); } catch (e) { /* none */ }
  return x && RELEASES.includes(x.kind) ? { kind: x.kind, why: line(x.why) || x.kind } : null;
}

// { result (null where the agent's step left none), body, report } of the out folder.
function read(dir) {
  let raw = null;
  try { raw = JSON.parse(text(dir, 'result.json')); } catch (e) { /* none, or no JSON */ }
  const result = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? Object.fromEntries(Object.entries(TYPES).filter(([k]) => raw[k] !== undefined && raw[k] !== null).map(([k, as]) => [k, as(raw[k])]).filter(([, v]) => v !== undefined)) : null;
  return { result, body: text(dir, 'card.md'), report: unmarked(text(dir, 'report.md')) };
}

module.exports = { read, stop, COMMITS, FILES };
