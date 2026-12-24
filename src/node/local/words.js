// What the texts for a worker and the refusals say of GitHub, and what they say where a project has no connection (SPEC R10.f): each text once, as it stands in the
// tool. A test looks that each first one is still there. No text of an issue goes through here.
'use strict';
const { LINK } = require('../../blockers.js');

const WORDS = [
  ['a GitHub issue whose body names', 'an issue whose text names'],
  ['A build: commit, then `git push origin HEAD:work/<id>`. What is not on GitHub is lost, and the hand-in refuses it.', 'A build: commit on the branch `work/<id>`, in this repository. Push it nowhere. What is not committed is not handed in.'],
  ["and push again. A build's push opens its pull request.", 'and push again.'],
  ['Before you hand in, message the integrator what the session shall do, on which branch, and what counts as passed; it starts one, and what that saw comes back to you, into this same hand-in. Go on with the rest meanwhile. (A run of the API gives the issue back with that as its reason.)', 'You work alone here: do it yourself, or say in the evidence what is missing.'],
  ['push the branch; open the pull request; CI runs', 'commit on the branch; the program checks it at the merge'],
  ['; open the pull request', ''],
  ['"nothing" lets the design start with no bless, once a second agent has looked and found nothing either, and it\n     serves a requirement that exists. Say it only', 'Here "nothing" saves the person no bless of the design. Say it only'],
  ['; --sign-in yes or no says whether the project has a Claude sign-in, where setup cannot read it', ''],
  ['message the integrator what the session shall do, on which branch, and what counts as passed; it starts one, and what that saw comes back to you, into this same hand-in; a run of the API gives the issue back with that as its reason; could the integrator not do it either? Then say so there, with its words', 'do it yourself; can you not? Then say so there, with the word integrator and why'],
  [LINK, 'write them with the text of a new issue: a link is made with it'],
];
const said = (text) => WORDS.reduce((t, [a, b]) => t.split(a).join(b), text);

module.exports = { WORDS, said };
