'use strict';
// Research only. Select the transform using three small independent windows.
// Read the reference sizes only after decoding the actual candidate.
const {detect,plane,unpack}=require('./stride.cjs');
const z=require('node:zlib'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
function encode(a,s,mode,level){
  const {h,b}=mode?plane(a,s,mode===2):{h:Buffer.alloc(0),b:a};
  const frame=z.zstdCompressSync(b,{params:{[z.constants.ZSTD_c_compressionLevel]:level}});
  return Buffer.concat([Buffer.of(mode),h,frame]);
}
function select(a){
  const s=detect(a),len=Math.min(65536,a.length),sizes=[0,0,0];
  for(const start of new Set([0,Math.floor((a.length-len)/2),a.length-len])){
    const pos=start-start%s,sample=a.subarray(pos,pos+len);
    for(let m=0;m<3;m++)sizes[m]+=encode(sample,s,m,3).length;
  }
  const i=sizes[1]<sizes[2]?1:2;
  return {s,sizes,mode:sizes[i]<0.98*sizes[0]?i:0};
}
module.exports={select,encode};
if(require.main===module)for(const line of fs.readFileSync(path.join(__dirname,'stride.jsonl'),'utf8').trim().split('\n')){
  const r=JSON.parse(line),a=fs.readFileSync(path.join(process.argv[2],r.file));
  assert.equal(require('node:crypto').createHash('sha256').update(a).digest('hex'),r.sha256);
  const t=performance.now(),opt=select(a),select_ms=performance.now()-t;
  const stream=encode(a,opt.s,opt.mode,r.level);
  const start=performance.now();
  const copy=stream[0]?unpack(stream.subarray(1)):z.zstdDecompressSync(stream.subarray(1));
  const read_ms=performance.now()-start;
  assert(copy.equals(a));
  const results=[r.base,r.shuffle,r.predict];
  assert.equal(stream.length,results[opt.mode]+1);
  console.log(JSON.stringify({file:r.file,...opt,base:r.base,bytes:stream.length,
    best:1+Math.min(...results),select_ms,read_ms,equal:true}));
}
