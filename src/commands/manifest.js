// `manifest`: the file's manifest (card B1), the same as the block in the page.
const manifest = require('../manifest.js');
const { name, version } = require('../version.js');

module.exports = {
  name: 'manifest',
  run() {
    console.log(JSON.stringify(manifest.make(version, name), null, 2));
    return 0;
  },
};
