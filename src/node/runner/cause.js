// Why a job failed, from its log (SPEC R5.o): the tests that failed, by name, and what the first of them said; where the log names no
// test, the end of the step that failed. The last lines of a log say nothing: GitHub ends it with its own cleaning up, and a test
// runner with what passed. The log is the output of any code: each line is cut, and none can end the block it stands in.
//   endOf(log)     its last lines, as Markdown with the same bounds
//   causeIn(log)   Markdown with a bound: at most NAMES names and LINES lines, each of LONG letters
'use strict';
const [NAMES, LINES, LONG] = [20, 25, 200];
// How the usual runners name a test that failed: TAP and node, Go, pytest, Jest and Vitest, cargo.
const FAILED = [/^\s*not ok \d+(?: -)? (.+)$/, /^\s*--- FAIL: (\S+)/, /^FAILED (\S+)/, /^\s*[✖✕×] (.+)$/, /^test (\S+) \.\.\. FAILED$/];
const nameOf = (l) => { const m = FAILED.map((re) => re.exec(l)).find(Boolean); return m ? m[1].trim() : ''; };
// Where the words of a failed test end: the next test, or the end of the step.
const NEXT = /^(?:\s*ok \d|\s*# Subtest|=== |--- PASS|\s*[✓✔√] |#{2}\[)/;
const GROUP = /^#{2}\[group\]/;

const block = (lines) => `\`\`\`\n${lines.join('\n')}\n\`\`\``;
const linesOf = (log) => String(log).split(/\r?\n/).map((l) => l.replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z ?/, '').replace(/\x1b\[[\d;]*[A-Za-z]/g, '').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').replace(/`/g, "'").trimEnd().slice(0, LONG));
function endOf(log) {
  const said = linesOf(log).filter((l) => l.trim()).slice(-LINES);
  return said.length ? `Its last lines:\n\n${block(said)}` : 'It said nothing.';
}
function causeIn(log) {
  const all = linesOf(log);
  const names = [...new Set(all.map(nameOf).filter(Boolean))];
  if (names.length) {
    const list = names.slice(0, NAMES).map((n) => `- \`${n}\``).concat(names.length > NAMES ? [`- and ${names.length - NAMES} more`] : []);
    const from = all.findIndex((l) => nameOf(l)) + 1;
    const to = all.findIndex((l, i) => i >= from && (NEXT.test(l) || nameOf(l)));
    const said = all.slice(from, to < 0 ? undefined : to).filter((l) => l.trim()).slice(0, LINES);
    return [`Failed tests:\n\n${list.join('\n')}`, ...(said.length ? [`What the first one says:\n\n${block(said)}`] : [])].join('\n\n');
  }
  const at = all.findIndex((l) => l.startsWith('##[error]'));
  const upTo = all.slice(0, at < 0 ? all.length : at + 1);
  const step = upTo.slice(Math.max(0, upTo.findLastIndex((l) => GROUP.test(l)))).map((l) => l.replace(GROUP, '')).filter((l) => l && !/^#{2}\[endgroup\]/.test(l));
  return step.length ? `The end of the step that failed:\n\n${block(step.slice(-LINES))}` : 'Its log is empty.';
}

module.exports = { causeIn, endOf };
