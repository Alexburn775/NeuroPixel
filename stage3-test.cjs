'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const np=require('./container.cjs'),pce=require('./pce.cjs'),np2=require('./np2.cjs');
const logs=require('./data.cjs');
const photo=fs.readFileSync('lake.png');
const lines=(n,fmt)=>Array.from({length:n},(_,i)=>fmt(i)).join('\n')+'\n';
const fixtures=[
  Buffer.from('\uFEFFtime,id,temperature,site\r\n'+lines(800,i=>[
    1700000000-i, String(i%11).padStart(4,'0'), (i%2?'-':'')+(i%13)+'.010', 'Кран №2 · 🧰\r'].join(','))+'partial\r'),
  Buffer.from(lines(1000,i=>'time='+i+' id='+i%7+' v='+(i%3?4294967295:0)+' code=1.000e-07  ')),
  Buffer.from(lines(4096,i=>'a='+i+' b='+[1,10.05,0.2,0.001][i%4]+' key='+(i*43%191))),
  Buffer.from(lines(400,i=>'fixed text padded sensor reading: '+i+' id=000007\r')),
  Buffer.from(lines(600,i=>'f='+i+' v='+(100000+i*333%19999)/100+' flag='+i%19)+'\xff\xfe','latin1'),
  Buffer.from(lines(1300,i=>'millis='+i+' value='+Math.floor(i*7411%10001)+' repeat='+i%100)),
  logs(1050000)
];
let count=0;
for(const a of fixtures){
  const transformed=pce(a);
  assert(transformed && transformed.length<a.length);
  assert(a.equals(pce(transformed,a.length)));
  for(const image of [null,photo]){
    const f=np.pack(a,'Журнал №1',image,null,'PCE');
    assert.equal(np.parse(f).codec,'PCE');assert(a.equals(np.unpack(f).data));count++;
  }
  for(const b of [transformed.subarray(0,-1),Buffer.concat([transformed,Buffer.of(0)])])
    assert.throws(()=>np.unpack(np.packet(a,b,'bad',true,4)));
  assert.throws(()=>pce(transformed,a.length-1));
}
for(const a of [Buffer.alloc(0),Buffer.from('x'),Buffer.from('word '.repeat(4000)),logs(20000),...fixtures.slice(0,2)]){
  const sizes=[];
  for(const method of ['NP1','NP1-M','NP2','PCE','AUTO','MAX']){
    const b=np.pack(a,'data',null,null,method);
    assert(a.equals(np.unpack(b).data));
    sizes.push(np.parse(b).bytes.length);count++;
  }
  assert.equal(sizes.at(-1),Math.min(...sizes));
}
const sample=Buffer.from('Кодирование и восстановление данных. '.repeat(1000));
const x=np2(sample);assert(x.length<sample.length);assert(sample.equals(np2(x,sample.length)));
for(const b of [x.subarray(0,-1),Buffer.concat([x,Buffer.of(0)])])
  assert.throws(()=>np.unpack(np.packet(sample,b,'bad',true,5)));
for(const id of [3,6,255])assert.throws(()=>np.unpack(np.packet(sample,x,'bad',true,id)));
assert.throws(()=>np.unpack(np.packet(sample,Buffer.alloc(16,255),'bad',true,4)));
assert.equal(np.parse(np.pack(Buffer.from('single row'),'x',null,null,'PCE')).codec,'RAW');
assert.throws(()=>np.pack(sample,'x',null,null,'unknown'));
console.log('PASS:',count,'round trips, schema variants, invalid streams and RAW');
