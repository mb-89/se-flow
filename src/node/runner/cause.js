// Why a job failed, from its log (SPEC R5.o): the tests that failed, by name, and the last lines before the first error of the job.
// GitHub ends a log with its own cleaning up, so its last lines say nothing. The log is the output of any code: each line is cut, and
// none can end the block it stands in.
//   causeIn(log)   Markdown with a bound: at most NAMES names and TAIL lines, each of LONG letters
'use strict';
const [NAMES, TAIL, LONG] = [20, 25, 200];
// How the usual runners name a test that failed: TAP and node, Go, pytest, Jest and Vitest, cargo.
const FAILED = [/^\s*not ok \d+(?: -)? (.+)$/, /^\s*--- FAIL: (\S+)/, /^FAILED (\S+)/, /^\s*[✖✕×] (.+)$/, /^test (\S+) \.\.\. FAILED$/];

function causeIn(log) {
  const lines = String(log).split(/\r?\n/).map((l) => l.replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z ?/, '').replace(/\x1b\[[\d;]*[A-Za-z]/g, '').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').replace(/`/g, "'").trimEnd().slice(0, LONG));
  const names = [...new Set(lines.flatMap((l) => { const m = FAILED.map((re) => re.exec(l)).find(Boolean); return m ? [m[1].trim()] : []; }))];
  const at = lines.findIndex((l) => l.startsWith('##[error]'));
  const tail = lines.slice(0, at < 0 ? lines.length : at + 1).filter((l) => l && !/^#{2}\[(?:end)?group\]/.test(l)).slice(-TAIL);
  const some = names.slice(0, NAMES).map((n) => `- \`${n}\``).concat(names.length > NAMES ? [`- and ${names.length - NAMES} more`] : []);
  return [some.length ? `Failed tests:\n\n${some.join('\n')}` : '', tail.length ? `The last lines before the error:\n\n\`\`\`\n${tail.join('\n')}\n\`\`\`` : 'Its log is empty.'].filter(Boolean).join('\n\n');
}

module.exports = { causeIn };
