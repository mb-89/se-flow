// The pictures of show.html: the live pages, today and new, at 2 px per px.
const L=require('./live.cjs');const N=['cockpit-list','cockpit-mvp','cockpit-plan','cockpit-statistics','document-review','document-table'];
(async()=>{await L.start();const jobs=[];for(const n of N)for(const d of ['phone','desktop'])for(const m of ['light','dark'])jobs.push([n,d,m]);
for(const [f,k] of [['empty','old'],['final','new']]){if(process.argv[2]&&process.argv[2]!==k)continue;let q=jobs.slice();
const one=async()=>{while(q.length){const[n,d,m]=q.shift();const{page,close}=await L.openLive(f,n,d,m,{scale:2});
if(n==='document-table'){await page.evaluate(()=>{const s=[...document.querySelectorAll('.data-table-scroll')].find(e=>e.offsetHeight);const box=s.closest('.chapter-scroll');const h=[...box.querySelectorAll('h2')].filter(e=>e.offsetHeight&&e.getBoundingClientRect().top<s.getBoundingClientRect().top).pop();box.scrollTop+=h.getBoundingClientRect().top-100});await page.waitForTimeout(400)}
await page.screenshot({path:`img/${n}.${d}.${m}.${k}.png`});await close()}};
const w=f==='empty'||true?1:1;await Promise.all([one()].concat(process.env.P?[one(),one()]:[]))}await L.stop()})()
