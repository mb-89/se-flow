// The act Send back of the page: what it is, once. The fields are those of act-bless.js.
'use strict';
const { LABEL, PARKED } = require('./labels.js');

module.exports = {
  id: 'send-back', entry: 'send-back', name: 'Send back', own: 'Change', key: 'ArrowLeft', record: true,
  said: { 'send-back': 'Sent back' },
  shows: () => true,
  plan: (e, wait) => ({ act: 'send back', opts: { text: e.text, lines: e.lines, notes: e.notes, built: e.built }, ov: { remove: [wait, PARKED], add: [LABEL['sent-back']] } }),
};
