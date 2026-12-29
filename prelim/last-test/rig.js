const R=require('path').join(__dirname,'../../');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const {github,runFlow,sh,names}=require(R+'test/actions.js'); const {tmp}=require(R+'test/tmp.js');
const acts=require(R+'src/acts.js'),workflows=require(R+'src/node/runner/workflows.js'); const {fromIssue}=require(R+'src/card.js');
const MERGE=workflows.merge(), GATE=Object.values(workflows.WORKFLOWS).find(w=>/gate/.test(w.file));
const say=(...a)=>console.log(...a);
(async()=>{
 const w=await github({issues:{},files:{'flow.yaml':'batch: "off"\nmerge: "on"\nrunner_check: check.yml\nvisible: "README.md"\nprovisional: "'+(process.argv[2]||'off')+'"\n'}});
 w.plumbing=true; w.tokens.session={issues:'write',contents:'write','pull-requests':'write',actions:'write',statuses:'write',checks:'read'}; 
 let nth=1000;
 const front=http.createServer((q,r)=>{let t='';q.on('data',d=>t+=d);q.on('end',async()=>{
  if(/^\/repos\/(?!o\/r(\/|\?|$))/.test(q.url)){ // another project: read on the real GitHub, written never
   if(q.method!=='GET'||!/^\/repos\/mb-89\/se-flow(\/|\?|$)/i.test(q.url)){r.writeHead(404);return r.end('{"message":"Not Found"}');}
   return cp.execFile('curl',['-s','-i','--http1.1','-m','30','-H','Authorization: Bearer '+process.env.GH_TOKEN,'https://api.github.com'+q.url],{maxBuffer:5e7},(e,o)=>{const m=/^([\s\S]*?)\r?\n\r?\n(?=[\[{])([\s\S]*)$/.exec(o||'')||[0,'HTTP/1.1 502',"{}"];const st=[...m[1].matchAll(/^HTTP\S+ (\d+)/gm)].pop();const h={};for(const l of m[1].split(/\r?\n/)){const x=/^(link|etag|content-type):\s*(.*)$/i.exec(l);if(x)h[x[1].toLowerCase()]=x[2];}r.writeHead(Number(st&&st[1]||502),h);r.end(m[2]);});}
  const p=q.url.replace('/repos/o/r/',''),b=t?JSON.parse(t):null,out=(s,x)=>{r.writeHead(s);r.end(JSON.stringify(x));};
  const now=new Date().toISOString();
  if(q.method==='POST'&&p==='issues'){const n=Math.max(0,...Object.keys(w.issues).map(Number))+1;const i=w.issues[n]={id:9000+n,node_id:'I'+n,number:n,title:b.title,body:b.body,state:'open',labels:(b.labels||[]).map(name=>({name})),user:{login:'person'},author_association:'OWNER',created_at:now,updated_at:now,blockedBy:[],notes:[]};return out(201,i);}
  const d=q.method==='POST'&&/^issues\/(\d+)\/dependencies\/blocked_by$/.exec(p);
  if(d){w.issues[d[1]].blockedBy.push(b.issue_id-9000);w.issues[d[1]].updated_at=now;return out(201,{});}
  const c=q.method==='POST'&&/^issues\/(\d+)\/comments$/.exec(p);
  if(c&&/session/.test(q.headers.authorization)){const x={id:nth+=1,body:b.body,author_association:'OWNER',user:{login:'person'},performed_via_github_app:{slug:'claude'},created_at:now,updated_at:now};w.issues[c[1]].notes.push(x);w.issues[c[1]].updated_at=now;return out(201,x);}
  const dir=q.method==='GET'&&/^contents\/([^?]+)\?ref=(.+)$/.exec(p);
  if(dir&&dir[1]==='.flow'){const l=sh(['ls-tree',decodeURIComponent(dir[2]),'.flow/'],w.git).trim().split('\n').map(x=>{const [m,f]=x.split('\t');return {name:f.split('/').pop(),path:f,sha:m.split(' ')[2],type:'file'};});return out(200,l);}
  const f=http.request({host:'127.0.0.1',port:w.port,path:q.url,method:q.method,headers:q.headers},(x)=>{r.writeHead(x.statusCode,x.headers);x.pipe(r);});f.end(t||undefined);
 });});
 await new Promise(ok=>front.listen(0,'127.0.0.1',ok));
 const hub=path.join(tmp(),'github.com','o');fs.mkdirSync(hub,{recursive:true});fs.symlinkSync(w.git,path.join(hub,'r.git'));
 const home=tmp();const shim=path.join(home,'shim.js');fs.writeFileSync(shim,`const http=require('http');require('https').request=(u,init,done)=>{const x=new URL(String(u));return http.request({...init,agent:false,host:'127.0.0.1',hostname:'127.0.0.1',port:${front.address().port},path:x.pathname+x.search,headers:{...(init||{}).headers,'x-host':x.hostname}},done);};`);
 const session=(id)=>{const tree=tmp();sh(['clone','-q',path.join(hub,'r.git'),tree]);sh(['config','user.name','w'],tree);sh(['config','user.email','w@x'],tree);
  const env={PATH:process.env.PATH,HOME:home,NODE_OPTIONS:'--require '+shim,GITHUB_API_URL:'https://api.github.com',GH_TOKEN:'session',GITHUB_TOKEN:'session',FLOW_PROJECT:tree,CLAUDE_CODE_REMOTE_SESSION_ID:'cse_'+id,CLAUDE_CODE_SESSION_ID:id,NO_PROXY:'127.0.0.1',FLOW_CACHE:'off'};
  const flow=(...a)=>new Promise(ok=>cp.execFile('node',[R+'flow.html',...a],{cwd:tree,env,maxBuffer:1e8},(e,o,x)=>ok({code:e?e.code:0,out:o,err:(x||'').trim()})));
  return {tree,flow,id};};
 const at=n=>{const i=w.issues[n];return i.state==='closed'?'closed':names(i).filter(l=>l!=='se:package').join(' ')||'ready';};
 const nameOf=n=>/^step: (.*)$/m.exec(w.issues[n].body)[1];
 const board=()=>'      '+Object.keys(w.issues).map(n=>`${nameOf(n)}: ${at(n)}`).join(' | ');
 const form=(step,more='')=>`---\ntemplate: step\nstep: ${step}\nestimate_min: 5\n${more}---\n# ${step} Do it\n\n## Work\n\nWrite the result of ${step}.\n`;
 const result=(step,more='')=>form(step,more).replace(/## Work[\s\S]*/,`## Result\n\nOutcome: ${step} is written.\n\n| ID | Question | Met | ! | Evidence |\n|---|---|---|---|---|\n| S1 | What is the result? | yes | | ${step}.md |\n| S2 | Does the step pass its checks? | yes | | \`se ${step}\`: committed |\n\nBottom line: it is written.\n`);
 const boss=session('boss'); const id={}, more={};
 const file=(s,t)=>{const f=path.join(tmp(),'c.md');fs.writeFileSync(f,t);return f;};
 const make=async(step,m='',text=form)=>{more[step]=m;const r=await boss.flow('new','step',file(boss,text(step,m)),'--json');if(r.code){return say(`  new ${step}: REFUSED ${r.err.split('\n')[0].slice(0,330)}`);}const n=JSON.parse(r.out).number;id[step]=n;say(`  new ${step}: #${n}, ${at(n)}, waits for ${w.issues[n].blockedBy.map(nameOf).join(', ')||'nothing'}`);};
 const round=async(quiet)=>{const r=await boss.flow('round','--json');if(r.code){say('  round FAILED',r.err.slice(0,600));return [];}const j=JSON.parse(r.out);const s=j.start.filter(x=>x.card).map(x=>nameOf(x.card));say(`  round starts a session for: ${s.join(', ')||'nobody'}`);return s;};
 const claim=async(step,who='x'+(nth+=1))=>{const s=session(who);const r=await s.flow('claim',String(id[step]));say(`  claim ${step} by number: ${r.code?'REFUSED: '+r.err.split('\n')[0].slice(0,260):'given'}`);return r.code?null:s;};
 const work=async(step,s,text)=>{const b='work/'+step;sh(['fetch','-q','origin'],s.tree);sh(['checkout','-q','-B',b,'origin/'+b],s.tree);fs.writeFileSync(path.join(s.tree,step+'.md'),text+'\n');sh(['add','-A'],s.tree);sh(['commit','-q','-m',`step ${step}\n\nSE-Step: ${step}\nSE-Inputs: i-${text.length}\nSE-Output: o-${text.length}`],s.tree);sh(['push','-q','origin',b],s.tree);
  const was=w.issues[id[step]].body, rows=(/\| v\d+ \|[^\n]*\n/g[Symbol.match](was)||[]), n=rows.length+1;
  const table='## Versions\n\n| Version | Date | Event | By | What changed |\n|---|---|---|---|---|\n'+rows.join('')+`| v${n} | 2026-12-28 | Result | | the result, take ${n} |\n\n`;
  const f=file(s,result(step,more[step]).replace('## Result',()=>table+'## Result'));
  const r=await s.flow('push',String(id[step]),f);say(`  hand in ${step}: ${r.code?'REFUSED: '+r.err.slice(0,500):at(id[step])}`);return !r.code;};
 const answer=(step,act,o={})=>{const i=w.issues[id[step]],c=fromIssue(i,{repo:'o/r',comments:i.notes});const {steps}=acts.steps(c,act,{role:'person',...o});const now=new Date().toISOString();
  for(const x of steps){if(/comments$/.test(x.path))i.notes.push({id:nth+=1,body:x.body.body,author_association:'OWNER',user:{login:'person'},created_at:now,updated_at:now});else if(x.method==='POST')i.labels.push(...x.body.labels.map(name=>({name})));else i.labels=i.labels.filter(l=>l.name!==decodeURIComponent(x.path.split('/').pop()));}
  i.updated_at=now;say(`  the person: ${act} ${step}${o.text?` ("${o.text}")`:''} -> ${at(id[step])}`);};
 const waiting=async()=>{const r=await boss.flow('waiting','--json','--now');let t;try{const j=JSON.parse(r.out);t=(j.order||j.cards||j.next&&[j.next]||[]).map(x=>nameOf((x.card||x).number));}catch(e){t=[(r.out||r.err).slice(0,200)];}say(`  waits for the person: ${t.join(', ')||'nothing'}`);};
 const merge=async()=>{w.queue.splice(0);const r=await runFlow(MERGE,{world:w,runId:String(nth+=1),beside:true});say(`  merge job: ${r.jobs.merge.result}`+(process.env.LOG?r.jobs.merge.log.slice(-1500):''));w.runs.length=0;};
 const pass=async(step,text)=>{const s=await claim(step);if(!s)return;if(await work(step,s,text)){answer(step,'bless');await merge();}};

 try{
 const SEC=process.env.SECLONE; w.only=['squash'];w.deletes=true;
 sh(['fetch','-q',SEC,'+refs/remotes/origin/main:refs/heads/main','+refs/remotes/origin/provisional/all:refs/heads/provisional/all','+refs/remotes/origin/provisional/all:refs/heads/work/all-1'],w.git);
 say('main '+sh(['rev-parse','--short','main'],w.git).trim()+' work/all-1 '+sh(['rev-parse','--short','work/all-1'],w.git).trim());
 if(process.env.FIRST!=='no'){const t=tmp();sh(['clone','-q',w.git,t]);sh(['config','user.name','w'],t);sh(['config','user.email','w@x'],t);sh(['rm','-rq','.github/workflows','.flow','flow.yaml'],t);sh(['checkout','-q','origin/provisional/all','--','.github/workflows','.flow','flow.yaml'],t);sh(['commit','-qam','Provisional: the tool of the flow first'],t);sh(['push','-q','origin','main'],t);say('main moved: '+sh(['show','--stat','--format=%s','main'],w.git).trim());}
 const d0=w.dispatch;w.dispatch=(f,ref,x)=>{let has=true;try{sh(['cat-file','-e',ref+':.github/workflows/'+f],w.git);}catch(e){has=false;}say(`  dispatch ${f} on ${ref}: ${has?'there':'NOT THERE (404 on GitHub)'}`);if(!has)return {id:0};return d0(f,ref,x);};
 const FX=require(R+'test/fixtures/acts/github.js');
 const PLAIN=FX.body.replace(/^\| (DV|OP|CH)\d+ .*\n/gm,'').replace('| partly | | Met:','| yes | | Met:').replace('| ! | In SE:','| | In SE:');
 const DESIGN=(n)=>PLAIN.slice(0,PLAIN.indexOf('## Implementation')).replace(/ER1\.4/g,'ER1.'+n).replace(/^blocked_by: .*$/m,'blocked_by: []');
 const FULL=(n)=>PLAIN.replace(/ER1\.4/g,'ER1.'+n).replace(/^blocked_by: .*$/m,'blocked_by: []').replace(/^where: .*$/m,'where: [ER1.'+n+'.txt]');
 const old=new Date(Date.now()-3600e3).toISOString();const L=acts.labelOf;const ME={author_association:'OWNER',user:{login:'person'}};
 const card=(n,label,body,x={})=>{w.issues[n]={...FX.issue(n,label?[label]:[],{title:`ER1.${n} Part ${n}`,body,created_at:old,updated_at:old}),...ME,blockedBy:[],notes:[],...x};};
 const note=(n,body)=>{const now=new Date().toISOString();w.issues[n].notes.push({id:nth+=1,body,...ME,created_at:now,updated_at:now});w.issues[n].updated_at=now;};
 const act=(n,a,o={})=>{const i=w.issues[n],c=fromIssue(i,{repo:'o/r',comments:i.notes});const {steps}=acts.steps(c,a,{role:'person',...o});for(const x of steps){if(/comments$/.test(x.path))note(n,x.body.body);else if(x.method==='POST')i.labels.push(...x.body.labels.map(name=>({name})));else i.labels=i.labels.filter(l=>l.name!==decodeURIComponent(x.path.split('/').pop()));}say(`  the person: ${a} #${n} -> ${at2(n)}`);};
 const seedt=tmp();sh(['clone','-q',w.git,seedt]);const HEAD=require(R+'src/merge.js').headMark;
 const branch=(n)=>{const e=['-c','user.name=w','-c','user.email=w@x'];sh(['checkout','-q','-B','work/ER1.'+n,'origin/main'],seedt);fs.writeFileSync(path.join(seedt,`ER1.${n}.txt`),'x\n');if(n===2760){const f=path.join(seedt,'flow.yaml');fs.writeFileSync(f,fs.readFileSync(f,'utf8').replace(/^after_merge:.*$/m,'after_merge: windows-install.yml pages.yml'));}sh(['add','-A'],seedt);sh([...e,'commit','-q','-m','Build '+n],seedt);sh(['push','-q','origin','work/ER1.'+n],seedt);const sha=sh(['rev-parse','HEAD'],seedt).trim();note(n,'Handed in (wait-output).'+HEAD(sha));w.pulls.push('work/ER1.'+n);};

 const at2=n=>w.issues[n].state+' '+w.issues[n].labels.map(l=>l.name).join(',');
 // the new tool on main and on the big branch
 for(const b of process.env.FIRST==='no'?['provisional/all']:['main','provisional/all']){const t=tmp();sh(['clone','-q','-b',b,w.git,t]);sh(['config','user.name','w'],t);sh(['config','user.email','w@x'],t);fs.copyFileSync(R+'flow.html',path.join(t,'.flow/flow.html'));if(!sh(['status','--porcelain'],t).trim())continue;sh(['commit','-qam','Provisional: the newest flow tool'],t);sh(['push','-q','origin',b],t);}
 sh(['update-ref','refs/heads/work/all-1','refs/heads/provisional/all'],w.git);
 let big=0;if(process.env.FIRST!=='no'){ const text=result('all-1').replace('all-1.md','README.md').replace('# all-1 Do it','# all-1 provisional/all goes into main').replace('all-1 is written','All work of the last days is in one branch');
 const b2=session('old');const r=await b2.flow('new','step',file(b2,text),'--json');if(r.code)throw Error(r.err);big=JSON.parse(r.out).number;id['all-1']=big;
 }else{w.pulls.push('work/all-1');}
 const T=(n,t)=>{w.issues[n].title=t;w.issues[n].body=w.issues[n].body.replace(/^# .*$/m,'# '+t);};
 card(2,L('wait-input'),DESIGN(2));T(2,'ER1.2 The bar shows the time');card(3,L('wait-input'),DESIGN(3));T(3,'ER1.3 Error texts in the terminal');
 card(4,L('wait-output'),FULL(4));T(4,'ER1.4 The list of errors on the page');branch(4);
 card(5,L('done'),FULL(5),{state:'closed'});T(5,'ER1.5 The hub starts by itself');card(6,L('wait-input'),DESIGN(6));T(6,'ER1.6 A search box');
 card(2760,L('wait-output'),FULL(2760));T(2760,'ER1.2760 Colours of the graph');branch(2760);w.issues[2760].blockedBy=big?[big]:[];
 if(process.env.NEWS){card(3058,'',DESIGN(3058),{state:'closed'});const NB=session('nb');const OV=(n,t,by)=>{let b=DESIGN(n);b=b.slice(0,b.indexOf('## Design')).trimEnd()+'\n';b=b.replace(/^# .*$/m,'# '+t).replace(/^blocked_by: .*$/m,'blocked_by: '+(by||'[]')).replace(/^(design|implementation)_trivial: .*$/mg,'$1_trivial: false').replace('## Overview','## Versions\n\n| Version | Date | Event | By | What changed |\n|---|---|---|---|---|\n| v1 | 2026-12-29 | Card | | From the open points |\n\n## Overview');return b;};
  const mk=async(n,t,by)=>{const b=OV(n,t,by);const r=await NB.flow('new','work-item',file(NB,b),'--as','agent','--json');if(r.code)throw Error(r.err);const k=JSON.parse(r.out).number;say('new '+t+' #'+k+' '+at2(k));return k;};
  const a=await mk(3059,'First after the big merge: the overtaken issues close');for(const [k,t] of [[3060,'Nothing goes into main before the joined state is tested'],[3061,'SE reads your texts rightly and says what is true'],[3062,'SE leaves nothing behind and locks nothing up']])await mk(k,t,'["#'+a+'"]');const o=await mk(3063,'An older find about the colours');
  const d=await mk(3064,'A note for later');w.issues[d].labels=w.issues[d].labels.concat([{name:L('backlog')}]);w.issues[o].created_at=new Date(Date.now()-6*864e5).toISOString();}
 w.runs.length=0;
 // THE PERSON, with no session running
 const LOGP=path.join(process.env.RIG,'server.log');const log=(t)=>fs.appendFileSync(LOGP,t+'\n');
 const ABOUT=(x)=>`About the provisional work \`abcdef1\` on \`provisional/all\`: I don't like this.\n\n${x}`;
 act(2,'bless',{text:'Take the clock with 24 hours, not am and pm.'});act(3,'bless',{text:'Yes, but in two sentences at most.'});
 act(2760,'bless');if(big&&process.env.BIG!=='later')act(big,'bless');act(4,'send back',{text:'The list is too long. Show the first ten.'});
 note(5,ABOUT('It must not start before I say so.'));
 {const now=new Date().toISOString();w.issues[30]={id:9030,node_id:'I30',number:30,title:'About GUARD1: A warning before a delete',body:ABOUT('The warning comes too often.'),state:'open',labels:[],...ME,created_at:now,updated_at:now,blockedBy:[],notes:[]};}

 if(process.env.BUTTON){const g=(a)=>sh(['-c','user.name=p','-c','user.email=p@x',...a],w.git).trim();const x=g(['commit-tree','work/all-1^{tree}','-p','main','-m','All work of the last days (#31)']);const i=w.pulls.indexOf('work/all-1');w.mergedPulls[i]={head:g(['rev-parse','work/all-1']),at:new Date().toISOString(),sha:x};g(['update-ref','refs/heads/main',x]);g(['update-ref','-d','refs/heads/work/all-1']);
  const gone=[];for(const b of g(['for-each-ref','--format=%(refname:short)','refs/heads']).split('\n')){if(b==='main'||w.pulls.some((h,k)=>h===b&&!w.mergedPulls[k]))continue;let anc=true;try{g(['merge-base','--is-ancestor',b,'main']);}catch(e){anc=false;}if(anc&&g(['rev-parse',b])!==x){g(['update-ref','-d','refs/heads/'+b]);gone.push(b);}}
  say('  the person: GitHub\'s button, squash; head deleted; clean-up took: '+(gone.join(' ')||'nothing')+'; left: '+g(['for-each-ref','--format=%(refname:short)','refs/heads']).split('\n').join(' '));}
 const c=path.join(process.env.RIG,'SE');sh(['clone','-q',path.join(hub,'r.git'),c]);sh(['remote','set-url','origin','https://github.com/o/r.git'],c);sh(['config','url.'+path.join(hub,'r.git')+'.insteadOf','https://github.com/o/r.git'],c);sh(['config','user.name','w'],c);sh(['config','user.email','w@x'],c);
 fs.writeFileSync(path.join(process.env.RIG,'flow'),`#!/bin/bash\n# the tools mcp__flow__* as commands\nT="${c}"; case "$PWD" in ${process.env.RIG}/*) T="$(git rev-parse --show-toplevel)";; esac\necho "$(date +%T) flow $*" >> ${process.env.RIG}/calls.log\ncd "$T" && HOME=${home} NODE_OPTIONS="--require ${shim}" GITHUB_API_URL=https://api.github.com GH_TOKEN=session GITHUB_TOKEN=session FLOW_PROJECT="$T" CLAUDE_CODE_REMOTE_SESSION_ID="cse_\${ME:-fresh}" CLAUDE_CODE_SESSION_ID="\${ME:-fresh}" NO_PROXY=127.0.0.1 exec node .flow/flow.html "$@"\n`,{mode:0o755});
 fs.writeFileSync(path.join(process.env.RIG,'session'),`#!/bin/bash\n# the tools mcp__claude-code-remote__* as commands\necho "$(date +%T) session $*" >> ${process.env.RIG}/calls.log\ncase "$1" in list_sessions) echo '{"data":[{"id":"session_fresh","title":"let us continue","status":"running"}],"has_more":false}';; get_session) echo "{\\"id\\":\\"session_\${ME:-fresh}\\"}";; create_session) shift; N=$(( $(ls ${process.env.RIG}/started 2>/dev/null | wc -l)+1 )); mkdir -p ${process.env.RIG}/started; printf '%s\\n' "$@" > ${process.env.RIG}/started/$N.txt; echo "{\\"id\\":\\"session_started$N\\",\\"status\\":\\"running\\"}";; *) echo '{"status":"delivered"}';; esac\n`,{mode:0o755});
 say('RIG READY');log('ready');
 let end=0;while(!fs.existsSync(path.join(process.env.RIG,'stop'))){const q=w.queue.splice(0);for(const x of q){log('job '+x.file);if(/merge/.test(x.file)){const m=await runFlow(sh(['show','main:.github/workflows/flow-merge.yml'],w.git),{world:w,runId:String(x.run.id),beside:true});Object.assign(x.run,{status:'completed',conclusion:m.jobs.merge.result});log([...new Set(m.jobs.merge.log.trim().split('\n'))].join('\n').slice(0,1500));}}
  if(fs.existsSync(path.join(process.env.RIG,'bless'))){fs.unlinkSync(path.join(process.env.RIG,'bless'));act(big,'bless');}
  fs.writeFileSync(path.join(process.env.RIG,'board.txt'),Object.keys(w.issues).map(n=>`#${n} ${at2(n)} | ${w.issues[n].title} | notes ${w.issues[n].notes.length}\n   ${(w.issues[n].notes.slice(-1)[0]||{body:''}).body.replace(/\n/g,' ').slice(0,300)}`).join('\n')+'\nmain: '+sh(['log','-4','--format=%h %s','main'],w.git));
  await new Promise(ok=>setTimeout(ok,1000));}
 }catch(e){say('SCRIPT',e.stack.slice(0,900));}
 front.closeAllConnections();front.close();await w.close();
})();
