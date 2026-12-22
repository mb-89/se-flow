// The docs view (SPEC R1.d): the diagrams and tables of the flow, drawn by the page itself from flow.json when the
// address ends in #docs. Nobody draws them by hand. The layout library dagre (MIT) loads from cdnjs when the view
// opens; without it, the tables still show and each diagram says why it is missing.
'use strict';
const F = require('../definition.js');

const DAGRE = 'https://cdnjs.cloudflare.com/ajax/libs/dagre/0.8.5/dagre.min.js';
const NO_DAGRE = 'This diagram needs the layout library dagre from cdnjs.cloudflare.com, which did not load; check the connection, then reload.';

const CSS = `
#docs{color-scheme:light dark;--bg:light-dark(#ffffff,#0a0d18);--ink:light-dark(#0b0f1a,#e8ecf8);--mute:light-dark(#4a5368,#a3acc4);--zone:light-dark(#eef2ff,#141a2e);--cob:#1240e0;--cobi:light-dark(#1240e0,#7d9bff);--per:light-dark(#dce5ff,#1c2a5c);--new:light-dark(#c2410c,#fb923c)}
#docs *{box-sizing:border-box;min-width:0}
#docs{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 Inter,system-ui,sans-serif;overflow-x:clip;min-height:100vh}
#docs header{background:var(--cob);color:#fff;padding:28px 16px 24px}
#docs header div,#docs main{max-width:1240px;margin:0 auto}
#docs h1,#docs h2{font-family:"Space Grotesk",Inter,sans-serif;font-weight:600;line-height:1.05}
#docs h1{font-size:clamp(30px,5vw,48px);margin:0 0 10px}
#docs header p{margin:0;max-width:70ch;font-size:17px}
#docs main{padding:8px 16px 48px}
#docs h2{font-size:clamp(22px,3vw,30px);margin:40px 0 8px}
#docs p{max-width:70ch}
#docs .scroll{overflow-x:auto;background:var(--zone);border-radius:10px;padding:12px}
#docs figure{margin:0}
#docs figcaption{color:var(--mute);font-size:14px;margin-top:8px;max-width:70ch}
#docs svg{display:block;color:var(--ink)}
#docs svg text{font:13px Inter,system-ui,sans-serif;fill:currentColor}
#docs svg text.sub{fill:var(--mute);font-size:12px}
#docs svg .n rect,#docs svg .n polygon{fill:var(--bg);stroke:currentColor;stroke-width:1.4}
#docs svg .n.person rect,#docs svg .n.person polygon{fill:var(--per);stroke:var(--cobi);stroke-width:2}
#docs svg .n.new rect,#docs svg .n.new polygon{stroke:var(--new);stroke-dasharray:6 4}
#docs svg .e.new path{stroke:var(--new);stroke-dasharray:6 4}
#docs svg .n.end rect{fill:var(--ink)}#docs svg .n.end text{fill:var(--bg)}
#docs svg .e path{fill:none;stroke:currentColor;stroke-width:1.3}
#docs svg .e.reserved path{stroke:var(--cobi);stroke-width:2.4}
#docs svg .e text{font-size:12px}
#docs svg .lab{fill:var(--zone)}
#docs .key{display:flex;flex-wrap:wrap;gap:8px 20px;font-size:14px;color:var(--mute);margin:16px 0 0;padding:0;list-style:none}
#docs .key b{display:inline-block;width:26px;height:12px;border:1.5px solid currentColor;border-radius:3px;vertical-align:-1px;margin-right:6px}
#docs .key .p{background:var(--per);border-color:var(--cobi)}#docs .key .x{border-style:dashed;border-color:var(--new)}#docs .key .r{border:0;border-top:2.5px solid var(--cobi);border-radius:0;height:0}
#docs .cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:12px 32px}
#docs ol{padding-left:1.4em}#docs li{margin:6px 0;max-width:70ch}
#docs details{margin-top:24px}#docs summary{cursor:pointer;font-weight:600;min-height:44px;display:flex;align-items:center}
#docs pre{overflow-x:auto;background:var(--zone);padding:12px;border-radius:10px;font-size:13px;line-height:1.45}
#docs .copy{font:600 14px Inter,sans-serif;min-height:44px;padding:0 16px;border-radius:8px;border:1.5px solid var(--cobi);background:var(--bg);color:var(--cobi);cursor:pointer}
#docs .copy:focus-visible,#docs summary:focus-visible{outline:3px solid var(--cobi);outline-offset:2px}
#docs .note{font-size:13px;color:var(--mute)}

#docs table{border-collapse:collapse;width:100%;font-size:14px}
#docs th,#docs td{text-align:left;vertical-align:top;padding:8px 10px;border-bottom:1px solid color-mix(in srgb,var(--ink) 15%,transparent)}
#docs th{font-weight:600;color:var(--mute)}
#docs td code{white-space:nowrap}
#docs .tw{overflow-x:auto}
#docs svg .n.tool rect,#docs svg .n.tool polygon{stroke:var(--mute)}
#docs svg .e.tool path{stroke:var(--mute);stroke-dasharray:2 3}
#docs .h3{font:600 16px Inter,sans-serif;margin:8px 0}
#docs .weights{display:grid;gap:8px}
#docs .weights label{display:grid;grid-template-columns:64px 1fr;gap:10px;align-items:center;font-size:14px}
#docs .weights input{font:600 16px Inter,sans-serif;width:64px;min-height:44px;padding:0 8px;border-radius:8px;border:1.5px solid var(--cobi);background:var(--bg);color:var(--ink)}
#docs .weights input:focus-visible{outline:3px solid var(--cobi);outline-offset:2px}
#docs #t-sample tr.top td{font-weight:600}
#docs .key .t{border:0;border-top:2px dotted var(--mute);border-radius:0;height:0}
`;

