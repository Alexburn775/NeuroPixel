'use strict';
const assert=require('node:assert/strict'),z=require('node:zlib');
const {decode}=require('./planes.cjs'),{encode}=require('../v06/route.cjs');
const {pack,unpack}=require('./archive.cjs'),fixture=require('../stage5.cjs');
let count=0;
for(const n of [0,1,7,28,257,511,8193,32768,65539]){
  const a=Buffer.from(Array.from({length:n},(_,i)=>(i*i+17*i)%251));
  for(const s of [1,2,3,7,28,64,255,256])for(const mode of [0,1,2]){
    const b=encode(a,s,mode,9);
    assert(a.equals(decode(b,n)));
    assert.throws(()=>decode(b,n+1));
    if(mode){
      for(const [i,x] of [[0,3],[1,0],[11,4]]){
        const bad=Buffer.from(b);bad[i]=x;
        assert.throws(()=>decode(bad,n));
      }
    }
    count++;
  }
}
const kinds=new Set();
for(const a of [Buffer.alloc(0),Buffer.of(1),Buffer.alloc(5000,8),fixture('edited'),fixture('unique'),
  Buffer.from(Array.from({length:500000},(_,i)=>i%2?(i*i*23)>>>10:i>>>3))]){
  for(const mode of ['planes','versions','both']){
    const b=pack(a,mode);
    kinds.add(b[4]);assert(a.equals(unpack(b)));
    assert(b.length<=a.length+17);
    for(const i of [0,4,5,9,13,b.length-1]){
      const bad=Buffer.from(b);bad[i]^=1;
      assert.throws(()=>unpack(bad));
    }
    assert.throws(()=>unpack(b.subarray(0,-1)));
    assert.throws(()=>unpack(Buffer.concat([b,Buffer.of(0)])));
  }
}
assert.deepEqual([...kinds].sort(),[0,1,2,3]);
console.log('PASS',count,'plane inverses and 18 NPL2 round trips across all four modes');
