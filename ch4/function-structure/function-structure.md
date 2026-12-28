# Function structure

PROVISIONAL: an agent wrote this on 28 December 2026. The person has not read it.

## Functions

The whole tool takes issues, the work of agents and the words of the person. It gives work to agents, a list to the person, and releases to the receivers.

| Function | In | Out | Requirements |
|---|---|---|---|
| Gather pieces | commits (artifact) | pieces with sentence and decisions (artifact) | F1, F2, F4, F5, F6, F27, F28, F39 |
| Order the list | pieces, what was opened, what waits (artifacts) | the ordered list (artifact) | F3, F25, F26, F40, F49, F50 |
| Show a piece | one piece, the words on it (artifacts) | a page to read (artifact) | F10, F29, F30 |
| Take a word | words of the person (signal) | a kept word, with the piece and the writer (artifact) | F7, F8, F32, F41 |
| Give work | kept words, issues, steps of SE, settings (artifacts) | one task for an agent (artifact) | F9, F11, F15, F22, F23, F31 |
| Take in work | a change with its text (artifact) | a piece on the shared branch, or a refusal (artifact or signal) | F16, F19, F20, F44, F45, F46 |
| Read for gaps | a change and its text (artifacts) | missing decisions, or "goes back" (artifact) | F18, F36, F37, F38, F47 |
| Hold at the door | a piece or a release that goes to the outside world (artifact) | a held thing, with what the person must know (artifact) | F13, F17, F35 |
| Take a yes | an act of the person (signal) | a yes with the exact thing it is for, and how it was given (artifact) | F34 |
| Put a release together | pieces, what was opened, what goes out (artifacts) | the list of a release (artifact) | F12, F14, F33, F42, F43 |
| Begin and probe | an empty project, the platforms (artifacts) | settings, and a report of what is there (artifacts) | F21, F22, F24, F48 |

## Stores

| Store | What is kept | Who reads it |
|---|---|---|
| History | commits, with the text of each piece | Gather pieces, Read for gaps, Put a release together |
| Issues | the work, the words, the answers | Show a piece, Give work |
| Opened | which pieces the person opened | Order the list, Put a release together |
| Yeses | each yes, what it is for, and how it was given | Put a release together, Gather pieces |
| Settings | how the project works | Give work, Take in work, Hold at the door |

## Clusters

- The list: gather, order, show. They share the pieces.
- Words and work: take a word, give work. They share the kept words.
- Hand-in: take in work, read for gaps. They share the change.
- The door: hold, take a yes, put a release together. They share the yes and the list of the release.
- Begin and probe stands alone. The parts that are there stay (R7.f and R9.d of `SPEC.md`): a fixed block.

## Gaps for chapter 3

- No requirement says that a yes is for one exact state of a release. Without it a yes to one list could let another one out. It comes as F51 with the next change
  of chapter 3: "When what a yes is for has changed since, the system shall take the yes for nothing."
- No requirement says what the page shows of how a yes was given. The record of "Take a yes" needs it.
