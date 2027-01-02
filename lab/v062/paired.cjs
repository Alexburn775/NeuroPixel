'use strict';
// Same stream, same process, all six orders. Time only the inverse including Zstd.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawnSync}=require('node:child_process'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto'),z=require('node:zlib');
const sha=a=>createHash('sha256').update(a).digest('hex');
const {pack,decode}=require('./planes.cjs');
const old=require('../v06/stride.cjs');
const {encode}=require('../v06/route.cjs');
const manifest=require('../manifest.json');
const orders=['ABC','BCA','CAB','CBA','ACB','BAC'];
function summary(values){
  const a=values.slice().sort((x,y)=>x-y);
  function q(p){const v=(a.length-1)*p,i=Math.floor(v);return a[i]+(a[Math.ceil(v)]-a[i])*(v-i);}
  return {median:q(.5),q1:q(.25),q3:q(.75),iqr:q(.75)-q(.25)};
}
function one(root,file){
  const a=fs.readFileSync(path.join(root,file)),[g,f]=file.split('/');
  const expected=manifest[g]?.[f||g]?.sha256 ?? fs.readFileSync(path.join(__dirname,'fresh.jsonl'),'utf8').trim().split('\n').map(line=>JSON.parse(line)).find(r=>r.file===file)?.sha;
  assert.equal(sha(a),expected);
  const stream=pack(a),base=encode(a,1,0,9).subarray(1),n=a.length;
  const methods={
    A:()=>stream[0]?old.unpack(stream.subarray(1)):z.zstdDecompressSync(stream.subarray(1)),
    B:()=>decode(stream,n),
    C:()=>z.zstdDecompressSync(base)
  };
  const measure=k=>{
    global.gc();
    const begin=performance.now(),out=methods[k](),ms=performance.now()-begin;
    assert(a.equals(out));return ms;
  };
  for(const k of 'ABCCBA'.repeat(3))measure(k);
  const trials=[...orders,...orders.slice().reverse()].map(order=>Object.fromEntries([...order].map(k=>[k,measure(k)])));
  const ms=Object.fromEntries(Object.keys(methods).map(k=>[k,summary(trials.map(t=>t[k]))]));
  const ratio=summary(trials.map(t=>t.A/t.B));
  console.log(JSON.stringify({file,n,sha:sha(a),stored:stream.length,stream:sha(stream),base:base.length,
    mode:stream[0],step:stream[0]?stream.readUInt16LE(5):0,ms,ratio,trials,
    peakRSSKiB:process.resourceUsage().maxRSS,node:process.version,zstd:process.versions.zstd,
    cpu:os.cpus()[0].model,os:os.platform(),flags:process.execArgv,equal:true}));
}
const [root,...files]=process.argv.slice(2);
if(root==='--child')one(...files);
else {
  assert(root&&files.length);
  for(const file of files){
    const r=spawnSync(process.execPath,['--expose-gc',__filename,'--child',root,file],{stdio:'inherit'});
    assert.equal(r.status,0);
  }
}
