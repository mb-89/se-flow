// The acts Park and Unpark of the page (CP1.3): one label, so phone and desktop agree, and no record: the agents see no change. The
// fields are those of act-bless.js.
'use strict';
const { PARKED } = require('./labels.js');

const PARK = { id: 'park', entry: 'later', name: 'Park', record: false, said: {}, shows: ({ parked }) => !parked,
  plan: () => ({ act: 'park', opts: {}, ov: { remove: [], add: [PARKED] } }) };
const UNPARK = { id: 'unpark', entry: 'unpark', name: 'Unpark', record: false, said: {}, shows: ({ parked }) => !!parked,
  plan: () => ({ act: 'park', opts: { off: true }, ov: { remove: [PARKED], add: [] } }) };

module.exports = { PARK, UNPARK };
