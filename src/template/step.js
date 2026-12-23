// The template of a step (SPEC R2.e): one step of the project's process, with its result, for one yes of the person. It has one
// chapter and no design phase: the work is on the branch before the issue is there. The columns, the words of an answer and the
// rules of an open point are the work item's.
'use strict';
const { heads, met, needs, partly, why_not } = require('./work-item.js');

module.exports = {
  name: 'step',
  version: 1,
  says: 'A step of the process with its result, on the branch work/<id>: the person blesses it once, and the tool merges it.',
  heads, met, needs, partly, why_not,
  metadata: [
    { key: 'step', label: 'Step', says: 'the name of the step in the process, such as gate-5', required: true },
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
      due: ['backlog', 'ready', 'build', 'wait-output', 'sent-back', 'done'],
      shape: 'checklist',
      questions: [
        { id: 'S1', question: 'What is the result?', evidence: 'what the person blesses, in their words, and the files where it stands' },
        { id: 'S2', question: 'Does the step pass its checks?', evidence: 'the command that ended the step, and its output' },
      ],
      points: [
        { name: 'Choices', prefix: 'CH', shape: 'choices' },
        { name: 'Deviations', prefix: 'DV', shape: 'deviations' },
        { name: 'Open points', prefix: 'OP', shape: 'open points' },
      ],
    },
  ],
  other: ['Versions'],
  blessed: { input: [], output: ['Result'] },
};
