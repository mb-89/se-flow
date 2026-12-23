// SE's real numbers of 23 Dec for the mock: issues.json (REST, 17:52 UTC), net/ (runs and jobs), the clone (Git).
const fs=require('fs'),{execFileSync:x}=require('child_process');const N=require('./src/src/statistics.js');const {ends,dayAt}=require('./arrive.js');
const git=(...a)=>x('git',['-C','/home/user/SE',...a],{maxBuffer:1e9}).toString();
const plan=require('../issues.json').filter(i=>i.labels.includes('se:package')&&!i.labels.includes('se:backlog'));
const D=s=>s&&s.slice(0,10),fin=i=>i.state==='closed'&&i.state_reason==='completed'&&['se:output-blessed','se:accepted'].some(l=>i.labels.includes(l)),drop=i=>i.state==='closed'&&!fin(i);
const burn=[];for(let d='2026-12-14';d<='2026-12-23';d=new Date(Date.parse(d)+864e5).toISOString().slice(0,10)){const n=f=>plan.filter(f).length;burn.push({day:d,open:n(i=>D(i.created_at)<=d&&!(i.closed_at&&D(i.closed_at)<=d)),new:n(i=>D(i.created_at)===d),work:n(i=>D(i.created_at)===d&&!drop(i)),finished:n(i=>D(i.closed_at)===d&&fin(i)),dropped:n(i=>D(i.closed_at)===d&&drop(i))})}
const w=burn.slice(1,-1),mean=k=>w.reduce((a,b)=>a+b[k],0)/w.length;
const out={burn,pace:{days:w.length,work:mean('work'),finished:mean('finished')},early:dayAt(ends(burn.at(-1).open,w.map(p=>-p.finished)),.15),noEnd:dayAt(ends(burn.at(-1).open,w.map(p=>p.work-p.finished)),.85)};
const st=i=>['se:design','se:wait-input','se:input-blessed','se:build','se:wait-output','se:sent-back'].find(s=>i.labels.includes(s))||'';const op=plan.filter(i=>i.state==='open');
out.waits=op.filter(i=>/wait/.test(st(i))).length;out.ready=op.filter(i=>['','se:input-blessed','se:sent-back'].includes(st(i))&&!i.dep.blocked_by&&!i.labels.includes('se:with-person')).length;
const seen={},code=[];const tips={};for(const l of git('log','--first-parent','--format=%H %cI','origin/main').trim().split('\n')){const [h,d]=l.split(' ');const u=new Date(d).toISOString().slice(0,10);tips[u]=tips[u]||h}
const need=new Map();for(const d of Object.keys(tips).sort()){let c=0,t=0,n=0,big=[0,''];for(const l of git('ls-tree','-r',tips[d]).trim().split('\n')){const [m,p]=l.split('\t'),o=m.split(' ')[2],k=N.kindOf(p);if(!k)continue;const key=o+' '+p;if(!seen[key]){const s=git('cat-file','blob',o);seen[key]=[N.linesOf(s),N.hasTests(p)?N.testsOf(p,s):0]}const [L,T]=seen[key];if(k==='test'){t+=L;n+=T}else{c+=L;if(L>big[0])big=[L,p]}}code.push({day:d,lines:c,testLines:t,tests:n,big})}
out.code=code;
const by={};const runs=JSON.parse(fs.readFileSync('net/SE.check100.json')).workflow_runs.map(r=>[r.created_at,(Date.parse(r.updated_at)-Date.parse(r.run_started_at))/6e4,r.conclusion]);
for(const [c,m,k] of runs)if(k==='success')(by[D(c)]=by[D(c)]||[]).push(m);const med=a=>{a.sort((p,q)=>p-q);return(a[(a.length-1)>>1]+a[a.length>>1])/2};
out.check=Object.keys(by).sort().map(day=>({day,min:med(by[day])}));out.red=runs.slice(0,10).filter(r=>r[2]!=='success').length;
out.jobs=JSON.parse(fs.readFileSync('net/SE.jobs.json')).jobs.map(j=>[j.name,(Date.parse(j.completed_at)-Date.parse(j.started_at))/6e4,j.html_url]).sort((a,b)=>b[1]-a[1]);
fs.writeFileSync('data.json',JSON.stringify(out));console.log(JSON.stringify({...out},null,0));
