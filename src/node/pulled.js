// Where a session gets the tool from (SPEC R9.e): no project holds it. `.mcp.json` starts the server with START, one line that node runs on every
// system: it pulls se-flow's dev file into a place of this machine, outside every project, and runs it. Where it cannot be pulled, the copy of
// before runs, and the server says how old that is; without a copy it refuses.
//
//   at(env)       where this machine keeps the tool; '' where it has no home folder
//   START         the line; FLOW_OLD tells the tool why it is the copy of before
//   old(env)      that in a sentence, or ''
//   newer(mine)   whether se-flow has a newer tool than the one that runs (SPEC R6.e)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DEV_URL } = require('../parts.js');
const { send } = require('./door.js');

const at = (env = process.env) => { try { return path.join(env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'se-flow', 'flow.html'); } catch (e) { return ''; } };
// What each flow.html holds, and no page of an error does. A file with it that does not start replaces no copy either.
const MARK = 'id="flow-manifest"';
// Claude Code gives a server 30 s to start. It fills in a dollar sign with braces, so the line has none.
const START = "const fs=require('fs'),path=require('path'),os=require('os');"
  + "const at=path.join(process.env.XDG_CACHE_HOME||path.join(os.homedir(),'.cache'),'se-flow','flow.html'),part=at+'.'+process.pid;let why='';"
  + `try{fs.mkdirSync(path.dirname(at),{recursive:true});const r=require('child_process').spawnSync('curl',['-fsSL','--proto','=https','--max-time','20','-o',part,'${DEV_URL}'],{encoding:'utf8'});`
  + "if(r.error)throw r.error;if(r.status!==0)throw new Error(r.stderr.trim()||'curl ended with '+(r.signal||r.status));"
  + `if(!fs.readFileSync(part,'utf8').includes('${MARK}'))throw new Error('it gave no flow.html');`
  + "if(require('child_process').spawnSync(process.execPath,[part,'manifest']).status!==0)throw new Error('the tool there does not start');fs.renameSync(part,at)}"
  + "catch(e){why=e.message;try{fs.rmSync(part,{force:true})}catch(x){}}"
  + "if(why){process.env.FLOW_OLD=why;"
  + `if(!fs.existsSync(at)){console.error('flow: ${DEV_URL} could not be read into '+at+' ('+why+'), and this machine has no copy of the tool; expected the tool of se-flow; remedy: let this machine reach that address (a cloud session: the network access of its environment) and write that file, then start the session again');process.exit(1)}}`
  + 'process.argv.splice(1,0,at);require(at)';

function old(env = process.env) {
  if (!env.FLOW_OLD) return '';
  let from = 'of an unknown time';
  try { from = `of ${fs.statSync(at(env)).mtime.toISOString().slice(0, 16).replace('T', ' ')} UTC`; } catch (e) { /* it is gone since */ }
  return `The tool could not be pulled from ${DEV_URL} (${env.FLOW_OLD}), so this session runs the copy ${from}.`;
}

// One question to the site, free where the file is the same: a new one is read in full, once.
const last = { etag: '', old: false };
async function newer(mine, { about, compare }, fetchImpl) {
  try {
    const r = await send('se-flow\'s site', DEV_URL, { headers: last.etag ? { 'if-none-match': last.etag } : {}, limitS: 10 }, { fetchImpl, say: () => {}, wait: async () => { throw new Error('the next round asks again'); } });
    if (r.status === 200) {
      const there = about(r.text);
      Object.assign(last, { etag: r.headers.get('etag') || '', old: !!there && there.build !== mine.build && compare(there, mine) === 'newer' });
    }
  } catch (e) { /* no answer says nothing */ }
  return last.old;
}

module.exports = { at, START, MARK, old, newer };
