// What a repository needs before the flow runs in it (SPEC R5.r): the page looks at what a token may see on GitHub, and
// names the steps in their order, each with its link. What the project needs itself stands in src/parts.js, as for
// `setup`. Pure: look() gets the function that asks GitHub; the cockpit draws the steps.
'use strict';
const def = require('../definition.js');
const parts = require('../parts.js');
const { FILE, RECORD, TAKE } = require('../manifest.js');

const FILES = Object.values(parts.WORKFLOWS).map((w) => w.file);
const TOKENS_URL = 'https://github.com/settings/personal-access-tokens';

// ask(path below the repository) -> data, or an error with `status`. A list is null where the token may not see it.
// waits(error): whether GitHub asks to wait, which says nothing of a right.
async function look(ask, waits = () => false) {
  const list = async (path) => { try { return await ask(path); } catch (e) { if (e.status === 404) return []; if (e.status === 403 && !waits(e)) return null; throw e; } };
  // Page by page: a project may have more than a hundred labels.
  const all = async (path, n = 1) => { const l = await list(path + (n > 1 ? '&page=' + n : '')); return l && l.length === 100 ? l.concat(await all(path, n + 1) || []) : l; };
  let repo;
  try { repo = await ask(''); } catch (e) { if (![401, 403, 404].includes(e.status) || waits(e)) throw e; return { found: false }; }
  const [flows, tool, labels, rules] = await Promise.all([list('/contents/.github/workflows'), list('/contents/' + FILE.split('/')[0]),
    all('/labels?per_page=100'), list('/rules/branches/' + encodeURIComponent(repo.default_branch))]);
  const names = (l) => l && l.map((x) => String(x.name).toLowerCase());
  const have = names(labels);
  return {
    found: true, hidden: !!repo.private, issues: repo.has_issues !== false, base: repo.default_branch,
    files: flows && FILES.filter((f) => !names(flows).includes(f)),
    // The tool itself, or what gets it from the address that the project names.
    tool: tool && [[FILE], [RECORD, TAKE]].some((form) => form.every((f) => names(tool).includes(f.split('/')[1]))),
    // The mark of provisional work is missing nowhere: GitHub makes a label at its first use, and most projects never use this one.
    labels: have && parts.labelsOf().filter((l) => !have.includes(l.name.toLowerCase()) && l.name !== def.marks.provisional.label),
    rules: rules && rules.map((r) => r.type),
  };
}

// What is not there, in words, for the light of the repository.
function missing(f) {
  if (!f.found) return [];
  const labels = (f.labels || []).length;
  return [!f.issues && 'the issues, which are off', !f.files && 'a right of the token to read its files',
    f.files && f.files.length && f.files.length + ' of ' + FILES.length + ' workflows', f.tool === false && 'the file ' + FILE,
    labels && labels + (labels === 1 ? ' label' : ' labels')].filter(Boolean);
}

// GitHub's page for a new token, filled in (docs.github.com, "Pre-filling fine-grained personal access token details").
// The choice of the repository has no parameter: the person makes it there.
function tokenUrl(repo, hidden) {
  const q = new URLSearchParams({ name: ('se-flow ' + repo.split('/')[1]).slice(0, 40), description: 'The cockpit of se-flow: it reads the issues and writes the answers.', target_name: repo.split('/')[0], expires_in: '90', issues: 'write' });
  if (hidden) for (const right of ['contents', 'actions']) q.set(right, 'read');
  return TOKENS_URL + '/new?' + q;
}

const forAgent = (repo) => `Set up se-flow in the repository ${repo}, in one pull request.
1. Take the tool, outside the project: curl -fsSL -o /tmp/flow.html ${parts.DEV_URL}
2. In a checkout of ${repo}, run: node /tmp/flow.html setup --write --repo ${repo}
   It writes the workflows ${FILES.join(', ')}, the tool at ${FILE}, and the files of the sessions: .mcp.json, .claude/agents, the rules in .claude/settings.json, and a draft of my work model. Name the rules in the pull request.
   Does the project refuse a file of 2 MB? Then take the flow.html of a release of se-flow in step 1, and add --pin <its address>: the project then names the tool and holds no copy.
3. Run setup again without --write. Do each step it still names that a file of the project settles.
4. Ask me whether the project has a Claude sign-in for its runs, and write it down: setup --write --sign-in yes, or no.
5. Open the pull request. Tell me what is left that only I can do: secrets and settings of the repository, and the work model, which I read and correct myself.
Never ask me for a secret, and write none into a file.`;

