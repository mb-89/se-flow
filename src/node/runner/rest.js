// The runner's own calls to GitHub's REST API: start a workflow and read its runs, their jobs and their signs
// (`start`, `watch`). Reading cards, claims and hand-ins go through cards A2 and A3 (deps.js). The time limit, the retry and
// the errors are the one door's (src/node/door.js), or those of `api`, another way to the answers (src/node/local/index.js).
const { github } = require('../door.js');

function door(repo, token, { fetchImpl, wait, cache, api = null } = {}) {
  if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) {
    throw new Error(`runner: the repository is "${repo || ''}"; expected owner/name; remedy: pass --repo owner/name or set GITHUB_REPOSITORY`);
  }
  api = api || github({ token, fetchImpl, wait, cache });
  const r = `repos/${repo}`;
  // The runs this door started and has not read yet. GitHub knows a new run a moment after it gave its id.
  const fresh = new Set();
  return {
    api,
    runs: async (workflow, n = 10) => ((await api('GET', `${r}/actions/workflows/${workflow}/runs?per_page=${n}`)) || {}).workflow_runs || [],
    // Null: started here, and GitHub does not show it yet. Look again. Any other run that is not there is an error.
    run: async (id) => {
      let got;
      try { got = await api('GET', `${r}/actions/runs/${id}`); } catch (e) { if (e.status === 404 && fresh.has(String(id))) return null; throw e; }
      fresh.delete(String(id));
      return got;
    },
    // Starts the failed jobs of a run once more: the run keeps its id, and its next attempt begins.
    rerun: (id) => api('POST', `${r}/actions/runs/${id}/rerun-failed-jobs`),
    jobs: async (id) => ((await api('GET', `${r}/actions/runs/${id}/jobs?per_page=100`)) || {}).jobs || [],
    // A job's annotations: each part of the runner signs its state there (the title is the state).
    annotations: async (jobId) => (await api('GET', `${r}/check-runs/${jobId}/annotations?per_page=100`)) || [],
    log: (jobId) => api.text(`${r}/actions/jobs/${jobId}/logs`),
    // Starts a workflow. Where GitHub gives the new run's id (return_run_details), the answer holds it.
    // A GitHub that does not know the field refuses it (422): then the start goes without it, and `watch` finds the run
    // by its name.
    dispatch: async (workflow, ref, inputs) => {
      const url = `${r}/actions/workflows/${workflow}/dispatches`;
      try {
        const answer = await api('POST', url, { ref, inputs, return_run_details: true });
        const id = answer && (answer.workflow_run_id || answer.id);
        if (id) fresh.add(String(id));
        return answer;
      } catch (e) {
        if (e.status !== 422 || !/return_run_details/.test(e.message)) throw e;
        return api('POST', url, { ref, inputs });
      }
    },
    defaultBranch: async () => ((await api('GET', r)) || {}).default_branch || '',
    hasBranch: async (name) => { try { return !!(await api('GET', `${r}/branches/${encodeURIComponent(name)}`)); } catch (e) { if (e.status === 404) return false; throw e; } },
    issue: (n) => api('GET', `${r}/issues/${n}`),
    comments: async (n) => {
      const out = [];
      for (let page = 1; ; page += 1) {
        const got = (await api('GET', `${r}/issues/${n}/comments?per_page=100&page=${page}`)) || [];
        out.push(...got);
        if (got.length < 100) return out;
      }
    },
    labels: async () => {
      const out = [];
      for (let page = 1; ; page += 1) {
        const got = (await api('GET', `${r}/labels?per_page=100&page=${page}`)) || [];
        out.push(...got);
        if (got.length < 100) return out;
      }
    },
    addLabel: (name, color, description) => api('POST', `${r}/labels`, { name, color, description }),
    variables: async () => ((await api('GET', `${r}/actions/variables?per_page=100`)) || {}).variables || [],
    // Whether the API box has a sign-in: true, false, or null where the token may not read the names.
    async signedIn() {
      try {
        const names = new Set([...(await this.variables()), ...(await this.secrets())].map((x) => x.name));
        return names.has('ANTHROPIC_API_KEY') || (names.has('ANTHROPIC_FEDERATION_RULE_ID') && names.has('ANTHROPIC_ORGANIZATION_ID'));
      } catch (e) { if (e.passing) throw e; return null; }
    },
    secrets: async () => ((await api('GET', `${r}/actions/secrets?per_page=100`)) || {}).secrets || [],
  };
}

module.exports = { door };
