// The entry of flow.html: node runs the commands, a browser runs the page. Both use the same modules.
const inNode = typeof window === 'undefined' && typeof process !== 'undefined' && !!(process.versions && process.versions.node);
if (inNode) {
  require('./cli.js').main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
} else {
  require('./page/boot.js').boot();
}
