// A folder with a `curl` for the PATH of a test, so that none pulls the tool from the network. GIVES says what it does: the file that the address
// gives; `dies`, after half of it; `silent`, a fault with no word; or nothing: no such host. $HOME/asked has a line for each call.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { tmp } = require('./tmp.js');

module.exports = () => {
  const bin = tmp();
  fs.writeFileSync(path.join(bin, 'curl'), '#!/bin/sh\n[ "$GIVES" = dies ] && { while [ $# -gt 0 ]; do [ "$1" = -o ] && echo half > "$2"; shift; done; kill -9 $$; }\n[ "$GIVES" = silent ] && exit 28\necho "$*" >> "$HOME/asked"\n[ -n "$GIVES" ] || { echo "curl: (6) Could not resolve host" >&2; exit 6; }\nwhile [ $# -gt 0 ]; do [ "$1" = -o ] && cp "$GIVES" "$2"; shift; done\nexit 0\n', { mode: 0o755 });
  return bin;
};
