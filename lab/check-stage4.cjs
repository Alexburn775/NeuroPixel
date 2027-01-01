'use strict';
// Check every recorded comparison, including the record-table overhead.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const manifest=require('./manifest.json');
const read=(v,g)=>fs.readFileSync(path.join(__dirname,'stage'+v,g+'.jsonl'),'utf8').trim().split('\n').map(l=>JSON.parse(l));
const sum=(list,k)=>list.reduce((s,x)=>s+x[k],0);
const samples=require('./stage4.cjs');
const hash=a=>require('node:crypto').createHash('sha256').update(a).digest('hex');
for(const group of ['mixed','calgary','canterbury','telemetry']){
  const before=group==='mixed'?read(4,'mixed-old'):read(3,group);
  const after=read(4,group==='mixed'?'mixed-new':group);
  const names=group==='mixed'?['mixed','unique','counter','noise']:
    group==='telemetry'?['telemetry']:Object.keys(manifest[group]);
  const modes=group==='telemetry'?['AUTO']:['AUTO','MAX'];
  assert.equal(after.length,names.length*modes.length);
  for(const name of names){
    const sha=manifest[group]?.[name].sha256??hash(samples(name));
    for(const mode of modes){
      const a=before.find(x=>(group==='telemetry'||(x.name||x.file)===name)&&(x.method||x.mode)===mode);
      const b=after.find(x=>x.name===name&&x.mode===mode);
      assert(a?.equal&&b?.equal);assert.equal(a.n,b.n);assert.equal(a.sha,sha);assert.equal(b.sha,sha);
      assert(b.total<=a.total);assert.equal(a.total-a.m,b.total-b.m);
      if(b.codec==='MIX'){
        assert.equal(sum(b.segments,'size'),b.n);
        assert.equal(sum(b.segments,'stored')+4+b.segments.length*14,b.m);
      }
    }
  }
  for(const mode of modes){
    const a=before.filter(x=>(x.method||x.mode)===mode),b=after.filter(x=>x.mode===mode);
    console.log(group,mode,a.length,'archives:',sum(a,'total'),'->',sum(b,'total'));
  }
}
const np=require('../container.cjs'),demo=fs.readFileSync(path.join(__dirname,'../Demo-MIX.npa'));
const sample=read(4,'mixed-new')[0];
assert.equal(hash(np.parse(demo).bytes),sample.stream);
assert.equal(hash(np.unpack(demo).data),sample.sha);
const wiki=read(4,'enwik8')[0],baseline=read(3,'enwik8')[0];
assert(wiki.equal && wiki.sha===manifest.enwik8.enwik8.sha256);
assert.equal(wiki.m,18+wiki.segments[0].stored);
assert.equal(wiki.total,wiki.m+19+wiki.name.length);
assert.equal(wiki.png,wiki.total+12+fs.statSync(path.join(__dirname,'../lake.png')).size);
assert.equal(baseline.m-wiki.m,267932);
console.log('enwik8: direct payloads',baseline.m,'->',wiki.m);
console.log('PASS');
