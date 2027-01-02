'use strict';
// Trusted fixtures. Derive a dominant distance solely from D5 commands.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const np=require('../../container.cjs'),d5=require('../../dedup.cjs')(np);
const {split,restore}=require('../v06/split.cjs');
const z=require('node:zlib'),C=z.constants,hash=a=>require('node:crypto').createHash('sha256').update(a).digest('hex');
function distance(raw){
  let i=28,best=0,score=0;
  const votes=new Map();
  function read(){
    let v=0;
    for(let shift=0;shift<=28;shift+=7){
      const x=raw[i++];assert(x!==undefined);
      v+=(x&127)*2**shift;
      if(x<128)return v;
    }
    throw Error('unexpected D5 integer');
  }
  while(i<raw.length){
    const tag=read(),kind=tag%4,n=Math.floor(tag/4);
    if(!kind){i+=n;continue;}
    const d=read(),w=(votes.get(d)||0)+n;votes.set(d,w);
    if(w>score){best=d;score=w;}
    if(kind===2)for(let k=read();k;k--){read();i++;}
  }
  assert(i===raw.length&&best>0);
  return best;
}
function encodeDelta(a,d){
  const b=Buffer.from(a),h=Buffer.alloc(8);
  h.writeUInt32LE(d);h.writeUInt32LE(a.length,4);
  for(let i=d;i<b.length;i++)b[i]^=a[i-d];
  return Buffer.concat([h,z.zstdCompressSync(b,{params:{[C.ZSTD_c_compressionLevel]:9}})]);
}
function decodeDelta(frame){
  const d=frame.readUInt32LE(0),n=frame.readUInt32LE(4);
  assert(d>0&&d<n&&n<=128000000);
  const a=z.zstdDecompressSync(frame.subarray(8),{maxOutputLength:n});
  assert(a.length===n);
  for(let i=d;i<n;i++)a[i]^=a[i-d];
  return a;
}
function trial(file,a){
  const raw=d5.encode(a),packet=split(a,raw);
  const result={file,n:a.length,sha:hash(a),d5:raw?.length??null,split:packet?.length??null};
  if(raw){
    assert(a.equals(d5.decode(raw,a.length)));
    assert(a.equals(restore(packet)));
    const d=distance(raw),delta=encodeDelta(a,d);
    assert(a.equals(decodeDelta(delta)));
    Object.assign(result,{distance:d,delta:delta.length});
  }
  for(const level of [9,19]){
    const params={[C.ZSTD_c_compressionLevel]:level,[C.ZSTD_c_windowLog]:27,[C.ZSTD_c_enableLongDistanceMatching]:1};
    const b=z.zstdCompressSync(a,{params});
    assert(a.equals(z.zstdDecompressSync(b)));
    result['long'+level]=b.length;
  }
  console.log(JSON.stringify({...result,equal:true,node:process.version,zstd:process.versions.zstd}));
}
const [root,...dirs]=process.argv.slice(2);
assert(dirs.length===3);
trial('source-history',Buffer.concat(dirs.flatMap(dir=>['container.cjs','interface.in','NeuroPixel.html'].map(f=>fs.readFileSync(path.join(dir,f))))));
for(const r of fs.readFileSync(path.join(__dirname,'histories.jsonl'),'utf8').trim().split('\n').map(s=>JSON.parse(s))){
  const a=fs.readFileSync(path.join(root,r.file));
  assert.equal(hash(a),r.sha);trial(r.file,a);
}
