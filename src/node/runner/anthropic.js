// A small client of the Claude API for the batch sweep: the Messages API and the Message Batches API, with fetch.
// It signs in with ANTHROPIC_API_KEY. The agent run signs in through Claude Code, which also takes GitHub's
// identity token; this client does not.
const API = 'https://api.anthropic.com/v1';

function client({ key = process.env.FLOW_BATCH_KEY || process.env.ANTHROPIC_API_KEY, fetchImpl = globalThis.fetch } = {}) {
  if (!key) {
    throw new Error('runner: the batch sweep has no ANTHROPIC_API_KEY; expected the repository secret ANTHROPIC_API_KEY; remedy: add it (node flow.html setup shows how), or sweep with --door list');
  }
  async function call(method, url, body) {
    const answer = await fetchImpl(url.startsWith('http') ? url : API + url, {
      method,
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await answer.text();
    if (!answer.ok) {
      const e = new Error(`the Claude API answers ${answer.status}: ${text.slice(0, 300)}`);
      e.status = answer.status;
      throw e;
    }
    return text;
  }
  const json = async (m, u, b) => JSON.parse(await call(m, u, b));
  return {
    messages: {
      create: (params) => json('POST', '/messages', params),
      batches: {
        create: ({ requests }) => json('POST', '/messages/batches', { requests }),
        retrieve: (id) => json('GET', `/messages/batches/${id}`),
        results: async (id) => {
          const b = await json('GET', `/messages/batches/${id}`);
          const text = await call('GET', b.results_url || `/messages/batches/${id}/results`);
          return text.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
        },
      },
    },
  };
}

module.exports = { client };
