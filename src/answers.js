// The answers a card holds: the one reader of the records in its comments (SPEC R5.a). A record is the person's answer
// comment (src/template/bless.js writes it), or the integrator's bless, a plain comment that starts with its words. It
// counts only from a trusted writer: on a public repository anybody can write a comment with the marker.
// Shared: runs in node and in the browser.
//
//   trusted(item)      whether the writer of an issue or a comment counts: flow.json's associations and bots
//   parse(comment)     the record of a comment, whoever wrote it, or null: { v, tab, act, lines?, notes?, ..hashes, text },
//                      { bad: true } where its line cannot be read, or { integrator: true, tab, act, text }
//   records(comments)  the records of trusted writers, oldest first, each with its comment as `c`. A bless of a provisional output
//                      covers the design too (`design`: its hash): it counts as two, the design's and then the output's
//   newest(comments)   the newest of them that can be read, or null
//   behind(comments, r)  the yes that the record `r` names as the one that stands, or r itself
//   handedIn(comment)  whether the tool wrote it for a hand-in
//   ahead(comments)    whether the newest hand-in was provisional: only such a one says what goes first (src/provisional.js)
//   isFind(comment)    whether it is a find that an agent put on the card (`new --attach`); FIND: how it starts
//   newer(comments)    the newest comment since the hand-in that says that it takes the place of the text of the issue, or null: no yes covers it
//   heard(r, number)   whether a yes to an output is the person's: their own, or one that a session entered with their words about this issue
//   giver(r)           who wrote an answer down: 'tool', 'session' or 'person'
//   heardDesign(r, number)  the same of a yes to a design, where a quotation itself must name the issue
//   isNo(r)            whether an answer is a no: a send back, or a yes that was taken back
//   groundless(comments, r, number)  whether a yes to a result only says that it is the tool's, and nothing shows it
//   sealed(text)       a comment of the tool, in which no words that it repeats bring a mark; marked(text): the same, and with a mark in any case
//   ofTool(comment)    whether the tool wrote it, and so no word of a person: a session writes with the person's own token
'use strict';
const { github: gh } = require('./definition.js');

const MARK = 'se:answer';
const RECORD = new RegExp('^<!-- ' + MARK + ' (\\{.*?\\}) -{2}>\\n?');
// Older comments of the integrator start with SE's old text; they count the same, for good.
const INTEGRATOR = 'Blessed by the integrator';
const OLD_INTEGRATOR = 'Accepted by the integrator (DEC-U76)';

const trusted = (item) => gh.trusted.includes(item.author_association) || gh.bots.includes((item.user || {}).login);

// Each comment of the tool has a mark: of its claim, its release, its commit, or this one, which says nothing more. What an
// agent or a person wrote into a comment of the tool cannot bring one (`unmarked`, src/card.js).
const TOOL = '\n\n<!-- flow:tool --' + '>';
const MARKS = /<!-- flow:(?:tool|claim|release|head|first|tested)\b/;
// The comments of the versions before that had no mark, each by its whole form.
const BEFORE = /^(?:Claimed by [^\n]*\((?:design|build)\)|Handed in \((?:wait-input|wait-output)\)\.|Released: [^\n]*\((?:session|run):[\w/-]+\)\.|The check refused a hand-in with the points below\.)/;
const ofTool = (c) => { const t = String(c.body || ''); return gh.bots.includes((c.user || {}).login) || MARKS.test(t) || BEFORE.test(t); };
// Whether it is the comment of a hand-in.
const handedIn = (c) => ofTool(c) && String(c.body || '').startsWith('Handed in');
const ahead = (comments) => { const last = (comments || []).filter((c) => trusted(c) && handedIn(c)).pop(); return !!last && /<!-- flow:first\b/.test(last.body); };
const FIND = 'A find for this card, by the ';
const isFind = (c) => String(c.body || '').startsWith(FIND);
// Its own words, and none that it quotes.
const REPLACES = /\bthis (?:text|design|version|comment)\b[^.\n]{0,40}\b(?:replaces|supersedes|takes the place of)\b|\b(?:bless|yes)\b[^.\n]{0,20}\b(?:holds|is|counts) for this text\b/i;
const newer = (comments) => {
  const all = (comments || []).filter(trusted);
  return all.slice(all.findLastIndex(handedIn) + 1).filter((c) => (isFind(c) || !ofTool(c)) && !parse(c) && REPLACES.test(String(c.body || '').replace(/^\s*>.*$/gm, ''))).pop() || null;
};
// The one door of what the tool writes as a comment (SPEC R5.o). Its marks stand at two places: a record is the first line, and the others are the last lines, each a line of its own. A mark
// anywhere else is from a text that the tool repeats: a row of an issue, a title, an error. Readers trust the marks of such a comment, so there it is broken.
// A text of somebody else that goes over lines and ends the comment is broken before (`unmarked`, src/card.js).
const FIRST_LINE = new RegExp(`^<!-- (?:${MARK}|flow:(?:look|tested)) \\{[^\\n]*?\\} -{2}>`);
const LAST_LINES = /(?:\s*\n<!-- flow:(?:tool|claim|release|head|first)(?: (?:\{[^\n<>]*\}|\[[\d,]*\]))? -{2}>)+\s*$/;
function sealed(text) {
  const [start] = FIRST_LINE.exec(text) || [''], rest = text.slice(start.length), [end] = LAST_LINES.exec(rest) || [''];
  return start + rest.slice(0, rest.length - end.length).replace(/<!--/g, '<! --') + end;
}
const marked = (text) => { const t = sealed(text); return MARKS.test(t) || t.startsWith(`<!-- ${MARK}`) ? t : t.replace(/\s+$/, '') + TOOL; };

