// The contract of se-flow (PLAN.md "Contracts between repositories", point 1): what flow.html guarantees to
// every project that takes it in. A consumer states the part it relies on in its own file (SE:
// contracts/expects/flow.cue, package flow), and se-flow's check unifies the two on every pull request
// (contract/consumers.js). The examples in contract/examples/ are requests with the answers they must get; the check
// runs them against the built file (contract/run.js) and vets each answer against its definition here.
//
// Change rules (PLAN.md "Versions"): a definition that accepts less than before, or a command or an example that goes,
// is a major change; one that accepts more, or a new command or example, is minor; the rest is a patch.
package flow

// ---------- the loader contract: what a loader may rely on before it runs anything ----------

// The manifest: in the page as <script type="application/json" id="flow-manifest">, and the answer of `manifest`.
#Manifest: {
	name:    string
	version: =~"^[0-9]+\\.[0-9]+\\.[0-9]+$"
	// Which build of the version it is: a hash over what the file is made of.
	build?: =~"^[0-9a-f]{10}$"
	// The version of the loader contract.
	loader: 1
	serve: {
		run: ["node", "<file>", "serve"]
		protocol: "json-lines"
		request: {...}
		answer: {...}
	}
	commands: [...#Command]
}

#Command: {
	name:  =~"^[a-z][a-z-]*$"
	usage: string
	who:   string
	says:  string
	// Whether the command answers JSON: with --json, or over serve.
	json: bool
}

// One line on serve's standard input.
#Request: {
	id?: _
	cmd: string
	args?: [...string]
	// The text of the argument "-": standard input is the channel.
	stdin?: string
}

// One line on serve's standard output, in the order of the requests.
#Answer: {
	id:   _
	ok:   bool
	exit: int & >=0
	// The command's --json answer, where the manifest says json.
	answer?: _
	// The command's text answer otherwise.
	text?: string
	if !ok {
		// The refusal: the cause, what was expected, and "remedy: ...".
		error: =~"remedy:|answer says why"
	}
}

// ---------- the answers ----------

// An issue: `owner/name#n` (lower case) or `#n` in a plan of one repository.
#Ref: =~"^([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)?#[0-9]+$"

// An answer that came from the saved copy: how many seconds ago GitHub was asked. Without it the cards are those of now.
#Age: int & >=0

#Marks: {parked: bool, urgent: bool, withPerson: bool, provisional: bool}

#CardBrief: {
	repo:   string | null
	number: int
	ref:    #Ref
	title:  string
	// A state id of flow.json; null for a card with two state labels.
	state: string | null
	labels: [...string]
	marks:     #Marks
	milestone: #Ref | null
	blockedBy: [...#Ref]
	size: int | null
}

#Move: {
	act:    string & !="review"
	from:   string
	to:     string
	guard:  string | null
	git:    string | null
	rework: bool
}

#Entry: {
	card: #CardBrief
	move: #Move | {act: "review", from: string, to: string}
	chapters: [...string] | null
	// A review: what came to the issue since its hand-in, a find or a comment, each by its first line.
	news?: [...string]
	// A review: where the result differs from what the person blessed, the questions to them, then the choices the worker made in place of one.
	deviations?: [...{id: string, deviation: string, why: string}]
	questions?: [...{id: string, question: string, options: string, proposal: string}]
	choices?: [...{id: string, choice: string, instead: string, why: string}]
	// The questions an issue took, and the text outside the table of a point list, one sentence each.
	also?: [...string]
	// The model the card's phase starts on, on every box; null in the review queue.
	model: {tier: "haiku" | "sonnet" | "opus", id: string} | null
	// The work: the card's tiers, its score terms, its size and its score.
	tiers?: {[string]: number}
	terms?: {[string]: number}
	size?:  number
	score?: number
	// The person's queue: the card's value for each key of flow.json's order.review; null where nobody knows it.
	keys?: {[string]: number | string | null}
}

