// `flow`: the flow definition, as JSON.
module.exports = {
  name: 'flow',
  run() {
    console.log(JSON.stringify(require('../definition.js'), null, 2));
    return 0;
  },
};
