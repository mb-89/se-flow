// The draft that a run left (SPEC R7.e): a run that ends before its work is done puts the text it had into the comment that gives the
// issue back, and the next worker goes on from it. So nothing is kept in the repository, and a session finds it too.
// Shared: no node built-ins.
//
//   put(body, phase)       the folded text for that comment, or '' where a comment cannot hold it
//   of(comments, phase)    the newest draft of the phase since the last hand-in, or ''
//   cut(text)              a comment without its draft
'use strict';
const { trusted } = require('./card.js');
const { handedIn } = require('./answers.js');

// GitHub takes 65,536 letters in a comment, and the comment says more than the draft.
const MOST = 50000;
const MARK = 'flow:draft';
const HEAD = 'The draft of this run, not finished. The next worker goes on from it.';
const OPEN = (phase) => `<!-- ${MARK} ${phase} --${'>'}\n<details><summary>${HEAD}</summary>\n\n`;
const DRAFT = new RegExp(`<!-- ${MARK} (\\w+) --${'>'}\\n<details><summary>[^\\n]*</summary>\\n\\n(~{4,})markdown\\n([^]*?)\\n\\2\\n\\n</details>`);

// The tool reads marks in its own comments, so each one in the draft is written in another way, and read back.
const put = (body, phase) => {
  const text = body.replace(/\r\n/g, '\n').replace(/<!--/g, '&lt;!--');
  const fence = '~'.repeat(Math.max(3, ...(text.match(/~+/g) || []).map((x) => x.length)) + 1);
  return !text.trim() || text.length > MOST ? '' : `${OPEN(phase)}${fence}markdown\n${text}\n${fence}\n\n</details>`;
};
const of = (comments, phase) => {
  const all = (comments || []).filter(trusted);
  const got = all.slice(all.findLastIndex(handedIn) + 1).map((c) => DRAFT.exec(String(c.body || '').replace(/\r\n/g, '\n'))).filter((m) => m && m[1] === phase).pop();
  return got ? got[3].replace(/&lt;!--/g, '<!--') : '';
};
const cut = (text) => String(text || '').replace(/\r\n/g, '\n').replace(DRAFT, '(The draft that stood here is a file of its own.)');

module.exports = { put, of, cut };
