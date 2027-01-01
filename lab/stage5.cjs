'use strict';
// Reproducible fixtures. Supply separate codec roots for the two releases.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const hash=a=>require('node:crypto').createHash('sha256').update(a).digest('hex');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name));
function fixture(label,root){
  let x=19771;
  function noise(n){
    const a=Buffer.alloc(n);
    for(let i=0;i<n;i++){x^=x<<13;x^=x>>>17;x^=x<<5;a[i]=x&255;}
    return a;
  }
  if(label==='photos')return Buffer.concat([read('lake.png'),read('Demo-PCE-100MB.png')]);
  if(label==='telemetry')return require('../data.cjs')(100000000);
  if(label==='enwik8'){
    const a=fs.readFileSync(path.join(root,'enwik8'));
    assert.equal(hash(a),require('./manifest.json').enwik8.enwik8.sha256);
    return a;
  }
  const a=noise(262147),b=Buffer.from(a),gap=noise(81729);
  for(let i=317;i<b.length;i+=997)b[i]^=91;
  switch(label){
    case 'shift':return Buffer.concat([a,gap,a.subarray(73,-61)]);
    case 'edited':return Buffer.concat([a,gap,b]);
    case 'splice':return Buffer.concat([a,gap,b.subarray(0,60009),noise(139),b.subarray(60009,167381),b.subarray(167442)]);
    case 'unique':return Buffer.concat([a,gap,noise(a.length)]);
    case 'log':return require('../data.cjs')(600000);
    case 'mix04':return require('./stage4.cjs')('mixed');
    default:throw Error('Unknown case: '+label);
  }
}
module.exports=fixture;
if(require.main===module){
  const [code,root,mode,...cases]=process.argv.slice(2);
  if(!cases.length)throw Error('node lab/stage5.cjs CODE CORPORA MODE CASE ...');
  const np=require(path.resolve(code,'container.cjs'));
  for(const name of cases){
    const input=fixture(name,root),start=performance.now();
    const out=np.pack(input,name,null,null,mode),t=performance.now();
    const restored=np.unpack(out),end=performance.now();
    assert(input.equals(restored.data));assert.equal(restored.filename,name);
    const info=np.parse(out);
    console.log(JSON.stringify({name,mode,n:input.length,m:info.bytes.length,total:out.length,codec:info.codec,
      enc:+((t-start)/1000).toFixed(4),dec:+((end-t)/1000).toFixed(4),sha:hash(input),packed:hash(out),
      dedup:restored.dedup,equal:true}));
  }
}
