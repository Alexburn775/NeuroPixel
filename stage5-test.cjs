'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const np=require('./container.cjs'),fixture=require('./lab/stage5.cjs');
const match=require('./match.cjs'),dedup=require('./dedup.cjs')({...np,match});
let state=7,rounds=0,bad=0;
function random(n){
  const a=Buffer.alloc(n);
  for(let i=0;i<n;i++){state=(Math.imul(state,1664525)+1013904223)>>>0;a[i]=state>>>24;}
  return a;
}
function test(a){
  const archive=np.pack(a,'data',null,null,'DEDUP');
  const info=np.parse(archive),u=np.unpack(archive);
  assert(a.equals(u.data));assert(info.bytes.length<=a.length);
  assert(['RAW','DEDUP'].includes(u.codec));
  if(info.dedup){
    const d=info.dedup;
    assert.equal(d.literal+d.exact+d.patched,a.length);
    assert.deepEqual(d,u.dedup);
  }
  rounds++;
  return u.dedup;
}
for(const n of [0,1,7,23,24,28,29,53,64,127,128,255,256,16383,16384,65536,1048576,1048653,2100000]){
  test(Buffer.alloc(n,255));test(random(n));
}
for(let i=0;i<200;i++){
  const n=55+((i*179)%5900),prefix=random(n),changed=Buffer.from(prefix);
  const step=1+i%99;
  for(let p=17;p<n;p+=step)changed[p]^=37;
  const a=Buffer.concat([random(i%31),prefix,random(i%71),changed.subarray(0,n>>1),
    random(i%9),changed.subarray((n>>1)+i%5),prefix,random(21)]);
  test(a.subarray(i%13));
}
const repeated=Buffer.alloc(50000,77);
for(let i=64;i<repeated.length;i+=127)repeated[i]=61;
assert(test(repeated).changes>0);
assert(test(fixture('shift')).exact>260000);
assert.equal(test(fixture('edited')).changes,263);
const src=fixture('splice'),demo=fs.readFileSync('Demo-DEDUP.npa');
assert.deepEqual(Buffer.from(np.pack(src,'splice',null,null,'DEDUP')),demo);
const info=np.parse(demo);
assert.equal(info.dedup.changes,263);assert.equal(info.dedup.patches,3);
assert(src.equals(np.unpack(np.wrap(fs.readFileSync('lake.png'),demo)).data));
assert(!test(fixture('unique')));
assert.equal(np.parse(np.pack(random(1024),'x',null,null,'DEDUP')).codec,'RAW');
// Regression for overlap, embedded NULs, mixed scripts and one-bit mutations.
const note=Buffer.from('Копия №5 🧰\0日本語\r\n'.repeat(500));
assert(test(note).copies>0);
const few=Buffer.from(Array.from({length:30000},()=>random(1)[0]&15));
const multi=Buffer.concat([few,few]);
const coded=dedup.encode(multi,null,multi.length);
assert.equal(dedup.describe(coded,multi.length).backend,'NP1-M');
assert(multi.equals(dedup.decode(coded,multi.length)));
// Wrap deliberately malformed streams with valid outer CRCs.
function reject(bytes,a=src){
  assert.throws(()=>np.unpack(np.packet(a,bytes,'bad',true,7)));
  bad++;
}
for(const pos of [0,1,2,3,7,11,15,19,23,27,28,29,30,31,100,info.bytes.length-1]){
  const corrupt=Buffer.from(info.bytes);corrupt[pos]^=255;reject(corrupt);
}
reject(info.bytes.subarray(0,-1));
reject(Buffer.concat([info.bytes,Buffer.of(0)]));
const short=Buffer.alloc(128,97);
const run=Buffer.from(dedup.encode(short));
// One literal followed by an overlapping reference, distance 1.
assert.deepEqual([...run.subarray(28)],[4,97,253,3,1]);
for(const [pos,value] of [[28,0],[28,3],[30,255],[31,0],[32,0],[32,2]]){
  const f=Buffer.from(run);f[pos]=value;reject(f,short);
}
const long=Buffer.from(run);long.fill(255,28);reject(long,short);
const wrong=Buffer.from(coded);wrong[wrong.length-1]^=1;reject(wrong,multi);
for(const mode of ['AUTO','MAX']){
  const bytes=np.pack(random(64),'small',null,null,mode);
  assert.equal(np.unpack(bytes).data.length,64);
}
console.log('PASS:',rounds,'DEDUP round trips,',bad,'invalid streams, demo, PNG, overlaps, NP1-M');
