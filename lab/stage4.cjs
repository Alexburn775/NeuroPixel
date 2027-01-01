'use strict';
// Same source files and options for baseline and candidate. No network access.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const hash=a=>require('node:crypto').createHash('sha256').update(a).digest('hex');
const logs=require('../data.cjs'),manifest=require('./manifest.json');
const unit=65536;
function build(label){
  let seed=127;
  function next(){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return seed>>>0;}
  const noise=Buffer.alloc(3*unit),counter=Buffer.alloc(4*unit);
  for(let i=0;i<noise.length;i++)noise[i]=next()&255;
  let value=12345678;
  for(let i=0;i<counter.length;i+=4){
    value+=2000+(next()%11);
    counter.writeUInt32LE(value,i);
  }
  switch(label){
    case 'mixed':return Buffer.concat([logs(4*unit),noise,counter,noise]);
    case 'unique':return Buffer.concat([logs(4*unit+739),noise,counter]);
    case 'counter':return counter;
    case 'noise':return noise;
    case 'telemetry':return logs(100000000);
    default:throw Error(label);
  }
}
module.exports=build;
if(require.main===module){
  const [base,root,group,...requested]=process.argv.slice(2);
  if(!group)throw Error('node lab/stage4.cjs PATH_TO_CODE PATH_TO_DATA GROUP [AUTO MAX ...]');
  const archive=require(path.resolve(base,'container.cjs'));
  const cover=fs.readFileSync(path.join(__dirname,'../lake.png'));
  const cases=group==='mixed'?['mixed','unique','counter','noise']:
    group==='telemetry'?['telemetry']:Object.keys(manifest[group]);
  for(const name of cases){
    if(process.env.NP_FILE && process.env.NP_FILE!==name)continue;
    const synthetic=group==='mixed'||group==='telemetry';
    const a=synthetic?build(name):fs.readFileSync(path.join(root,group==='enwik8'?'':group,name));
    if(!synthetic)assert.equal(hash(a),manifest[group][name].sha256);
    for(const mode of requested.length?requested:['AUTO','MAX']){
      const start=performance.now(),png=name==='telemetry';
      const out=archive.pack(a,png?'telemetry.log':name,png?cover:null,null,mode);
      const encoded=performance.now(),decoded=archive.unpack(out),end=performance.now();
      assert(a.equals(decoded.data));assert.equal(decoded.filename,png?'telemetry.log':name);
      const info=archive.parse(out);
      console.log(JSON.stringify({group,name,mode,codec:info.codec,n:a.length,m:info.bytes.length,
        total:out.length,enc:+((encoded-start)/1000).toFixed(3),dec:+((end-encoded)/1000).toFixed(3),
        sha:hash(a),stream:hash(info.bytes),segments:decoded.segments,equal:true}));
    }
  }
}
