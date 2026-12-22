// The person's answers among the versions of a card (SPEC R5.f), by the times GitHub knows.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { order } = require('../src/version-order.js');
const { records } = require('../src/answers.js');
const { mark } = require('../src/owner.js');

const D = '2026-12-22';
const A = 'session:session_01HPuFoG31tDyEVeeG4tUjmx';
const B = 'session:session_01HPuFoHtrnwCciq6MQ7m2XE';
const say = (time, body) => ({ body, created_at: time.includes('T') ? time : `${D}T${time}Z`, author_association: 'OWNER' });
const claim = (time, owner) => say(time, `Claimed by a worker session.${mark(owner)}`);
const handIn = (time, tab) => say(time, `Handed in (wait-${tab}).\n\n<!-- flow:tool --${'>'}`);
const answer = (time, tab, act, hash) => say(time, `<!-- se:answer ${JSON.stringify({ v: 1, tab, act, body_sha256: hash })} --${'>'}\n**x**\n`);
const row = (v, event, by = '', date = D) => ({ v, event, by, date });
const show = (rows, comments) => order(rows, records(comments), comments).map((x) => x.v && x.event ? x.v : x.act).join(' ');

// mb-89/se-sandbox#47, as GitHub has it.
const ROWS = [row('v1', 'Card'), row('v2', 'Design', A), row('v3', 'Build', B)];
const SAID = [claim('14:49:59', A), handIn('14:50:33', 'input'), answer('14:56:10', 'input', 'bless', '7b4d'), claim('14:57:33', B), handIn('14:58:29', 'output')];

test('R5.f: a yes to a design stands between the design and the build, all of one day (se-sandbox#47)', () => {
  assert.strictEqual(show(ROWS, SAID), 'v1 v2 bless v3');
});

test('R5.f: each answer stands above the version that waited: send backs, changes and a yes, on one day', () => {
  const rows = [row('v1', 'Card'), row('v2', 'Design', A), row('v3', 'Rework', A), row('v4', 'Build', B), row('v5', 'Rework', B)];
  const said = [claim('08:00:00', A), handIn('08:10:00', 'input'), answer('08:20:00', 'input', 'send-back', 'a'), claim('08:30:00', A), handIn('08:40:00', 'input'),
    answer('08:50:00', 'input', 'bless-with-changes', 'b'), claim('09:00:00', B), handIn('09:10:00', 'output'), answer('09:20:00', 'output', 'send-back', 'c'), claim('09:30:00', B), handIn('09:40:00', 'output')];
  assert.strictEqual(show(rows, said), 'v1 v2 send-back v3 bless-with-changes v4 send-back v5');
  assert.strictEqual(show(rows, said.concat(answer('09:50:00', 'output', 'bless', 'd'))), 'v1 v2 send-back v3 bless-with-changes v4 send-back v5 bless');
});

test('R5.f: a hand-in with no row, and a row with no hand-in, shift no other', () => {
  // The build brought no row.
  assert.strictEqual(show(ROWS.slice(0, 2), SAID.concat(answer('15:10:00', 'output', 'bless', 'e'))), 'v1 v2 bless bless');
  assert.strictEqual(show([...ROWS.slice(0, 2), row('v3', 'Correction', 'person'), row('v4', 'Build', B)], SAID), 'v1 v2 v3 bless v4', 'it can belong to the correction');
  // The clock of the writer is a day ahead.
  assert.strictEqual(show([ROWS[0], row('v2', 'Design', A, '2026-12-23'), row('v3', 'Build', B, '2026-12-23')], SAID), 'v1 v2 bless v3');
});

test('R5.f: where no hand-in tells the time, an answer stands above the newest version it can belong to', () => {
  const only = (...x) => x;
  assert.strictEqual(show(ROWS, only(SAID[2])), 'v1 v2 bless v3', 'a yes to a design is none to a build');
  const plain = [row('v1', 'First'), row('v2', 'Second'), row('v3', 'Third')];
  assert.strictEqual(show(plain, only(SAID[2])), 'v1 v2 v3 bless');
  assert.strictEqual(show(plain, only(answer('10:00:00', 'input', 'send-back', 'a'), answer('11:00:00', 'input', 'bless', 'b'))), 'v1 v2 send-back v3 bless', 'two answers have a version between');
  assert.strictEqual(show(plain, only(answer('10:00:00', 'input', 'bless', 'a'), answer('10:00:01', 'input', 'bless', 'a'))), 'v1 v2 v3 bless bless', 'but not two for one text');
  assert.strictEqual(show([row('v1', 'First', '', '2026-12-21'), row('v2', 'Second', '', '2026-12-23')], only(SAID[2])), 'v1 bless v2', 'a later day is later');
  // A stranger's words are no hand-in.
  assert.strictEqual(show(plain, [{ ...handIn('23:00:00', 'output'), author_association: 'NONE' }, SAID[2]]), 'v1 v2 v3 bless');
});
