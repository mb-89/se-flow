// `manifest`: the file's manifest (card B1), the same as the block in the page.
const manifest = require('../manifest.js');

module.exports = {
  name: 'manifest',
  run() {
    const { name, version, build } = require('../version.js');
    console.log(JSON.stringify(manifest.make(version, name, build), null, 2));
    return 0;
  },
};
