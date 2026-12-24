// The draft that a run left (SPEC R7.e): a run that ends before its work is done puts the text it had into the comment that gives the
// issue back, and the next worker goes on from it. So nothing is kept in the repository, and a session finds it too.
// Shared: no node built-ins.
//
//   put(body, phase, room) the folded text for that comment, or '' where it has no room for it (in letters)
//   of(comments, phase)    the newest draft of the phase since the last hand-in, or ''
//   cut(text)              a comment without its draft
//   toolsWords(text)       of a comment that ends a run, what the tool says itself: its first paragraph. The report and the draft below are of the agent
'use strict';
const { trusted } = require('./card.js');
const { handedIn } = require('./answers.js');

const MARK = 'flow:draft';
const HEAD = 'The draft of this run, not finished. The next worker goes on from it.';
const OPEN = (phase) => `<!-- ${MARK} ${phase} --${'>'}\n<details><summary>${HEAD}</summary>\n\n`;
const DRAFT = new RegExp(`<!-- ${MARK} (\\w+) --${'>'}\\n<details><summary>[^\\n]*</summary>\\n\\n(~{4,})markdown\\n([^]*?)\\n\\2\\n\\n</details>`);

// The tool reads marks in its own comments, so each one in the draft is written in another way, and read back.
const hide = (t) => t.replace(/&((?:amp;)*)lt;!--/g, '&amp;$1lt;!--').replace(/<!--/g, '&lt;!--');
const show = (t) => t.replace(/&((?:amp;)*)lt;!--/g, (all, amps) => (amps ? `&${amps.slice(4)}lt;!--` : '<!--'));
const put = (body, phase, room) => {
  const text = hide(body.replace(/\r\n/g, '\n'));
  const fence = '~'.repeat(Math.max(3, ...(text.match(/~+/g) || []).map((x) => x.length)) + 1);
  const out = `${OPEN(phase)}${fence}markdown\n${text}\n${fence}\n\n</details>`;
  return text.trim() && out.length <= room ? out : '';
};
const of = (comments, phase) => {
  const all = (comments || []).filter(trusted);
  const got = all.slice(all.findLastIndex(handedIn) + 1).map((c) => DRAFT.exec(String(c.body || '').replace(/\r\n/g, '\n'))).filter((m) => m && m[1] === phase).pop();
  return got ? show(got[3]) : '';
};
const cut = (text) => String(text || '').replace(/\r\n/g, '\n').replace(DRAFT, '(The draft that stood here is a file of its own.)');
const toolsWords = (text) => (/^(Stopped|Released|Escalated) by the/.test(text || '') ? text.split(/\r?\n\r?\n/)[0] : text || '');

module.exports = { put, of, cut, toolsWords };
