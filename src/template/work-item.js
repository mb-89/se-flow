// The work item template (SPEC R2.a, R4.a): one issue body with four chapters of rows. The checks of
// src/template/checks.js read it; `template work-item` prints it; `new` and `push` check against it.
// Ported from SE's se/process/templates/work-item/work-item.cue (version 2). se-flow has no CUE: this is the data.
// The states in `due` are state ids of flow.json. A body with no state counts as `backlog`.
//
// Shape: { name, version, heads: { <shape>: [columns] }, met, needs, partly, trivial, why_not,
//   records, metadata: [{ key, label, says?, required }], chapters: [{ name, writer, review, due: [state ids], shape, generated?: [{ name, head }],
//   questions: [{ id, question, evidence, kinds?, fact?, flag? }], points?: [{ name, prefix, shape, setting? }] }], other: [section names], blessed: { input: [..], output: [..] } }
'use strict';

const ALL = ['backlog', 'ready', 'design', 'wait-input', 'input-blessed', 'build', 'wait-output', 'sent-back', 'done'];
const DESIGNED = ['wait-input', 'input-blessed', 'build', 'wait-output', 'done'];
const BUILT = ['wait-output', 'done'];

module.exports = {
  name: 'work-item',
  version: 2,
  says: 'A work package: the planner writes the Overview; the worker writes the Design, then the Implementation and the Field report.',
  // The columns of each table, by its shape.
  heads: {
    checklist: ['ID', 'Question', 'Met', '!', 'Evidence'],
    'field report': ['ID', 'Question', '!', 'Answer'],
    choices: ['ID', 'Choice', 'Instead of', 'Why'],
    deviations: ['ID', 'Deviation', 'Why'],
    records: ['ID', 'Record', 'Kept or replaced', 'Why'],
    'open points': ['ID', 'Point', 'Problem', 'Needs', 'Why not you', 'Proposal', 'Disposition'],
  },
  met: ['yes', 'partly', 'no', 'n/a'],
  // What a design does with a decision record of the project (records.js).
  records: ['kept', 'replaced'],
  needs: ['decision', 'mechanism', 'access', 'design'],
  partly: ['Met:', 'Missing:'],
  // Starts the last sentence of a row whose check is not green and cannot be made green now: the reason, for the person.
  in_way: 'In the way:',
  // How the Implementation of a hand-in that changes nothing names the commit of the base that has its work.
  in_base: 'In the base already:',
  // Starts a choice that closes a gap of the blessed design: the person reads it above the others.
  gap: 'Chosen by me:',
  trivial: 'nothing is left open, no new interface or contract, no spike; changed texts, new files and new dependencies the design names are trivial',
  // What "Why not you" names per need, and one cell filled as the worker writes it: what the need asks comes first,
  // the reason may follow. worker.js and the checks read both from here.
  why_not: {
    decision: { says: 'the options the person chooses from, as `<a> or <b>`; the Proposal is the one you would take, and says what follows from yes and from no', example: '`auto` or an explicit opt-in: which the person wants is a product choice' },
    mechanism: { says: 'the path outside `where` that must change, in backticks', example: '`src/commands/index.js` must list the new command: it is outside `where`' },
    access: { says: 'what the run was refused, quoted; a tool you can install, you install', example: '"403 Resource not accessible by integration" on the release upload: the run token cannot write releases' },
    design: { says: 'the row of this issue that is wrong, such as `D3`, or the other issue', example: 'D3 names the old label `wait`; the flow calls it `wait-input`' },
  },
  metadata: [
    { key: 'kind', label: 'Kind', required: true },
    { key: 'element', label: 'Element', required: true },
    { key: 'serves', label: 'Serves', says: 'the requirements, first the requirement this issue is for', required: true },
    { key: 'blocked_by', label: 'Blocked by', required: false },
    { key: 'where', label: 'Where', required: true },
    { key: 'refs', label: 'References', required: false },
    { key: 'corrects', label: 'Corrects the issue (#n)', required: false },
    { key: 'inherited', label: 'Inherited open points', required: false },
    { key: 'guidance', label: 'Guidance', required: true },
    { key: 'design_api', label: 'Design: can it run in an API session?', required: true },
    { key: 'design_trivial', label: 'Design: is it trivial?', required: true },
    { key: 'implementation_api', label: 'Implementation: can it run in an API session?', required: true },
    { key: 'implementation_trivial', label: 'Implementation: is it trivial?', required: true },
    { key: 'noticed', label: 'What a person would notice of it: nothing, or what', required: false },
    { key: 'design_model', label: 'Design: model tier', required: false },
    { key: 'implementation_model', label: 'Implementation: model tier', required: false },
    { key: 'estimate_min', label: 'Estimate (minutes)', required: true },
    { key: 'template_version', label: 'Template version', required: false },
  ],
  chapters: [
    {
      name: 'Overview',
      writer: 'planner',
      review: 'design',
      due: ALL,
      shape: 'checklist',
      questions: [
        { id: 'O1', question: 'Is it one thing?', evidence: 'one sentence of about 10 words, with no "and"' },
        { id: 'O2', question: 'Which checks show it is done?', evidence: 'test phrases, each tied to a requirement in `serves` (such as R4.a)' },
        { id: 'O3', question: 'Do the run flags follow the criteria?', evidence: 'the criterion behind each flag' },
      ],
    },
    {
      name: 'Design',
      writer: 'worker',
      review: 'design',
      due: DESIGNED,
      shape: 'checklist',
      questions: [
        { id: 'D1', question: 'Are all interfaces named?', evidence: 'links to the elements, contracts and message types' },
        { id: 'D2', question: 'Does it change a contract?', evidence: 'no, or the contract', fact: true },
        { id: 'D3', question: 'Which traps could sink the implementation?', evidence: 'each trap and how the design avoids it' },
        { id: 'D4', question: 'Will the implementation be trivial?', evidence: 'what is open, new or a spike; or nothing', fact: true, flag: 'implementation_trivial' },
        { id: 'D5', question: 'Can the implementation run in an API session?', evidence: 'what it needs from the person, or nothing', fact: true, flag: 'implementation_api' },
        { id: 'D6', question: 'Is there a mockup?', evidence: 'the link to the mockup', kinds: ['page'] },
        { id: 'D7', question: 'Does the module state only things about itself?', evidence: 'each statement and what collects it, or the open point for a missing collector' },
      ],
      points: [
        { name: 'Choices', prefix: 'CH', shape: 'choices' },
        // Only where the project names its records: the setting of this name.
        { name: 'Records', prefix: 'RC', shape: 'records', setting: 'records' },
        { name: 'Open points', prefix: 'OP', shape: 'open points' },
      ],
    },
    {
      name: 'Implementation',
      writer: 'worker',
      review: 'implementation',
      due: BUILT,
      shape: 'checklist',
      questions: [
        { id: 'M1', question: 'Does a real session reach the new part, not only a test?', evidence: 'the command and its output' },
      ],
      points: [
        { name: 'Choices', prefix: 'CH', shape: 'choices' },
        { name: 'Deviations', prefix: 'DV', shape: 'deviations' },
        { name: 'Open points', prefix: 'OP', shape: 'open points' },
      ],
    },
    {
      name: 'Field report',
      writer: 'worker',
      review: 'implementation',
      due: BUILT,
      shape: 'field report',
      // What the tool writes at the hand-in (src/template/run-part.js): the check knows the table there and nowhere else, and no worker writes it.
      generated: [{ name: 'Run', head: ['#', 'At', 'Share', 'Step', 'For'] }],
      questions: [
        { id: 'F1', question: 'Where did your time go?', evidence: 'what was lost and why, each loss by its row of ### Run where one shows it; no minutes: the tool writes the shares' },
        { id: 'F2', question: 'What did you decide without a person, and how sure are you?', evidence: 'each row of Choices and Deviations by its ID, with high, medium or low' },
        { id: 'F3', question: 'Was the autonomy right for this package?', evidence: 'yes or no, and why' },
        { id: 'F4', question: 'What went badly, each with its moment in the log?', evidence: 'each problem and its moment' },
        { id: 'F5', question: 'What took the longest, and why?', evidence: 'the step and the cause; no minutes' },
        { id: 'F6', question: 'Which tool did you wish for, and where does it belong?', evidence: 'the tool and its place' },
        { id: 'F7', question: 'Which rule, prompt or tool made a bad output, and what change stops it?', evidence: 'the cause and the change' },
        { id: 'F8', question: 'Start, stop, keep, more, less.', evidence: 'one line each, or none' },
        { id: 'F9', question: 'Anything else?', evidence: 'free text, or none' },
      ],
    },
  ],
  // Sections a body may have besides the chapters: the version list, and the story, which the person reads first (story.js).
  other: ['Versions', 'Story'],
  story: {
    name: 'Story',
    // The longest sentence, in words.
    words: 25,
    lines: [
      { key: 'effect', label: 'Effect', says: 'what it does for the person, as a headline in their words' },
      { key: 'today', label: 'Today', says: 'what is wrong for them now' },
      { key: 'after', label: 'After', says: 'what they get' },
    ],
    // Below it: an item for each remark of their last answer.
    since: 'Since your answer',
    // How the Proposal of a question goes on after the advice.
    yes: 'Yes:',
    no: 'No:',
  },
  // What a bless of each review covers (SE, 21 Dec): input the front matter, Overview and Design; output the
  // Implementation and Field report, with the Story they read. The build writes the Story anew, so the yes to a design does not freeze it.
  // Writing outside that part leaves the bless standing.
  blessed: { input: ['Overview', 'Design'], output: ['Story', 'Implementation', 'Field report'] },
};
