// The page (SPEC R5.d). For now a placeholder; the cockpit moves in here (card A1).
const { version } = require('../version.js');

function boot() {
  const main = document.querySelector('main');
  if (main) main.textContent = `se-flow ${version}: the page comes with the cockpit.`;
}

module.exports = { boot };