const MARKUP = `
<header><div>
<p><a href="#" id="docs-back" style="color:#fff">Back to the queues</a></p>
<h1>The flow, drawn from its definition</h1>
<p>One flow definition, written as data, draws every picture and every table on this page. The same data runs the tool: a move it does not list is refused. Any agent asks the tool, with node, what its role does, and gets the same steps that are drawn here.</p>
</div></header>
<main>
<ul class="key">
<li><b class="p"></b>waits for a person</li>
<li><b class="x"></b>new with the flow tool</li>
<li><b class="r"></b>only a person</li>
<li><b class="t"></b>the tool by itself</li>
</ul>

<h2>1. The life of a card</h2>
<div class="scroll"><figure><svg id="f-life" role="img" aria-label="The states of a card from creation to merge, with each act, who may do it and its guard"></svg></figure></div>
<p class="note">Each arrow is one transition: the act, who may do it, and its guard. A card that fails its checks is never skipped: the tool sends it back for rework, so the pool only holds cards that pass. Only a card that waits for a person can be parked, and only by a person.</p>

<h2>2. Putting work in</h2>
<div class="scroll"><figure><svg id="f-put" role="img" aria-label="How a new card or milestone is checked against its template and lands in the backlog or in a plan"></svg></figure></div>
<p class="note">The template comes first, so neither a person nor an agent works by trial and error. A milestone is met when everything it depends on is met; an iteration is one milestone.</p>

<h2>3. Pulling work out</h2>
<div class="scroll"><figure><svg id="f-pull" role="img" aria-label="The decisions of pull: by role, then the filters a card must pass, then the order, then the claim"></svg></figure></div>
<p class="note">One command for every caller. The filters are fixed. The order is the pick algorithm of section 4. Parked cards are the second half of the review queue: none is shown while an unparked one waits.</p>

<h2>4. The pick algorithm</h2>
<p>Tiers come first. A card a person marks urgent goes first, and so does every open card on its path, even a tool in no milestone: marking the goal prioritizes the way there. Then the current milestone, then the next. Inside a tier, each card gets a score: what its wait costs, divided by its size. The cost is a weighted sum of what the card moves: work behind it, the border of what is done, a blessed design or started work waiting on it. How long a card has waited does not count: a card planned for later may wait. A project sets the weights; the tiers and terms are code, and the exact shape can change later.</p>
<div class="cols">
<div><h3 class="h3">Work queue weights</h3><div id="w-work" class="weights"></div></div>
<div><h3 class="h3">Try it: the work queue on six sample cards</h3>
<div class="tw"><table id="t-sample"><thead><tr><th>#</th><th>Card</th><th>Tier</th><th>Size</th><th>Score</th></tr></thead><tbody></tbody></table></div>
<p class="note">Change a weight and the order changes here. What waits for the person has an order of its own, the same on the page and in <code>waiting</code>: <span id="f-review"></span>.</p></div>
</div>

<h2>5. The dispatcher and the integrators</h2>
<div class="scroll"><figure><svg id="f-loop" role="img" aria-label="What the dispatcher does: it answers the person, and keeps one living integrator for each repository with work"></svg></figure></div>
<p class="note">The person starts one agent, the dispatcher, and talks to it. It asks <code>how dispatcher</code> and gets these steps. Each repository with work has one integrator, a session of its own, which does one round when it is woken: the tool picks the work and decides between a run and a session (<code>how integrator</code>). The bell, one hourly task that the person asks for, is all that rings. No number splits designers from builders: every worker pulls, and the order decides. Builds go first, so blessed designs are built first. Designs run further ahead only while too little waits for the person, who is the bottleneck.</p>

<h2>6. The runner on GitHub</h2>
<div class="scroll"><figure><svg id="f-runner" role="img" aria-label="How a run of the runner workflow takes the one card it was started for: the claim, the sign-in, the agent's acknowledgement, the work and the hand-in"></svg></figure></div>
<p class="note">A run works one card. The integrator's round starts it, or a person. Nothing else does. Each part shows its state as it ends, so the integrator knows within a few minutes that the run works the card, or why not. An API with no credits releases the card, and it is no failure of the card.</p>

<h2>7. Where Git comes in</h2>
<div class="scroll"><figure><svg id="f-git" role="img" aria-label="The transitions that touch Git: the branch at the build claim, the pull request at the build push, the merge at the output bless"></svg></figure></div>
<p class="note">A design needs no branch: the issue body holds it. Git starts when the build is claimed.</p>

<h2>8. Settings</h2>
<p>A project changes these, never the states or who may act. The values are the first version's.</p>
<div class="tw"><table id="t-settings"><thead><tr><th>Setting</th><th>Value</th><th>What it does</th></tr></thead><tbody></tbody></table></div>

<h2>9. Ask the tool</h2>
<p>Every role asks the tool how to do its part. The answers come from the same definition as the pictures.</p>
<div class="tw"><table id="t-cmds"><thead><tr><th>Command</th><th>Who asks</th><th>The answer</th></tr></thead><tbody></tbody></table></div>

<h2>How the definition runs the tool</h2>
<div class="cols">
<ol>
<li><b>One source.</b> The definition sits in the tool file's manifest. Every act looks up its transition. A move it does not list is refused, and the refusal names the moves that are listed.</li>
<li><b>Names map to code.</b> Each guard, score term and step is a name in the data and one function in the code. A test fails when a name has no function, or a function has no name.</li>
<li><b>Who may act is data.</b> <code>by</code> lists the roles; only a person is listed for a reserved act.</li>
</ol>
<ol start="4">
<li><b>The template follows the state.</b> The chapters a push must fill come from the target state, so <code>pull</code> names them before work starts.</li>
<li><b>Pictures, help and roles are renders.</b> This page, <code>help</code> and <code>how &lt;role&gt;</code> draw from the same data.</li>
<li><b>Checks are a transition, not a filter.</b> A card that fails is sent back by the tool. Nothing waits in the pool that a worker would have to step over.</li>
</ol>
</div>

<details><summary>The definition (flow.json)</summary>
<p><button class="copy" id="copy" type="button">Copy the definition</button> <span class="note" id="copied" aria-live="polite"></span></p>
<pre id="src"></pre>
</details>
</main>
`;

