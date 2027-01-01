'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const np=require('./container.cjs'),dictionary=require('./dictionary.cjs');
const build=require('./lab/stage4.cjs');
const mix=require('./mix.cjs')({...np,dictionary});
const cover=fs.readFileSync('lake.png');
let seed=12345678,transforms=0;
function random(n){
  const a=Buffer.alloc(n);
  for(let i=0;i<n;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;a[i]=seed>>>24;}
  return a;
}
for(const width of [1,2,4])for(let n=0;n<75;n++){
  const a=random(n),b=mix.delta(a,width,false);
  assert(a.equals(mix.delta(b,width,true)));transforms++;
}
const vocab=Array.from({length:1400},(_,i)=>'word'+String.fromCharCode(65+i%26,65+Math.floor(i/26)%26,65+Math.floor(i/676)));
const source=Buffer.from((vocab.join(' ')+' Привет мир!\n').repeat(6));
const text=Buffer.concat([source,Buffer.from([128,255,255,0,254,5])]);
const mapped=dictionary(text);
assert(mapped && mapped.length<text.length);assert(text.equals(dictionary(mapped,text.length)));
for(const broken of [mapped.subarray(0,-1),Buffer.from([0,1,3,97,98,99,223]),Buffer.from([0,1,3,97,98,99,255])]){
  assert.throws(()=>dictionary(broken,text.length));
}
const input=build('mixed');
const packed=np.pack(input,'пример',null,null,'MIX');
const info=np.parse(packed),parts=np.segments(info);
assert.equal(info.codec,'MIX');assert(input.equals(np.unpack(packed).data));
assert.equal(parts.length,4);assert.equal(parts[3].method,'REF #2');
assert.equal(parts.reduce((s,p)=>s+p.stored,4+14*parts.length),info.bytes.length);
const png=np.wrap(cover,packed);assert(input.equals(np.unpack(png).data));
assert.deepEqual(np.segments(np.parse(png)),parts);
const shorts=Buffer.from('abc 123!'.repeat(1400));
assert(shorts.equals(np.unpack(np.pack(shorts,'Тест',null,null,'MIX')).data));
// Rebuild outer CRC to exercise inner validation, not just the envelope.
let invalid=0;
function reject(data){
  assert.throws(()=>np.unpack(np.packet(input,data,'bad',true,6)));invalid++;
}
for(const change of [
  b=>b[0]^=1,b=>b.writeUInt16BE(0,2),b=>b.writeUInt16BE(129,2),
  b=>b[4]=7,b=>b[5]=6,b=>b.writeUInt32BE(0xffffffff,6),
  b=>b.writeUInt32BE(0xffffffff,10),b=>b.writeUInt32BE(0xffffffff,14),
  b=>b[4+3*14+1]=1,b=>b.writeUInt32BE(3,4+3*14+6),
  b=>b.writeUInt32BE(0,4+3*14+6),b=>b.writeUInt32BE(1,4+3*14+10),
  b=>b[4+14*parts.length+parts[0].stored+23]^=1
]){
  const b=Buffer.from(info.bytes);change(b);reject(b);
}
reject(info.bytes.subarray(0,-1));reject(Buffer.concat([info.bytes,Buffer.of(1)]));
for(const n of [0,1,255,256,512,65535,65536,65537,131071]){
  const a=random(n),z=np.pack(a,'rnd',null,null,'MIX');
  assert(a.equals(np.unpack(z).data));assert(np.parse(z).bytes.length<=a.length);
}
assert.equal(np.parse(np.pack(build('noise'),'noise',null,null,'MIX')).codec,'RAW');
const noWasm=globalThis.WebAssembly;
try{
  globalThis.WebAssembly=undefined;
  const z=np.pack(shorts,'portable',null,null,'MIX');
  assert(shorts.equals(np.unpack(z).data));
}finally{globalThis.WebAssembly=noWasm;}
console.log('PASS MIX: '+transforms+' delta inverses, '+invalid+' damaged streams, dictionary, REF, PNG, RAW and no WebAssembly');
