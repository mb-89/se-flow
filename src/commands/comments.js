// `comments <issue>` (SPEC R8.g): an issue, open or closed, with all its comments as GitHub gives them now. It keeps and reads no saved
// copy. `answers` says for each answer who wrote it, as far as GitHub and the record tell (src/answers.js).
const act = require('../node/act.js');
const answers = require('../answers.js');
const { client } = require('../node/github-write.js');

module.exports = {
  name: 'comments',
  async run(args) {
    const a = act.parse(args, { repo: 'owner/name', json: true });
    const n = act.numberOf(a._[0]);
    const { request, repo } = client({ repo: a.repo });
    const issue = await request('GET', `issues/${n}`);
    if (issue.pull_request) throw new Error(`#${n} is a pull request; expected an issue; remedy: name the issue that it closes`);
    const comments = await act.comments(request, n);
    const said = answers.said(comments);
    if (a.json) console.log(JSON.stringify({ repo: repo.full, number: n, body: issue.body || '', comments, answers: said }, null, 2));
    else console.log([`#${n} ${issue.title}: ${comments.length} comments, ${said.length} answers`, ...said.map((x) => `  ${x.at} ${x.bad ? 'an answer that cannot be read' : `${x.act} (${x.tab})`}, by ${answers.WRITER[x.writer]}${x.edited ? ', edited later' : ''}`)].join('\n'));
    return 0;
  },
};
