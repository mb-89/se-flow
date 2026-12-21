// `template <kind>`: the template to fill, before any writing (SPEC R2.a). --json gives the template as data;
// --worker gives the worker's text.
const template = require('../template/index.js');

module.exports = {
  name: 'template',
  run(args) {
    const a = require('../node/act.js').parse(args, { json: true, worker: true });
    if (a.worker) {
      console.log(require('../template/worker.js'));
      return 0;
    }
    const kind = a._[0];
    if (!kind) throw new Error(`no kind given; expected one of ${template.kinds().join(', ')}; remedy: node flow.html template <kind>`);
    const t = template.get(kind);
    console.log(a.json ? JSON.stringify(t, null, 2) : template.skeleton(kind));
    return 0;
  },
};