function loadDagre() {
  if (window.dagre) return Promise.resolve(true);
  return new Promise((ok) => {
    const s = document.createElement('script');
    s.src = DAGRE;
    s.crossOrigin = 'anonymous';
    s.referrerPolicy = 'no-referrer';
    s.onload = () => ok(!!window.dagre);
    s.onerror = () => ok(false);
    document.head.append(s);
  });
}

// Draws the diagrams and tables into #docs.
function drawAll() {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const wrap = (s, n) => {
    const out = [];
    for (const part of String(s).split('\n')) {
      let line = '';
      for (const w of part.split(' ')) {
        if (line && (line + ' ' + w).length > n) { out.push(line); line = w; } else { line = line ? line + ' ' + w : w; }
      }
      out.push(line);
    }
    return out;
  };
  const by = (roles) => roles.join(', ');
  // The pick algorithm: tiers first, then score = weighted cost of delay / size, highest first.
  const score = (q, card, weights) => q.terms.reduce((sum, t) => sum + (weights[t.id] ?? t.weight) * (card[t.id] || 0), 0) / Math.max(1, card[q.size.id] || 3);
  const formula = (q) => '(' + q.terms.map((t) => t.weight + '·' + t.id).join(' + ') + ') / ' + q.size.id;

  function draw(id, nodes, edges, rankdir) {
    if (!window.dagre) { const s = document.getElementById(id); if (s) s.outerHTML = '<p class="note">' + esc(NO_DAGRE) + '</p>'; return; }
    const g = new dagre.graphlib.Graph({multigraph: true});
    g.setGraph({rankdir, nodesep: 26, ranksep: 44, edgesep: 12, marginx: 8, marginy: 8});
    g.setDefaultEdgeLabel(() => ({}));
    for (const n of nodes) {
      const all = n.lines.concat(n.sub || []);
      let w = Math.max(...all.map((l) => l.length)) * 7.1 + 24, h = all.length * 17 + 16;
      if (n.kind === 'decision') { w = w * 1.45 + 10; h = h * 1.6 + 6; }
      g.setNode(n.id, Object.assign({}, n, {width: w, height: h}));
    }
    edges.forEach((e, i) => {
      const ls = e.lines || [];
      g.setEdge(e.from, e.to, Object.assign({}, e, {
        width: ls.length ? Math.max(...ls.map((l) => l.length)) * 6.6 + 8 : 0,
        height: ls.length ? ls.length * 15 + 4 : 0, labelpos: 'c'}), 'e' + i);
    });
    dagre.layout(g);
    const W = Math.ceil(g.graph().width), H = Math.ceil(g.graph().height);
    let out = '<defs><marker id="a-' + id + '" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="currentColor"/></marker></defs>';
    let labs = '';
    for (const k of g.edges()) {
      const e = g.edge(k);
      const d = e.points.map((p, i) => (i ? 'L' : 'M') + p.x.toFixed(1) + ' ' + p.y.toFixed(1)).join('');
      out += '<g class="e' + (e.new ? ' new' : '') + (e.reserved ? ' reserved' : '') + (e.tool ? ' tool' : '') + '"><path d="' + d + '" marker-end="url(#a-' + id + ')"/></g>';
      if (e.lines && e.lines.length) {
        labs += '<g class="e"><rect class="lab" x="' + (e.x - e.width / 2) + '" y="' + (e.y - e.height / 2) + '" width="' + e.width + '" height="' + e.height + '" rx="3"/>';
        e.lines.forEach((l, j) => { labs += '<text x="' + e.x + '" y="' + (e.y - (e.lines.length - 1) * 7.5 + j * 15 + 4) + '" text-anchor="middle">' + esc(l) + '</text>'; });
        labs += '</g>';
      }
    }
    for (const v of g.nodes()) {
      const n = g.node(v);
      const cls = ['n', n.person ? 'person' : '', n.new ? 'new' : '', n.kind === 'end' ? 'end' : ''].join(' ');
      out += '<g class="' + cls + '">';
      if (n.kind === 'decision') {
        out += '<polygon points="' + [[n.x, n.y - n.height / 2], [n.x + n.width / 2, n.y], [n.x, n.y + n.height / 2], [n.x - n.width / 2, n.y]].map((p) => p.join(',')).join(' ') + '"/>';
      } else {
        out += '<rect x="' + (n.x - n.width / 2) + '" y="' + (n.y - n.height / 2) + '" width="' + n.width + '" height="' + n.height + '" rx="' + (n.kind === 'end' ? Math.min(n.height / 2, 18) : 8) + '"/>';
      }
      const all = n.lines.map((l) => [l, '']).concat((n.sub || []).map((l) => [l, 'sub']));
      all.forEach(([l, c], j) => { out += '<text x="' + n.x + '" y="' + (n.y - (all.length - 1) * 8.5 + j * 17 + 4.5) + '" text-anchor="middle"' + (c ? ' class="' + c + '"' : '') + '>' + esc(l) + '</text>'; });
      out += '</g>';
    }
    const svg = document.getElementById(id);
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('width', W);
    svg.setAttribute('height', H);
    svg.innerHTML = out + labs;
  }

  // A procedure of the definition, drawn as it is listed.
  const proc = (name, n = 24) => {
    const p = F.procedures[name];
    return [
      p.nodes.map((x) => ({id: x.id, lines: wrap(x.label, x.kind === 'decision' ? 16 : n), kind: x.kind, new: x.new, person: x.person})),
      p.edges.map(([a, b, l]) => ({from: a, to: b, lines: l ? [l] : []}))];
  };

  // 1. The life of a card.
  const parkable = new Set(F.marks.parked.on);
  const life = [{id: 'new', lines: ['New work'], kind: 'end'}].concat(F.states.map((s) => ({
    id: s.id, lines: [s.label], sub: (s.note ? [s.note] : []).concat(parkable.has(s.id) ? ['a person may park it'] : []),
    person: s.person, new: s.new, kind: s.end ? 'end' : undefined})));
  const lifeEdges = [];
  for (const t of F.transitions) {
    [].concat(t.from).forEach((from, i) => lifeEdges.push({from, to: t.to, new: t.new && !t.by.includes('tool'), reserved: t.reserved,
      tool: t.by.length === 1 && t.by[0] === 'tool',
      lines: i ? [] : [t.act + ' · ' + by(t.by)].concat(t.guard ? wrap(t.guard, 22) : [])}));
  }
  draw('f-life', life, lifeEdges, 'TB');

  // 2. Putting work in.
  draw('f-put', ...proc('put', 26), 'TB');

  // 3. Pulling work out. The states a worker pulls from come from the transitions.
  const R = F.pull.review, Wk = F.pull.work;
  const orderLines = (q) => q.tiers.map((t, i) => (i ? 'Then ' : 'First ') + t.label).flatMap((l) => wrap(l, 30)).concat(['Inside a tier, the highest score:'])
    .concat(wrap(formula(q), 30)).concat(['Ties: ' + F.order.ties]);
  const pullable = [...new Set(F.transitions.filter((t) => t.act === 'pull').map((t) => t.from))];
  const label = (id) => F.states.find((s) => s.id === id).label.toLowerCase();
  const pn = [
    {id: 'p0', lines: ['pull'], kind: 'end'},
    {id: 'role', lines: ['Role?'], kind: 'decision'},
    {id: 'rv', lines: wrap('Takes ' + R.takes, 24), person: true},
    {id: 'ro', lines: F.order[R.order].keys.map((k, i) => (i ? 'Then ' : 'First ') + k.label).flatMap((l) => wrap(l, 30)).concat(wrap('Ties: ' + F.order[R.order].ties, 30)), person: true},
    {id: 'rg', lines: ['The card to review'], kind: 'end'},
    {id: 'skip', lines: wrap('Next card; none left: nothing, and why', 22)}];
  const pe = [{from: 'p0', to: 'role'}, {from: 'role', to: 'rv', lines: ['review · person']}, {from: 'rv', to: 'ro'}, {from: 'ro', to: 'rg'}];
  const filters = [{id: 'state', label: 'in ' + pullable.map(label).join(', ') + '?'}].concat(Wk.filters.map((f) => ({id: f.id, label: f.label + '?'})));
  let prev = 'role';
  filters.forEach((f, i) => {
    pn.push({id: f.id, lines: wrap(f.label, 16), kind: 'decision'});
    pe.push({from: prev, to: f.id, lines: i ? ['yes'] : ['work · ' + by(Wk.by)]});
    pe.push({from: f.id, to: 'skip', lines: ['no']});
    prev = f.id;
  });
  pn.push({id: 'wo', lines: orderLines(F.order[Wk.order])},
    {id: 'wc', lines: wrap('Claim: ' + Wk.claim, 24)}, {id: 'wg', lines: wrap('Gives ' + Wk.gives, 24), kind: 'end'});
  pe.push({from: prev, to: 'wo', lines: ['yes']}, {from: 'wo', to: 'wc'}, {from: 'wc', to: 'wg'});
  draw('f-pull', pn, pe, 'TB');

  // 4 and 5. The dispatcher and the runner workflow.
  draw('f-loop', ...proc('dispatcher', 26), 'TB');
  draw('f-runner', ...proc('runner', 24), 'TB');

  // 6. Where Git comes in.
  const gn = [{id: 'repo', lines: ['The project repository'], sub: ['made once, at setup']},
    {id: 'dz', lines: ['Design'], sub: ['no branch: the issue body holds it']}];
  const ge = [{from: 'repo', to: 'dz', lines: ['issues']}];
  let last = 'dz';
  F.transitions.filter((t) => t.git).forEach((t, i) => {
    const a = 'g' + i, b = 'h' + i;
    gn.push({id: a, lines: [t.act + ' · ' + by(t.by)], sub: [t.from + ' → ' + t.to], person: t.reserved});
    gn.push({id: b, lines: t.git.split('; ').flatMap((x) => wrap(x, 30))});
    ge.push({from: last, to: a, reserved: t.reserved}, {from: a, to: b, lines: ['git']});
    last = a;
  });
  draw('f-git', gn, ge, 'TB');

  // 4. The pick algorithm, live on the sample cards.
  const WQ = F.order.work, weights = {};
  document.getElementById('w-work').innerHTML = WQ.terms.map((t) =>
    '<label><input type="number" min="0" max="50" step="1" inputmode="numeric" value="' + t.weight + '" data-term="' + t.id + '" aria-label="Weight of ' + esc(t.id) + '"><span><code>' + esc(t.id) + '</code>: ' + esc(t.label) + '</span></label>').join('') +
    '<p class="note">Divided by <code>' + esc(WQ.size.id) + '</code>: ' + esc(WQ.size.label) + '.</p>';
  document.getElementById('f-review').textContent = F.order.review.keys.map((k) => k.label).join('; then ') + '; then ' + F.order.review.ties;
  const rank = () => {
    const tierCmp = (a, b) => { for (const t of WQ.tiers) { const d = (b[t.id] || 0) - (a[t.id] || 0); if (d) return t.best === 'high' ? d : -d; } return 0; };
    const ms = ['current', 'next', 'later'];
    const rows = F.order.sample.map((c) => ({c, s: score(WQ, c, weights)})).sort((a, b) => tierCmp(a.c, b.c) || b.s - a.s);
    document.querySelector('#t-sample tbody').innerHTML = rows.map((r, i) =>
      '<tr' + (i ? '' : ' class="top"') + '><td>' + (i + 1) + '</td><td>' + esc(r.c.card) + '</td><td>' + (r.c.urgent ? 'urgent' : ms[r.c.milestone]) + '</td><td>' + r.c.size + '</td><td>' + r.s.toFixed(1) + '</td></tr>').join('');
  };
  document.getElementById('w-work').addEventListener('input', (e) => {
    const v = Number(e.target.value);
    if (e.target.dataset.term && Number.isFinite(v)) { weights[e.target.dataset.term] = Math.max(0, v); rank(); }
  });
  rank();

  // 8 and 9. The tables.
  const fmt = (v) => Array.isArray(v) ? v.join(', ') : String(v);
  document.querySelector('#t-settings tbody').innerHTML = F.settings.map((s) =>
    '<tr><td><code>' + esc(s.id) + '</code>' + (s.new ? ' <span class="note">new</span>' : '') + '</td><td>' + esc(fmt(s.value)) + '</td><td>' + esc(s.does) + '</td></tr>').join('');
  document.querySelector('#t-cmds tbody').innerHTML = F.commands.map((c) =>
    '<tr><td><code>node flow.html ' + esc(c.cmd) + '</code></td><td>' + esc(c.who) + '</td><td>' + esc(c.says) + '</td></tr>').join('');

  const src = JSON.stringify(F, null, 2);
  document.getElementById('src').textContent = src;
  document.getElementById('copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(src); document.getElementById('copied').textContent = 'Copied.'; }
    catch (e) { document.getElementById('copied').textContent = 'Copy is blocked here: select the text below.'; }
  });
}

const isDocs = () => /^#docs\b/.test(location.hash);

// Shows the docs view in place of the queues.
async function showDocs() {
  document.title = 'se-flow: the flow';
  for (const x of document.body.children) if (x.tagName !== 'SCRIPT') x.hidden = true;
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  const root = document.createElement('div');
  root.id = 'docs';
  root.innerHTML = MARKUP;
  document.body.append(root);
  root.querySelector('#docs-back').addEventListener('click', (e) => { e.preventDefault(); location.hash = ''; });
  await loadDagre();
  drawAll();
  document.body.dataset.docs = window.dagre ? 'drawn' : 'no-dagre';
}

module.exports = { showDocs, isDocs };