// `pull --as <role> --json`
#Pull: {
	repo:  string
	role:  string
	queue: string
	next:  #Entry | null
	// How many cards are in the queue.
	waiting: int
	// How many cards each filter, guard or state holds back.
	held: {[string]: int}
	// The cards that are left out for a broken form, each with what is wrong.
	broken: [...#Broken]
	review: #Review
	milestones: {current: #Ref | null, next: #Ref | null}
	// Each repository with open cards on the plan, the urgent path included, and how many.
	repos: {[string]: int}
	// For the person's queue: the repositories with work for a round, each with the cards an agent may take now and those a worker
	// holds; where there are none, with the first outputs found whose merge a round starts. So it is 1 or more, and no count of them all.
	work?: {[string]: int}
	// For the person's queue: why `work` is less than the cards that are ready: for each repository looked at, how many of these wait,
	// in words. Only where some do; the broken ones are in `broken`.
	ready?: {[string]: string}
	// For the person's queue: its first three cards, for an answer in words. `says`: what each one does, the first sentence of its Outcome.
	first?: [...{ref: #Ref, title: string, says?: string}]
	// The steps of the process that are ready and done with the person: no agent starts one by itself. Not there where there are none.
	with_you?: [...{ref: #Ref, title: string}]
	// For the person's queue: a line for each workflow that is red on main, with its reason, what only the owner can repair, and the link.
	red?: [...string]
	// For the person's queue: one line that names the blessed outputs that an integrator has yet to test (the setting merge_test).
	tests?: string
	order?: [...#Entry]
	// What the read of the cards cost; `age`: how many seconds ago GitHub was asked.
	read?: {requests: int, notModified: int, age: int, seconds: number}
	unread?: [...#Ref]
	// Why GitHub was not asked: the rest of its hour is the person's.
	spared?: string
	partial?: true
}

// The person's queue: the cards that wait, those a worker has now, how many designs the high mark (review_ceiling) holds
// back, and why; no text where it holds none. `finds`: the ready cards of agents whose design starts once the person asks for it.
#Review: {waiting: int, underWay: int, finds?: [...#Ref], held: int, why: string}

// The file <owner>__<name>.waiting.json, in lower case, beside the saved copy (src/node/cache.js): the cards that wait for the
// person, as `waiting` counts them, at the time `read`. A program that shows their number reads it, and asks nobody.
#Waiting: {
	repo: =~"^[a-z0-9_.-]+/[a-z0-9_.-]+$"
	read: =~"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z$"
	waiting: [...{card: #Ref, state: "wait-input" | "wait-output"}]
}

// `propose --json`: what the integrator starts now (SPEC R6.g).
#Propose: {
	repo: string
	// Whether the Claude API takes work now (src/api.js): from the runner's comments on the cards.
	api: {open: bool, since: string | null, why: string}
	review: #Review
	broken: [...#Broken]
	cards: [...{
		number: int
		ref:    #Ref
		repo:   string | null
		title:  string
		phase:  "design" | "build"
		model: {tier: "haiku" | "sonnet" | "opus", id: string}
		box:  "session" | "api" | "either"
		door: "batch" | "probe" | null
		why:  string
	}]
	start: {
		sessions: [...{card: int, ref: #Ref, model: string, why: string}]
		sweep:    {workflow: string, inputs: {cards: =~"^[0-9]+( [0-9]+)*$", lift?: "true"}} | null
		either: [...#Dispatch]
		probe: #Dispatch | null
	}
	age?: #Age
	unread?: [...#Ref]
	// Why GitHub was not asked: the rest of its hour is the person's.
	spared?: string
	partial?: true
}

#Key: {id: string, label: string, best: "high" | "low"}

#Broken: {card: #Ref, why: string}

#Dispatch: {card: int, ref: #Ref, model: string, workflow: {workflow: string, inputs: {card: =~"^[0-9]+$", lift?: "true"}}}

// `watch --json` and `start <card> --json`: the state of a run of the runner (the start check, SPEC R7.c).
#Watch: {
	ask?: string
	run:  int | null
	url:  string
	state: "queued" | "starting" | "started" | "claim-lost" | "api-closed" | "sign-in-refused" | "budget-out" | "released" | "stopped" | "no-sign-in" | "done"
	card:  int | null
	model: string
	why:   string
	steps: {[string]: string}
	// Whether the job that claims found a Claude sign-in; null where it does not say.
	signedIn: bool | null
}

// `moves <card> --json`
#Moves: {
	number: int
	title:  string
	state:  string | null
	marks:  #Marks
	moves: [...{
		act:  string
		from: string
		to:   string
		by: [...string]
		guard:    string | null
		git:      string | null
		reserved: bool
		mayMake:  bool | null
		holds:    bool
		why:      string | null
	}]
	age?: #Age
	unread?: [...#Ref]
	// Why GitHub was not asked: the rest of its hour is the person's.
	spared?: string
	partial?: true
}

// `help <card> --json`
#Help: {
	number: int
	ref:    #Ref
	pulled: bool
	why:    string
	held?: {by: string, id: string, why: string}
	rank?: int
	of?:   int
	ahead?: [...string]
	key?: string
	age?: #Age
	unread?: [...#Ref]
	// Why GitHub was not asked: the rest of its hour is the person's.
	spared?: string
	partial?: true
}

// `how <role> --json`
#How: {
	role:  string
	means: string
	procedures: [...{name: string, steps: [...string]}]
	queues: [...string]
	moves: [...string]
	marks: [...string]
	named: [...string]
	// The prompts the role gives the sessions it starts (the dispatcher: the integrator's; the integrator: the worker's).
	prompts: [...{title: string, text: string}]
	// What may be refused an agent, and what it does then; the tools its text names, each as the command it is.
	refused: [...string]
	commands: [...string]
}

// `chat-yes <card>... --json`: the question with its number, where nothing is said yet; else what became of each issue.
#ChatYes: {
	question: string
	// What the tool knows its own question by, one for each issue.
	marks: [...string]
	then: string
} | {
	cards: [...{ref: #Ref, to: string | null, already: bool}]
	says: string
	dry:  bool
}

// `settings --json`
#Settings: {
	// Where the project's section is; null for none.
	from: string | null
	settings: [...{id: string, value: _, source: string, does: string}]
}

// `look <card> --json`: what a second agent reads. A design; or, where the setting judgement is on, a finished result, which has `head`, the commit it is.
#LookAsk: {
	number: int
	title:  string
	comments: [...{...}]
	visible: string
	ask:     string
	then:    string
	{reads: string, design: string} | {head: string, base: string, branch: string, result: string}
}
// `look <card> --found ... --json`: the word that was written. `head` for a finished result alone.
#LookSaid: {number: int, found: "nothing" | "seen" | "fix", by: string, dry: bool, head?: string}

// `retro --json`: what went in without the person, and what they changed of it afterwards.
#Retro: {
	repo:      string
	by_rule:   string
	judgement: string
	days:      number
	designs:   int
	builds:    int
	// The results that went in because a second agent read them, and the yeses of the person that stood over a join.
	read:  int
	stood: int
	// What the readers of results found, and three of their `nothing` by chance, in full.
	words: {nothing: int, seen: int, fix: int}
	shown: [...{card: int, by: string, text: string}]
	// How often a second agent sent a design back to a worker.
	fixes: int
	changed: [...{card: int, went: "design" | "build", how: string, kind: string, at: string}]
}

// `check <file|-> --json`: one card, or a list for a list of issues.
#CheckOne: {number: int | null, title: string | null, problems: [...string], warnings?: [...string]}
#Check: #CheckOne | [...#CheckOne]

// `template <kind> --json`: the template as data.
#Template: {
	name:    string
	version: int
	chapters: [...{...}]
	metadata: [...{...}]
	...
}

// `setup --json`: the steps, each with its state and what it says.
#Setup: {
	root:  string
	flow:  string
	repo:  string | null
	write: bool
	steps: [...{id: string, title: string, status: string, says: [...string]}]
}

// The files `setup --write` writes into a project.
setupFiles: [".github/workflows/flow-runner.yml", ".github/workflows/flow-sweep.yml", ".github/workflows/flow-gate.yml", ".github/workflows/flow-merge.yml", ".github/workflows/flow-branches.yml", ".mcp.json", ".claude/settings.json", ".claude/agents/dispatcher.md", ".claude/agents/integrator.md", ".claude/agents/worker.md", ".flow/work-model-draft.md"]

// ---------- flow.json, as `flow` gives it ----------

#Flow: {
	version: int
	roles: {[string]: string}
	states: [...{
		id:    string
		label: string
		labels: [...string]
		note?:   string
		new?:    bool
		person?: bool
		end?:    bool
		closed?: bool
	}]
	marks: {[string]: {by: [...string], label: string, means: string, on?: [...string]}}
	github: {
		note:      string
		card:      string
		milestone: string
		claim:     string
		suspect:   string
		trusted: [...string]
		bots: [...string]
		stopped: [...string]
		api_closed: string
	}
	transitions: [...{
		from: string | [...string]
		to:  string
		act: string
		by: [...string]
		guard?:    string
		git?:      string
		// The setting that opens the act for an agent.
		setting?:  string
		reserved?: bool
		new?:      bool
	}]
	// The commands each of the three agents gets as tools.
	tools: {[string]: [...string]}
	pull: {[string]: {by: [...string], order: string, filters: [...{id: string, label: string, new?: bool}], ...}}
	order: {
		algorithm: string
		// The work: tiers, then the score; its ties, and cards to try it on.
		work: {tiers: [...#Key], terms: [...{id: string, label: string, weight: number}], size: {id: string, label: string}}
		ties: string
		sample: [...{...}]
		// The person's queue: the first key in which two cards differ decides.
		review: {keys: [...#Key], ties: string}
	}
	settings: [...{id: string, value: _, does: string, new?: bool}]
	procedures: {[string]: {
		nodes: [...{id: string, label: string, kind?: "end" | "decision", person?: bool, new?: bool}]
		edges: [...([string, string] | [string, string, string])]
	}}
	// `reserved`: an act of the person, which no agent gets as a tool.
	commands: [...{cmd: string, who: string, says: string, json: bool, setting?: string, reserved?: bool, new?: bool}]
}
