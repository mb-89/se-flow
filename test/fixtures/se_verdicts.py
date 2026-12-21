# For every open card of a fixture: SE runner's verdict (box api), with the first rule that keeps it back, as
# tools/card_runner.py `kind_of`, `candidates` and `pick` apply them, its writer check included (node check.cjs).
# Run: python3 test/fixtures/se_verdicts.py <SE checkout>/tools <fixture.json[.gz]> <verdicts.json>
import gzip, json, re, sys
sys.path.insert(0, sys.argv[1])
import card_runner as r
fx = json.load((gzip.open if sys.argv[2].endswith(".gz") else open)(sys.argv[2], "rt"))
resp = fx["responses"]
issues = [i for k, v in resp.items() if "labels=se%3Apackage" in k for i in v]
def comments(n):
    return resp.get(f"GET repos/{fx['repo']}/issues/{n}/comments?per_page=100&page=1", [])
failing = r.failing_cards(issues)
out = {}
for i in issues:
    n, labels = i["number"], r.labels_of(i)
    why = None
    if r.PARKED in labels: why = "parked"
    elif r.RUNNER in labels: why = "claimed"
    elif not r.trusted(i): why = "untrusted"
    elif (i.get("issue_dependencies_summary") or {}).get("blocked_by"): why = "open blocker"
    kind = r.kind_of(i)
    if not why and not kind: why = "state " + ",".join(r.states_of(i))
    if not why and n in failing: why = "writer check"
    if not why and (r.with_person(i)): why = "with-person"
    if not why and kind.name == "build" and r.touches_workflows(i): why = "workflow file"
    if not why and kind.name == "design" and not r.in_template(i): why = "not in template (waits for sweep)"
    if not why:
        cs = comments(n)
        k2, rework = r.rework_of(kind, cs)
        times = r.sent_backs(cs, "output" if k2.name == "build" else "input") if rework else 0
        if r.stopped(cs): why = "a run stopped on it"
        elif times >= r.SENT_BACK_LIMIT: why = "sent back twice"
        elif k2.name == "build" and not rework and not r.blessed_as_it_stands(i, r.answer_of(cs)): why = "bless does not fit"
        else: kind = k2
    out[n] = {"take": why is None, "why": why, "kind": kind.name if kind else None}
json.dump(out, open(sys.argv[3], "w"))
print(sum(v["take"] for v in out.values()), "takeable;", {w: sum(1 for v in out.values() if v["why"] == w) for w in set(v["why"] for v in out.values())})
