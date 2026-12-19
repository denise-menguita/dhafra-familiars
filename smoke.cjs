const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const run=s=>vm.runInContext(s,c);
const animals=JSON.parse(fs.readFileSync('animals.json','utf8')),storage=new Map(), nodes={};
const node=k=>nodes[k]??={dataset:{},innerHTML:'',setAttribute(){},removeAttribute(){},focus(){},style:{}};
const rows=new Map();
const db={from(){let id,row,rev;return {select(){return this},eq(k,v){if(k==='user_id')id=v;else rev=v;return this},maybeSingle(){return {data:rows.get(id)}},insert(r){id=r.user_id;row=r;return this},update(r){row=r;return this},single(){if(rows.get(id)?.revision!==rev)return {error:true};rows.set(id,row);return {data:row}}}}};
const c=vm.createContext({window:{DHAFRA_CLOUD:db},location:{search:''},URLSearchParams,document:{querySelector:node,querySelectorAll:()=>[]},fetch:()=>new Promise(()=>{}),clearTimeout,localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},animals,FormData:class{get(k){return k==='area'?'Liwa':'<test>'}},event:{preventDefault(){},currentTarget:{querySelector:node,dataset:{taken:'19/12/2026',place:'Liwa, Abu Dhabi, United Arab Emirates'}}}});
for(const f of ['journal.js','app.js'])run(fs.readFileSync(f,'utf8'));
(async()=>{
 run('A=animals;loadGuest();S.f=A.map(a=>a.id)');
 assert.doesNotMatch(run('profileHTML()'),/logOut\(\)/);
 run('account={id:"test"}');
 assert.match(run('profileHTML()'),/logOut\(\)/);
 assert.doesNotMatch(run('dexHTML()'),/logOut\(\)/);
 run('account=null');
 c.labels=JSON.parse(fs.readFileSync('model/metadata.json','utf8')).labels;
 run('tm={};tmLabels=labels');
 assert.match(run('matchHelp()'),/5 species/);
 for(const [i,label] of c.labels.entries()){
   c.scores=c.labels.map((_,j)=>i===j?1:0);
   const result=run('classifyScores(scores,labels)');
   if(label==='Random Animals') assert.equal(result,null);
   else assert.equal(animals.find(a=>a.id===result.id).n,label);
 }
 // Boundary cases use the actual class order, not a hard-coded species index.
 const named=c.labels.findIndex(label=>animals.some(a=>a.n===label));
 const other=c.labels.indexOf("Random Animals");
 assert.ok(named>=0 && other>=0);
 const threshold=run('CFG.minConf');
 for(const score of [threshold-0.001,threshold,threshold+0.001]){
   c.scores=c.labels.map((_,i)=>i===named?score:i===other?1-score:0);
   const result=run('classifyScores(scores,labels)');
   assert.equal(result?.p??null,score<threshold?null:score);
 }
 assert.equal(run("classifyScores([0.99,0.01],['Unknown species',labels[0]])"),null);
 assert.equal(run("classifyScores([Infinity],[labels[0]])"),null);
 console.log("PASS: recognition threshold, unknown label and non-finite output");
 for(const bad of [[NaN],[1.1],[0.45],[],[1,0]]){
   c.bad=bad;
   assert.equal(run('classifyScores(bad,[labels[0]])'),null);
 }
 run('book={programme0:true};show("profile")');
 assert.match(node('#scr').innerHTML,/I participated/);
 assert.equal(run('progressFor([]).xp'),25);
 run('book={}');
 console.log('PASS: model labels, catch-all, low scores, malformed scores and volunteer XP');
 for(const a of animals){run("bio('"+a.id+"',false)");assert.match(node('#scr').innerHTML,/Location not recorded/);assert.doesNotMatch(node('#scr').innerHTML,/<select/)}
 await run('saveEntry(event,A[0].id)');run('loadGuest();show("profile")');assert.match(node('#scr').innerHTML,/Liwa/);assert.match(node('#scr').innerHTML,/&lt;test&gt;/);
 assert.equal(run('progressFor([]).level'),1);
 assert.equal(run('progressFor(A).level'),9);
 run("book.programme0=true");assert.equal(run('progressFor(A).level'),10);
 await run('account={id:"A"};cloudNotes(account)');await run('storeBook({avatar:A[0].id})');
 await run('account={id:"B"};cloudNotes(account)');assert.equal(run('book.avatar'),undefined);
 await run('account={id:"A"};cloudNotes(account)');assert.equal(run('book.avatar'),animals[0].id);
 await run('storeBook({avatar:A[1].id})');await assert.rejects(run('revision=1;storeBook({})'));
 console.log("PASS: 20 profiles, guest location and escaped journal, levels, mock accounts & stale writes");
})().catch(e=>{console.error(e);process.exitCode=1});

