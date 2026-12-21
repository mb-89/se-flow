// The runner's own calls to GitHub's REST API: start a workflow and read its runs, their jobs and their signs
// (`start`, `watch`), and the heartbeat comment. Reading cards, claims and hand-ins go through cards A2 and A3 (deps.js). The token is held in memory
// only, so the heartbeat can take it on standard input and no process's environment holds it (SE's rule).
// GitHub's passing errors (HTTP 502, 503, 504) are tried again, three times in all.

function door(repo, token, { fetchImpl = require('../https.js').fetch, wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) {
    throw new Error(`runner: the repository is "${repo || ''}"; expected owner/name; remedy: pass --repo owner/name or set GITHUB_REPOSITORY`);
  }
  async function api(method, path, body) {
    let answer;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      answer = await fetchImpl(`https://api.github.com/${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'User-Agent': 'se-flow' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (![502, 503, 504].includes(answer.status) || attempt === 2) break;
      await wait(5000 * (attempt + 1));
    }
    const text = await answer.text();
    if (!answer.ok) throw new Error(`GitHub ${method} ${path} answers ${answer.status}: ${text.slice(0, 300)}; remedy: check the token's permissions in the workflow`);
    return text.trim() ? JSON.parse(text) : null;
  }
  const r = `repos/${repo}`;
  return {
    api,
    runs: async (workflow, n = 10) => ((await api('GET', `${r}/actions/workflows/${workflow}/runs?per_page=${n}`)) || {}).workflow_runs || [],
    run: (id) => api('GET', `${r}/actions/runs/${id}`),
    jobs: async (id) => ((await api('GET', `${r}/actions/runs/${id}/jobs?per_page=100`)) || {}).jobs || [],
    // A job's annotations: each part of the runner signs its state there (the title is the state).
    annotations: async (jobId) => (await api('GET', `${r}/check-runs/${jobId}/annotations?per_page=100`)) || [],
    // Starts a workflow. Where GitHub gives the new run's id (return_run_details), the answer holds it.
    // A GitHub that does not know the field refuses it (422): then the start goes without it, and `watch` finds the run
    // by its name.
    dispatch: async (workflow, ref, inputs) => {
      const url = `${r}/actions/workflows/${workflow}/dispatches`;
      try {
        return await api('POST', url, { ref, inputs, return_run_details: true });
      } catch (e) {
        if (!/answers 422/.test(e.message) || !/return_run_details/.test(e.message)) throw e;
        return api('POST', url, { ref, inputs });
      }
    },
    issue: (n) => api('GET', `${r}/issues/${n}`),
    comments: async (n) => {
      const out = [];
      for (let page = 1; ; page += 1) {
        const got = (await api('GET', `${r}/issues/${n}/comments?per_page=100&page=${page}`)) || [];
        out.push(...got);
        if (got.length < 100) return out;
      }
    },
    comment: (n, text) => api('POST', `${r}/issues/${n}/comments`, { body: text }),
    editComment: (id, text) => api('PATCH', `${r}/issues/comments/${id}`, { body: text }),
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
    secrets: async () => ((await api('GET', `${r}/actions/secrets?per_page=100`)) || {}).secrets || [],
  };
}

module.exports = { door };
