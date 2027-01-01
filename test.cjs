'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),z=require('node:zlib');
const random=require('node:crypto').randomBytes;
const np=require('./container.cjs'),n=require('./neural.cjs');
const photo=fs.readFileSync('lake.png');
let total=0;
for(const a of [Buffer.alloc(0),Buffer.from('Привет!🙂'),Buffer.alloc(65536,255),Buffer.from(Array.from({length:256},(_,i)=>i)),Buffer.from('abc def '.repeat(20000)),random(16384),...Array.from({length:20},(_,i)=>random(i*311))]){
  assert.equal(np.crc(a),z.crc32(a));assert(np.same(n(n(a),a.length),a));
  for (const method of ["NP1","NP1-M"]) for (const p of [null,photo]){
    const f=np.pack(a,'Тест.txt',p,null,method),u=np.unpack(f);
    if(u.codec!=='RAW')assert.equal(u.codec,method);
    assert.equal(u.filename,'Тест.txt');assert(np.same(u.data,a));
    assert.throws(()=>np.unpack(f.slice(0,-1)));
    const broken=f.slice(); broken[broken.length-22]^=1;assert.throws(()=>np.unpack(broken));
    if(p)assert.throws(()=>np.wrap(f,Buffer.alloc(20)));
    total++;
  }
}
assert.throws(()=>np.unpack(photo));
console.log('PASS:',total,'round trips + damaged and truncated files');