// The steps: { id, title, done: true | false | null (the page cannot see it), says: [text], links: [{ text, href }],
// copy: a text to copy, act: what the page can do itself }. know.token: the tail of the token that serves the repository;
// know.none: this browser has no token; know.wrote: the page has written there; know.refused: a write was refused.
function steps(repo, f, know = {}) {
  const at = 'https://github.com/' + repo, on = f.found;
  const open = (l) => (!on || !l ? null : l.length === 0);
  const right = '"Issues: Read and write"' + (on && !f.hidden ? '' : ', and "Contents: Read-only" and "Actions: Read-only" for a private repository');
  const reached = on && !know.refused && (f.hidden || know.wrote);
  const rule = open(f.rules && ['pull_request', 'required_status_checks'].filter((t) => !f.rules.includes(t)));
  return [
    { id: 'name', title: 'The repository', done: know.none ? null : on && f.issues,
      says: [know.none ? 'Not looked at yet: this browser has no token.' : !on ? 'GitHub shows no ' + repo + '. The name is wrong, or it is private and no token reaches it yet.' : f.issues ? 'It is there, and it is ' + (f.hidden ? 'private.' : 'public.') : 'Its issues are off, and the flow keeps its work in them. Tick "Issues" under Features.'],
      links: on && !f.issues ? [{ text: 'Settings of ' + repo, href: at + '/settings' }] : on ? [] : [{ text: 'Look at it on GitHub', href: at }] },
    { id: 'token', title: 'A GitHub token', done: !on || know.refused ? false : reached ? true : null,
      says: reached ? ['Your token ' + (know.token || '') + ' reaches it. You need no new one.'] : [
        know.none ? 'This browser has no token yet. The one from your other browser works here too.' : !on ? 'No token you gave reaches it.' : know.refused ? 'Your token may read it, not write.' : 'It is public, so each token can read it. Whether yours may write there, the page learns when it writes: with the labels below, or with your first answer.',
        'If you have a token for ' + repo.split('/')[0] + ', open it on GitHub, choose Edit, and add the repository to it. The token stays the same, so you paste nothing.',
        'Else make a new one. Its page opens filled in. Choose "Only select repositories" and ' + repo + '; the rights are ' + right + '. Then paste it here.'],
      links: reached ? [] : [{ text: 'Your tokens', href: TOKENS_URL }, { text: 'A new token, filled in', href: tokenUrl(repo, on ? f.hidden : true) }], act: reached ? null : 'token' },
    { id: 'files', title: 'The files of the flow', done: !on || !f.files || f.tool === null ? null : !f.files.length && f.tool,
      says: [on && f.files && (f.files.length || !f.tool) ? 'Missing: ' + f.files.concat(f.tool ? [] : FILE).join(', ') + '.' : on && f.files ? 'The ' + FILES.length + ' workflows and the tool are there.' : 'The page cannot see them' + (on ? ': the token may not read the files.' : '.'),
        'An agent does this step. Copy the text and give it to a session with this repository.'],
      links: [{ text: 'Its workflows', href: at + '/actions' }], copy: forAgent(repo) },
    { id: 'labels', title: 'The labels', done: open(f.labels), act: on && f.labels && f.labels.length ? 'labels' : null,
      says: [on && f.labels ? (f.labels.length ? 'Missing: ' + f.labels.map((l) => l.name).join(', ') + '. The page makes them for you.' : 'All ' + parts.labelsOf().length + ' are there.') : 'The page cannot see them yet.'],
      links: [{ text: 'Its labels', href: at + '/labels' }] },
    { id: 'actions', title: 'What its workflows may do', done: null, says: [parts.PULLS], links: [{ text: 'Actions settings', href: at + '/settings/actions' }] },
    { id: 'secret', title: 'The Claude sign-in', done: null,
      says: [parts.CREDITS, 'Then make an API key in the Console, and paste it on the page below as the secret ' + parts.SECRET + '. Never paste it here. Without it every run is a dry run.'],
      links: [{ text: 'Add the secret ' + parts.SECRET, href: at + '/settings/secrets/actions/new' }, { text: 'Keys in the Console', href: 'https://console.anthropic.com/settings/keys' }] },
    { id: 'rule', title: 'A rule for ' + (f.base || 'the base branch'), done: rule,
      says: [rule === null ? 'The page cannot see it.' : rule ? 'A rule asks for a pull request and for checks.' : 'No rule asks for both a pull request and checks. You can leave this out.', 'It is about the workflow that runs your checks. ' + parts.rule(f.base || 'the base branch')],
      links: [{ text: 'Its rules', href: at + '/settings/rules' }] },
  ];
}

module.exports = { look, missing, steps, tokenUrl, TOKENS_URL };
