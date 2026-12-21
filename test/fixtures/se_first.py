# SE runner's first card on a fixture of se-flow: runs SE's tools/card_runner.py `pick` (box api, then cloud)
# on the recorded answers, without the network and without its writer check. Reads only.
# Run: python3 test/fixtures/se_first.py <SE checkout>/tools <fixture.json>
import gzip, json, re, sys
sys.path.insert(0, sys.argv[1])
import card_runner as r
fx = json.load((gzip.open if sys.argv[2].endswith(".gz") else open)(sys.argv[2], "rt"))
resp = fx["responses"]
def api(method, path, body=None):
    key = f"{method} {path}"
    if key in resp: return resp[key]
    m = re.fullmatch(r"repos/[^/]+/[^/]+/issues/(\d+)/comments\?per_page=100&page=(\d+)", path)
    if m: return resp.get(f"GET repos/{fx['repo']}/issues/{m.group(1)}/comments?per_page=100&page={m.group(2)}", [])
    m = re.fullmatch(r"repos/[^/]+/[^/]+/issues\?state=open&labels=se:package&per_page=100&page=(\d+)", path)
    if m: return resp.get(f"GET repos/{fx['repo']}/issues?state=open&labels=se%3Apackage&per_page=100&page={m.group(1)}", [])
    raise SystemExit("no answer: " + key)
r.failing_cards = lambda issues: set()
cards = r.Cards(api, fx["repo"])
issues = cards.open_packages()
notes = []
for box in ("api", "cloud"):
    try:
        p = r.pick(cards, issues, None, notes.append, box)
        print(box, p.issue["number"], p.kind.name, "rework" if p.rework else "")
    except r.NoRun as e:
        print(box, "none", e)
print("\n".join(notes))
print("order api:", [(k.name, i["number"]) for k, i in r.candidates(issues, "api", failing=set())])
