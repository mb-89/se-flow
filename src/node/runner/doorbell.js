// The doorbell (se-flow #27): the runner's hand-in, the sweep's end and the repository's events fire a scheduled
// task's API trigger. The fire URL is the repository variable FLOW_INTEGRATOR_FIRE_URL (the setting
// integrator_fire_url); its token is the repository secret FLOW_INTEGRATOR_FIRE_TOKEN, which no agent sees.
// Not in use for now (the integrator's tests, 21 Dec): a fire, by hand or through the URL, starts a fresh session
// with no repository and no session tools, so it reaches no relay and no integrator. With the variable unset, nothing
// rings and no ring job starts (PLAN.md, "Limits of today: why there is no doorbell"); the relay's hourly wake and the integrator's own wake every integrator_check_min carry
// the work. A ring that fails never fails the run: it is said, and the look catches up.
// The endpoint: https://code.claude.com/docs/en/routines.md ("Trigger a scheduled task").
const BETA = 'experimental-cc-routine-2026-04-01';
const URL_RE = /^https:\/\/api\.anthropic\.com\/v1\/claude_code\/routines\/[A-Za-z0-9_-]+\/fire$/;

// The ring's text: what happened, as plain lines. The task receives it as untrusted data, and its prompt says to read it.
function payload({ repo, event, number, outcome, kind, why, link }) {
  return [`se-flow doorbell for ${repo}`, `event: ${event}`, number != null ? `card or pull request: #${number}` : '', outcome ? `outcome: ${outcome}` : '', kind ? `kind: ${kind}` : '', why ? `why: ${why}` : '', link ? `link: ${link}` : '']
    .filter(Boolean).join('\n').slice(0, 4000);
}

// Rings once: { rang: true, session } or { rang: false, why }.
async function ring({ url, token, text, fetch }) {
  if (!url) return { rang: false, why: 'No ring: the repository variable FLOW_INTEGRATOR_FIRE_URL is not set; the integrator looks every integrator_check_min.' };
  if (!token) return { rang: false, why: 'No ring: the secret FLOW_INTEGRATOR_FIRE_TOKEN is not set; the integrator looks every integrator_check_min.' };
  if (!URL_RE.test(url)) return { rang: false, why: `No ring: FLOW_INTEGRATOR_FIRE_URL "${url}" is no fire URL; expected https://api.anthropic.com/v1/claude_code/routines/<id>/fire; remedy: copy the Fire URL of the relay task's API trigger into the repository variable FLOW_INTEGRATOR_FIRE_URL` };
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'anthropic-beta': BETA, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    const body = await r.text();
    if (!r.ok) return { rang: false, why: `The doorbell answered ${r.status}: ${body.slice(0, 200)}; expected 200; remedy: check the secret FLOW_INTEGRATOR_FIRE_TOKEN and the variable FLOW_INTEGRATOR_FIRE_URL (the integrator's look catches up)` };
    let a = {};
    try { a = JSON.parse(body || '{}'); } catch (e) { a = {}; }
    return { rang: true, session: a.claude_code_session_url || a.claude_code_session_id || '' };
  } catch (e) {
    return { rang: false, why: `The doorbell could not be reached (${e.message}); remedy: none needed, the integrator's look catches up` };
  }
}

module.exports = { ring, payload, BETA, URL_RE };
