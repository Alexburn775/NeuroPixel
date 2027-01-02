'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const np=require('./container.cjs'),np2=require('./np2.cjs'),fixture=require('./lab/stage5.cjs');
const photo=fs.readFileSync('lake.png');
const pce=require("./pce.cjs");
let count=0;
for(const n of [256,257,258,512,8191,16384]){
 for(const suffix of ['\n\n\n','\n\n\nx','\n\n\nxy','\n\n\nxyz']){
  const a=Buffer.from('A'.repeat(n-suffix.length)+suffix);
  assert.equal(pce(a),null);
  const ba=np.pack(a,'t',null,null,'PCE');
  assert.equal(np.parse(ba).codec,'RAW');assert(a.equals(np.unpack(ba).data));count++;
 }
}
const a=Buffer.from('A'.repeat(254)+'\n\n\n');
for(const mode of ['MAX','MIX','AUTO']){
 const arch=np.pack(a,'t',null,null,mode);
 assert(a.equals(np.unpack(arch).data)); count++;
}
console.log('PASS',count,'header cases');
const existing=np.wrap(photo,np.pack(a,'t',null,null,'PCE'));
for(const [name,image] of [['',null],['🙂'.repeat(257),null],['t',Buffer.alloc(10)],['t',existing]]){
  let called=false;
  assert.throws(()=>np.pack(a,name,image,()=>{called=true;},'MAX'));
  assert(!called);
}
const okName='🙂'.repeat(256);
assert.equal(np.unpack(np.pack(a,okName,null,null,'PCE')).filename,okName);
for(const n of [98305,98311,500002,500007,500008]){
  const v=Buffer.alloc(n);
  for(let i=0;i<n;i++)v[i]=i%8;
  const {sample}=np.inspect(v);
  for(let i=0;i<sample.length;i++)assert.equal(sample[i],i%8);
}
for(const label of ['unique','splice','edited','shift']){
  const trace=[],input=fixture(label);
  const out=np.pack(input,label,null,null,'AUTO',trace);
  assert(input.equals(np.unpack(out).data));
  assert.equal(np.parse(out).codec,label==='unique'?'RAW':'DEDUP');
  assert.deepEqual(trace.filter(r=>r.phase==='codec').map(r=>r.method),['DEDUP']);
}
const orig=Array.from({length:8192},(_,i)=>'event id='+i+' sensor='+i%28+' value='+i%997+'\n');
for(const idx of [0,1,16,4096,8190,8191]){
  const rows=orig.slice();rows[idx]='warning: missing sensor\n';
  const input=Buffer.from(rows.join('')),code=pce(input);
  assert(code && code.length<input.length/4);
  assert(input.equals(pce(code,input.length)));
}
const input=Buffer.from('Привет, мир. / Test.\n'.repeat(500));
np2.release();
const before=np2.stats().created,first=np2(input);
np2(Buffer.alloc(11111,21));
assert.deepEqual(np2(input),first);
assert(input.equals(np2(first,input.length)));
assert.equal(np2.stats().created,before+1);
assert.throws(()=>np2(input,undefined,()=>{throw Error('interrupt');}),/interrupt/);
assert.deepEqual(np2(input),first);
let nested=false;
assert.deepEqual(np2(input,undefined,()=>{
  nested=true;assert(input.equals(np2(first,input.length)));
}),first);
assert(nested);
np2.release();assert.equal(np2.stats().cachedBytes,0);
const tables=require('./tables.json');
assert(tables.sigmoid.every((x,i)=>x===Math.round(32768/(1+Math.exp(-(i-768)/64)))));
assert(tables.log.every((x,i)=>x===Math.round(64*Math.log(i+0.25))));
console.log('PASS early validation, alignment, AUTO, PCE, NP2 reuse and tables');
if(process.argv[2]){
  const legacy=require(path.resolve(process.argv[2],'container.cjs'));
  let tests=0;
  for(const [mode,data] of [
    ['NP1',input],['NP1-M',input],['NP2',input],['PCE',Buffer.from(orig.join(''))],
    ['DEDUP',fixture('splice')],['MIX',fixture('mix04')],['AUTO',fixture('unique')],
    ['PCE',Buffer.from(orig.map((s,i)=>i===4096?'warning\n':s).join(''))]
  ]){
    for(const [sender,reader] of [[np,legacy],[legacy,np]]){
      const packet=sender.pack(data,'пример.txt',null,null,mode);
      for(const doc of [packet,sender.wrap(photo,packet)]){
        const result=reader.unpack(doc);
        assert.equal(result.filename,'пример.txt');assert(data.equals(result.data));tests++;
      }
    }
  }
  console.log('PASS 0.5 compatibility across both directions:',tests);
}
