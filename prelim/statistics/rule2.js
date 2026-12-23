// cleanUp of the spec over SE's pushes to main since 12 Nov, and over made-up days.
const fs=require('fs'),D='/tmp/claude-0/s/380879927047/scratchpad/dash/decay/';const by={},m=new Map();
for(const f of fs.readdirSync(D).filter(f=>/^main\d.jsonl$/.test(f)))for(const l of fs.readFileSync(D+f,'utf8').trim().split('\n')){const r=JSON.parse(l);if(r.e==='push')m.set(r.id,r)}
for(const r of m.values())if(r.r==='success'){const d=r.c.slice(0,10);(by[d]=by[d]||[]).push((Date.parse(r.u)-Date.parse(r.rs))/6e4)}
const med=a=>{a.sort((x,y)=>x-y);return(a[(a.length-1)>>1]+a[a.length>>1])/2};
function cleanUp(days){let due=false,since=null,was=0;for(const {day,minutes} of days){if(minutes<=5){due=false;since=null}else{since=since||day;due=due||(minutes>10&&was>10)||Date.parse(day)-Date.parse(since)>=7*864e5}was=minutes}return due}
const days=Object.keys(by).sort().map(day=>({day,minutes:med(by[day])}));
days.forEach((d,i)=>{if(cleanUp(days.slice(0,i+1)))console.log('due',d.day,d.minutes.toFixed(1))});
const mk=(...v)=>v.map((minutes,i)=>({day:'2026-12-'+String(i+1).padStart(2,'0'),minutes}));
console.log(cleanUp(mk(3,14,3)),cleanUp(mk(3,14)),cleanUp(mk(3,14,12)),cleanUp(mk(6,6,6,6,6,6,6)),cleanUp(mk(6,6,6,6,6,6,6,6)),cleanUp(mk(12,12,6)));
