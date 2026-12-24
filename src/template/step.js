// The template of a step (SPEC R2.e): one step of the project's process. It has one chapter, the result, and no design phase. A text
// without the result is a step to do, and its section Work says what to write (src/steps.js). The columns, the words of an answer and the
// rules of an open point are the work item's.
'use strict';
const { heads, met, needs, partly, why_not } = require('./work-item.js');

module.exports = {
  name: 'step',
  version: 1,
  says: 'A step of the process: with its result on the branch work/<id>, or without the chapter Result as a step to do. The person blesses the result once, and the tool merges it.',
  heads, met, needs, partly, why_not,
  metadata: [
    { key: 'step', label: 'Step', says: 'the name of the step in the process, such as gate-5', required: true },
    { key: 'with_person', label: 'With the person', says: 'true: it is done in a session with the person', required: false },
    { key: 'after', label: 'After the steps', says: 'the `step:` of each step that must be done before, like ["5.0"]', required: false },
    { key: 'bless', label: 'Bless', says: 'no: it decides nothing, and goes in when its checks are green', required: false },
    { key: 'serves', label: 'Serves', required: false },
    { key: 'blocked_by', label: 'Blocked by', required: false },
    { key: 'refs', label: 'References', required: false },
    { key: 'estimate_min', label: 'Estimate (minutes)', says: 'the minutes the person needs to read it', required: true },
    { key: 'template_version', label: 'Template version', required: false },
  ],
  chapters: [
    {
      name: 'Result',
      writer: 'worker',
      review: 'implementation',
      due: ['wait-output', 'done'],
      shape: 'checklist',
      questions: [
        { id: 'S1', question: 'What is the result?', evidence: 'what the person blesses, in their words, and the files where it stands' },
        { id: 'S2', question: 'Does the step pass its checks?', evidence: 'the command that ended the step, and its output; for the gate at the end of a chapter, what its reviewer found and where the report stands' },
      ],
      points: [
        { name: 'Choices', prefix: 'CH', shape: 'choices' },
        { name: 'Deviations', prefix: 'DV', shape: 'deviations' },
        { name: 'Open points', prefix: 'OP', shape: 'open points' },
      ],
    },
  ],
  other: ['Versions', 'Work'],
  blessed: { input: [], output: ['Result'] },
};
