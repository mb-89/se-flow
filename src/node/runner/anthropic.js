// A small client of the Claude API for the batch sweep: the Messages API and the Message Batches API, with fetch.
// It signs in the way the run signs in (the person, 21 Dec):
// - with a key, FLOW_BATCH_KEY or ANTHROPIC_API_KEY, where there is one (x-api-key);
// - else by Workload Identity Federation: ANTHROPIC_FEDERATION_RULE_ID, ANTHROPIC_ORGANIZATION_ID and the GitHub
//   identity token in ANTHROPIC_IDENTITY_TOKEN_FILE (or ANTHROPIC_IDENTITY_TOKEN); ANTHROPIC_SERVICE_ACCOUNT_ID and
//   ANTHROPIC_WORKSPACE_ID where set. The identity token is exchanged once at POST /v1/oauth/token (the jwt-bearer
//   grant), and the access token serves every call of the job until two minutes before it expires; then the file is
//   read again (the API takes each identity token once, and the job's sign-in step keeps the file fresh) and
//   exchanged again. https://platform.claude.com/docs/en/manage-claude/workload-identity-federation
const fs = require('fs');
const door = require('../door.js');

const API = 'https://api.anthropic.com/v1';
// The version of the API every call names (src/node/platform.js watches it).
const VERSION = '2023-06-01';
const GRANT = 'urn:ietf:params:oauth:grant-type:jwt-bearer';
const EARLY_S = 120;
const ANSWER_LIMIT_S = 1200;

// The way the batch door signs in, from the environment: { way: 'key', key } | { way: 'identity', ... } | null.
function signInOf(env) {
  env = env || process.env;
  const key = env.FLOW_BATCH_KEY || env.ANTHROPIC_API_KEY;
  if (key) return { way: 'key', key };
  if (env.ANTHROPIC_FEDERATION_RULE_ID && env.ANTHROPIC_ORGANIZATION_ID && (env.ANTHROPIC_IDENTITY_TOKEN_FILE || env.ANTHROPIC_IDENTITY_TOKEN)) {
    return {
      way: 'identity',
      rule: env.ANTHROPIC_FEDERATION_RULE_ID,
      organization: env.ANTHROPIC_ORGANIZATION_ID,
      serviceAccount: env.ANTHROPIC_SERVICE_ACCOUNT_ID || '',
      workspace: env.ANTHROPIC_WORKSPACE_ID || '',
      tokenFile: env.ANTHROPIC_IDENTITY_TOKEN_FILE || '',
      token: env.ANTHROPIC_IDENTITY_TOKEN || '',
    };
  }
  return null;
}

// The headers that sign one call in: the key's, or a Bearer access token from the exchange, renewed before it ends.
function signer(how, { fetchImpl, wait, now = () => Date.now(), readFile = (f) => fs.readFileSync(f, 'utf8') }) {
  if (how.way === 'key') return async () => ({ 'x-api-key': how.key });
  let held = null;
  async function exchange() {
    const assertion = (how.tokenFile ? readFile(how.tokenFile) : how.token).trim();
    if (!assertion) throw new Error(`runner: the identity token is empty (${how.tokenFile || 'ANTHROPIC_IDENTITY_TOKEN'}); expected GitHub's identity token there; remedy: check the sign-in step of the workflow`);
    const body = { grant_type: GRANT, assertion, federation_rule_id: how.rule, organization_id: how.organization };
    if (how.serviceAccount) body.service_account_id = how.serviceAccount;
    if (how.workspace) body.workspace_id = how.workspace;
    // The API takes each identity token once, so this POST goes again only where nothing was sent.
    const r = await door.send('the sign-in by the identity (POST /v1/oauth/token)', `${API}/oauth/token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }, { fetchImpl, wait });
    const a = JSON.parse(r.text);
    if (!a.access_token) throw new Error('runner: the sign-in by the identity answered no access_token; expected one; remedy: run again, and check the federation rule');
    held = { token: a.access_token, until: now() + (Number(a.expires_in) || 300) * 1000 };
  }
  return async () => {
    if (!held || now() >= held.until - EARLY_S * 1000) await exchange();
    return { authorization: `Bearer ${held.token}` };
  };
}

function client({ env = process.env, key, fetchImpl, now, readFile, wait } = {}) {
  const how = key ? { way: 'key', key } : signInOf(env);
  if (!how) {
    throw new Error('runner: the batch sweep cannot sign in to the Claude API: there is neither ANTHROPIC_API_KEY nor the identity (ANTHROPIC_FEDERATION_RULE_ID, ANTHROPIC_ORGANIZATION_ID, ANTHROPIC_IDENTITY_TOKEN_FILE); expected one of them; remedy: node flow.html setup shows both ways, or sweep with --door list');
  }
  const sign = signer(how, { fetchImpl, wait, now, readFile });
  async function call(method, path, body, limitS) {
    const headers = Object.assign({ 'anthropic-version': VERSION, 'content-type': 'application/json' }, await sign());
    const r = await door.send('the Claude API', path.startsWith('http') ? path : API + path, { method, limitS, headers, body: body === undefined ? undefined : JSON.stringify(body) }, { fetchImpl, wait });
    return r.text;
  }
  const json = async (m, u, b, limitS) => JSON.parse(await call(m, u, b, limitS));
  return {
    way: how.way,
    messages: {
      // The answer comes whole, at the end of the model's work: no sign for minutes is no fault.
      create: (params) => json('POST', '/messages', params, ANSWER_LIMIT_S),
      batches: {
        create: ({ requests }) => json('POST', '/messages/batches', { requests }),
        list: async () => (await json('GET', '/messages/batches?limit=20')).data || [],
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

// Why an error of the API says that it refused the sign-in; '' when it says something else.
const signInRefused = (e) => (!e.passing && (e.status === 401 || e.status === 403 || /sign-in|identity token/.test(e.message)) ? `the API refused the sign-in (${String(e.message).slice(0, 200)})` : '');

// The runner's sign-in check (PLAN.md step 4): one short call on the cheapest model. Answers { ok: true, way }, or
// { ok: false, kind, why } with the kind of a release: api-closed (no credits, the spend limit, billing), sign-in
// (refused, or no way to sign in), platform (any other answer; the card goes back all the same).
async function probe({ model, env = process.env, clientImpl } = {}) {
  const { apiClosed, PLATFORM } = require('./verdict.js');
  let c;
  try {
    c = clientImpl || client({ env });
  } catch (e) {
    return { ok: false, kind: 'sign-in', why: 'the job has neither a key nor the identity to sign in to the Claude API' };
  }
  try {
    await c.messages.create({ model, max_tokens: 1, thinking: { type: 'disabled' }, messages: [{ role: 'user', content: 'ok' }] });
    return { ok: true, way: c.way };
  } catch (e) {
    const closed = apiClosed(e.message, e.status);
    if (closed) return { ok: false, kind: require('../../api.js').API_CLOSED, why: closed };
    if (signInRefused(e)) return { ok: false, kind: 'sign-in', why: signInRefused(e) };
    return { ok: false, kind: PLATFORM, why: `the API answered no (${String(e.message).slice(0, 200)})` };
  }
}

module.exports = { client, signInOf, signInRefused, probe, GRANT, API, VERSION };
