'use strict';
// H6: group byte values with similar predecessor/successor histograms.
// Store the inverse table, so no floating point operation enters the decoder.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const np2=require('../../np2.cjs'),hash=a=>require('crypto').createHash('sha256').update(a).digest('hex');
function order(a){
  const vectors=Array.from({length:256},()=>new Float64Array(64));
  const freq=new Uint32Array(256);
  const step=Math.max(1,Math.floor(a.length/262144));
  for(let i=1;i+1<a.length;i+=step){
    const row=vectors[a[i]];freq[a[i]]++;
    row[a[i-1]>>>3]++;row[32+(a[i+1]>>>3)]++;
  }
  for(const v of vectors){
    let m=0;for(const x of v)m+=x*x;
    if(m)for(let i=0;i<64;i++)v[i]/=Math.sqrt(m);
  }
  const left=new Set(Array.from(freq.keys()).sort((x,y)=>freq[y]-freq[x])),inv=[];
  while(left.size){
    let next=left.values().next().value;
    if(inv.length%16){
      const v=vectors[inv.at(-1)];let best=0;
      for(const x of left){
        if(!freq[x])continue;
        let dot=0;const y=vectors[x];
        for(let k=0;k<64;k++)dot+=y[k]*v[k];
        if(dot>best){best=dot;next=x;}
      }
    }
    inv.push(next);left.delete(next);
  }
  return Buffer.from(inv);
}
function experiment(file,a){
  const t=performance.now(),inv=order(a),ms=performance.now()-t;
  const map=new Uint8Array(256);
  inv.forEach((v,i)=>map[v]=i);
  const b=Buffer.from(a).map(x=>map[x]);
  function code(x){
    const stream=np2(x);
    return Buffer.concat([Buffer.of(+(stream.length<x.length)),stream]);
  }
  const decode=(x,n)=>x[0]?np2(x.subarray(1),n):x.subarray(1);
  const base=code(a),coded=Buffer.concat([inv,code(b)]);
  assert(a.equals(decode(base,a.length)));
  const restored=decode(coded.subarray(256),a.length).map(x=>coded[x]);
  assert(a.equals(restored));
  console.log(JSON.stringify({file,n:a.length,sha:hash(a),base:base.length,trial:coded.length,order_ms:ms,equal:true}));
}
if(require.main===module){
  const manifest=require('../manifest.json');
  for(const file of ['canterbury/alice29.txt','calgary/book1','calgary/progc','silesia/mozilla','enwik8']){
    const [g,f]=file.split('/'),whole=fs.readFileSync(path.join(process.argv[2],file));
    assert.equal(hash(whole),manifest[g][f||g].sha256);
    experiment(file,whole.subarray(0,1048576));
  }
  const docs=['README.md','DEDUP.md','MIX.md','RESULTS-0.5.md'];
  experiment('ru-docs-0.5',Buffer.concat(docs.map(f=>fs.readFileSync(path.join(process.argv[3],f)))));
}
module.exports=order;
