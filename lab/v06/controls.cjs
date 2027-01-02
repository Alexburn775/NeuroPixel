'use strict';
// Stronger baselines for files flagged in route.jsonl, then remaining small corpora.
const {select,encode}=require('./route.cjs'),{unpack}=require('./stride.cjs');
const z=require('node:zlib'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const exec=require('node:child_process').execFileSync;
const manifest=require('../manifest.json');
const seen=new Set(),target=['silesia/mr','silesia/sao','silesia/x-ray','calgary/geo'];
const files=[...target,...['calgary','canterbury'].flatMap(g=>Object.keys(manifest[g]).map(f=>g+'/'+f))];
for(const file of files){
  const [g,f]=file.split('/'),sha=manifest[g][f].sha256;
  if(seen.has(sha))continue;
  seen.add(sha);
  const a=fs.readFileSync(path.join(process.argv[2],file));
  assert.equal(require('node:crypto').createHash('sha256').update(a).digest('hex'),sha);
  const {s,mode}=select(a);
  const result={file,sha,n:a.length,s,mode,seenInRoute:target.includes(file)};
  for(const level of [9,19]){
    const sizes=[0,1,2].map(m=>{
      const b=encode(a,s,m,level);
      const restored=b[0]?unpack(b.subarray(1)):z.zstdDecompressSync(b.subarray(1));
      assert(restored.equals(a));
      return b.length;
    });
    result['z'+level]={base:sizes[0]-1,selected:sizes[mode],best:Math.min(...sizes)};
  }
  if(result.seenInRoute){
    const xz=(args,input)=>exec('xz',args,{input,maxBuffer:16000000,env:{PATH:process.env.PATH}});
    const compressed=xz(['-T1','-9e','-c'],a);
    assert(xz(['-dc'],compressed).equals(a));
    result.xz9e=compressed.length;
    result.xz=exec('xz',['--version'],{encoding:'utf8'}).split('\n')[0];
  }
  console.log(JSON.stringify({...result,equal:true}));
}
