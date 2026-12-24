// `template <kind>`: the template to fill, before any writing (SPEC R2.a). --json gives the template as data;
// `template worker` (or --worker) gives the worker's text.
const template = require('../template/index.js');
const project = require('../node/project.js');
const { withBase } = require('../roles.js');

module.exports = {
  name: 'template',
  tool: {
    text: true,
    input: { kind: { type: 'string', enum: [...template.kinds(), 'worker'], description: 'The kind of card, or worker for the text of how a worker works its card.', sample: '<kind>' } },
    needs: ['kind'],
    args: (i) => [i.kind],
  },
  run(args) {
    const a = require('../node/act.js').parse(args, { json: true, worker: true });
    if (a.worker || a._[0] === 'worker') {
      const { values } = project.effective(a.dir);
      const text = withBase(require('../template/worker.js'), values);
      console.log(values.connection === 'none' ? require('../node/local/words.js').said(text) : text);
      return 0;
    }
    const kind = a._[0];
    if (!kind) throw new Error(`no kind given; expected one of ${template.kinds().join(', ')}, worker; remedy: node flow.html template <kind>`);
    const t = template.get(kind);
    console.log(a.json ? JSON.stringify(t, null, 2) : template.skeleton(kind));
    return 0;
  },
};
