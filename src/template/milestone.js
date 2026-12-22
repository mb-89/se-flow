// The milestone template (SPEC R2.c): a card with no content of its own. It is met when every card it depends on is
// met. An iteration is one milestone. `new milestone <file>` makes it and links each card it names as its blocker.
'use strict';

module.exports = {
  name: 'milestone',
  version: 1,
  says: 'A milestone: no content of its own; met when every card it depends on is met.',
  met: [],
  needs: [],
  metadata: [
    { key: 'blocked_by', label: 'Depends on', required: false },
    { key: 'template_version', label: 'Template version', required: false },
  ],
  chapters: [],
  other: [],
  blessed: { input: [], output: [] },
};
