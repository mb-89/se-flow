// The token for GitHub (node only), in one place: GH_TOKEN, else GITHUB_TOKEN, else what `gh auth token` says. A program
// start takes long on some machines, so a process asks gh once, also the MCP server and the round. It asks again when gh's
// sign-in has changed: gh writes its file hosts.yml with each sign-in, sign-out and change of the account.
//   inEnv(env)    the token of the environment, or ''
//   tokenOf(env)  the token, or null; need(env): the token, or a refusal
//   signIn(env)   which sign-in of gh counts now: a text that changes with it, or null where gh has none. It starts no program
//   signOf(token) a short sign of a token, which does not lead back to it
'use strict';
const child = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const inEnv = (env = process.env) => env.GH_TOKEN || env.GITHUB_TOKEN || '';

function signIn(env = process.env) {
  try {
    const dir = env.GH_CONFIG_DIR || (env.XDG_CONFIG_HOME && path.join(env.XDG_CONFIG_HOME, 'gh'))
      || (process.platform === 'win32' && env.AppData && path.join(env.AppData, 'GitHub CLI')) || path.join(os.homedir(), '.config', 'gh');
    const file = path.join(dir, 'hosts.yml');
    const { mtimeMs, size } = fs.statSync(file);
    return [file, mtimeMs, size, env.GH_HOST || ''].join(' ');
  } catch (e) {
    return null;
  }
}

let asked = null;
function tokenOf(env = process.env) {
  // A project with no connection asks for none, and starts no gh.
  const { here, needs } = require('./local/here.js');
  if (here(undefined, process.env)) throw needs('this');
  if (inEnv(env)) return inEnv(env);
  // Read before gh answers: a sign-in that changes in between counts as a change.
  const from = signIn(env);
  if (asked && asked.from === from) return asked.token;
  asked = null;
  try {
    const token = child.execFileSync('gh', ['auth', 'token'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (token) asked = { from, token };
    return token || null;
  } catch (e) {
    return null;
  }
}

function need(env) {
  const token = tokenOf(env);
  if (!token) throw new Error('no GitHub token: GH_TOKEN and GITHUB_TOKEN are empty and `gh auth token` gave none; expected one of them; remedy: export GH_TOKEN=<a token that reads the repository>, or sign in with gh auth login');
  return token;
}

const signOf = (token) => crypto.createHash('sha256').update(`se-flow ${token}`).digest('hex').slice(0, 16);

module.exports = { inEnv, signIn, tokenOf, need, signOf };