function parse(comment) {
  const body = String((comment && comment.body) || '').replace(/\r\n/g, '\n');
  if (body.startsWith(OLD_INTEGRATOR) || (body.startsWith(INTEGRATOR) && !/^\w/.test(body.slice(INTEGRATOR.length)))) {
    return { act: 'bless', tab: 'input', integrator: true, text: body.trim() };
  }
  const m = RECORD.exec(body);
  if (!m) return null;
  try {
    return Object.assign(JSON.parse(m[1]), { text: body.slice(m[0].length).replace(/^\*\*[^*]+\*\*[^\n]*\n?/, '').trim() });
  } catch (e) {
    return { bad: true };
  }
}

const both = (r) => (r.design ? [{ ...r, tab: 'input', part_sha256: r.design, lines: undefined, notes: undefined, text: '', words: r.text }, r] : [r]);
const records = (comments) => (comments || []).filter(trusted).map((c) => ({ c, r: parse(c) })).filter((x) => x.r).flatMap((x) => both(Object.assign(x.r, { c: x.c })));
// A session writes with the token of the person, and says so in its record: by "session". Its yes to a design lets a worker start. Its yes to
// an output counts only with what the person said, in quotation marks, and with the number of the issue: else it is the session's own.
const wordsOf = (r) => (/"[^"\n]*\S\s+\S[^"\n]*"/.exec(String(r.text || '')) || [''])[0].slice(0, 300);
const quotes = (r, number) => !!wordsOf(r) && new RegExp(`#${number}\\b`).test(r.text);
const heard = (r, number) => r.by !== 'session' || r.tab !== 'output' || !/^bless/.test(r.act) || quotes(r, number);
// Sessions started designs on a general word of the person, and such a comment may name its own issue: so here the quotation has to name it.
const heardDesign = (r, number) => r.by !== 'session' || quotes({ text: (String(r.words || r.text || '').match(/"[^"\n]*"/g) || []).join(' ') }, number);

// A session says so in its record. One that leaves that out is seen where GitHub says that an app wrote the comment for the account: a tap on the page has a token of the
// person and no app. A program with such a token of its own looks like the person, and nothing here tells them apart.
const giver = (r) => (r.by === 'tool' ? 'tool' : r.by === 'session' || (r.c && (r.c.performed_via_github_app || (r.c.user || {}).type === 'Bot')) ? 'session' : 'person');

// The answer that one stands for: a yes of the tool that says that a yes of before holds on is that one.
const behind = (comments, r) => (r && r.stands && records(comments).find((x) => x.c.id === r.stands)) || r;
// Whether a yes to a result that says it is the tool's has nothing behind it. The rule lets a result in from a workflow alone, so the bot of GitHub wrote that comment, and nobody changed it. A session writes with
// the person's token, and the tool in it may only say that a yes stands: then that yes is there, older, and good by itself, and nothing was handed in since. A yes to a design is no matter of this: the round gives it in a session.
function groundless(comments, r, number) {
  if (r.by !== 'tool' || r.tab !== 'output' || !/^bless/.test(r.act) || (gh.bots.includes((r.c.user || {}).login) && (!r.c.updated_at || r.c.updated_at === r.c.created_at))) return false;
  const all = records(comments).filter((x) => !x.bad), at = all.findIndex((x) => x.c.id === r.c.id), to = r.stands && all.slice(0, at < 0 ? undefined : at).find((x) => x.c.id === r.stands && x.tab === 'output');
  const list = comments || [], since = to ? list.slice(list.indexOf(to.c) + 1, list.indexOf(r.c)) : [];
  return !to || since.some((c) => trusted(c) && handedIn(c)) || !/^bless/.test(to.act) || !!to.integrator || !heard(to, number) || groundless(comments, to, number);
}
const isNo = (r) => r.act === 'send-back' || r.act === 'take-back';
const newest = (comments) => records(comments).filter((r) => !r.bad).pop() || null;

module.exports = { MARK, FIND, trusted, ofTool, handedIn, newer, ahead, isFind, sealed, marked, parse, records, newest, behind, heard, heardDesign, giver, isNo, groundless, wordsOf };
