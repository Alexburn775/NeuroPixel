'use strict';
// Consistency checks for published results. Run stage5.cjs to reproduce timings.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const np=require('../container.cjs');
const hash=a=>require('node:crypto').createHash('sha256').update(a).digest('hex');
const read=name=>fs.readFileSync(path.resolve(__dirname,name));
function rows(name,v=5){
  const list=read('stage'+v+'/'+name+'.jsonl').toString('utf8').trim().split('\n').map(s=>JSON.parse(s));
  for(const r of list){
    assert(r.equal && r.m<=r.n && r.total>r.m);
    if(r.dedup){
      const d=r.dedup;
      assert.equal(r.n,d.literal+d.exact+d.patched);
      assert(d.changes<=d.patched && d.patches<=d.changes);
      if(d.backend==='RAW')assert.equal(r.m,d.stream+28);
    }
  }
  return list;
}
function compare(old,next){
  for(const a of old){
    const b=next.find(r=>r.name===a.name && r.mode===a.mode);
    assert(b && b.sha===a.sha && b.n===a.n);
    assert.equal(b.total-b.m,a.total-a.m);
    assert(b.total<=a.total);
    if(b.total===a.total)assert.equal(a.packed||a.stream,b.packed||b.stream);
  }
  const total=list=>list.reduce((s,x)=>s+x.total,0);
  console.log(old.length,'archives:',total(old),'->',total(next));
}
for(const g of ['canterbury','calgary']){
  const old=rows(g,4).filter(x=>x.mode==='AUTO'),now=rows(g);
  assert.equal(old.length,now.length);compare(old,now);
}
const old=rows('auto04'),now=rows('auto05'),fast=rows('dedup');
assert.equal(old.length,7);assert.equal(now.length,8);assert.equal(fast.length,9);
compare(old,now.filter(r=>r.name!=='telemetry'));
for(const a of now){
  const b=fast.find(x=>x.name===a.name);
  assert(b && b.sha===a.sha && b.total>=a.total);
}
const wiki=fast.find(x=>x.name==='enwik8');
assert.equal(wiki.sha,require('./manifest.json').enwik8.enwik8.sha256);
const v04=rows('versions04'),v05=rows('versions05'),direct=rows('versions-fast')[0];
compare(v04,v05);assert(v05[0].total<=direct.total);
assert.equal(v05[0].sha,direct.sha);
assert.equal(v04[0].codec,'NP1-M');assert.equal(v05[0].dedup.backend,'NP1-M');
assert.equal(v05[0].total,7593512);assert.equal(v04[0].total,10193030);
assert.equal(direct.total,7623843);
for(const row of [v04[0],v05[0],direct]){
  assert.equal(row.total,row.cover+row.m+43);assert.equal(row.n,100000000);
}
assert.equal(rows('max05')[0].packed,now.find(x=>x.name==='edited').packed);
for(const [file,row] of [['Demo-DEDUP.npa',fast.find(r=>r.name==='splice')],['Demo-DEDUP-100MB.png',direct]]){
  const b=read('../'+file),u=np.unpack(b);
  assert.equal(b.length,row.total);assert.equal(hash(b),row.packed);
  assert.equal(hash(u.data),row.sha);assert.deepEqual(u.dedup,row.dedup);
  assert.equal(u.filename,row.name);
  console.log(file, 'PASS');
}
