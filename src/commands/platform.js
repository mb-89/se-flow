// `platform` (SPEC R7.f): looks at each assumption about Claude Code, the Claude API and GitHub (src/node/platform.js),
// in a few seconds, with no session and no model call. It ends with an error when one is broken; --strict also when a
// probe could not run, for a job that must not stay green by accident.
const args = require('../node/cli-args.js');
const platform = require('../node/platform.js');

module.exports = {
  name: 'platform',
  async run(argv) {
    const o = args.parse(argv, ['only', 'dir', 'strict', 'json'], ['strict', 'json']);
    const rows = await platform.run({ only: String(o.only || '').split(',').filter(Boolean), dir: o.dir });
    const code = platform.codeOf(rows, !!o.strict);
    const count = Object.fromEntries(platform.STATES.map((s) => [s, rows.filter((r) => r.state === s).length]));
    if (o.json) {
      console.log(JSON.stringify({ holds: count.holds, broken: count.broken, notProbed: count['not probed'], rows }, null, 2));
      return code;
    }
    for (const s of platform.STATES) {
      const mine = rows.filter((r) => r.state === s);
      if (!mine.length) continue;
      console.log(`${s} (${mine.length}):`);
      for (const r of mine) {
        console.log(`  ${r.id.padEnd(28)} ${r.says}\n    ${r.why}`);
        if (r.remedy) console.log(`    remedy: ${r.remedy}\n    leans on it: ${r.leans.join(', ')}${r.source ? `\n    page: ${r.source}` : ''}`);
        if (r.byHand) console.log(`    by hand: ${r.byHand}`);
      }
    }
    return code;
  },
};
