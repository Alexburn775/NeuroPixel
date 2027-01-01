'use strict';
// Run separately per corpus. JSONL contains only measurements, no input data.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const np=require('../container.cjs'),manifest=require('./manifest.json');
const [root,group,...requested]=process.argv.slice(2);
const sha=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
function run(file,bytes,method,cover){
  const t=performance.now();
  const packed=np.pack(bytes,file,cover,null,method);
  const a=performance.now(),decoded=np.unpack(packed),b=performance.now();
  assert(bytes.equals(decoded.data));assert.equal(file,decoded.filename);
  const info=np.parse(packed);
  console.log(JSON.stringify({group,file,method,codec:info.codec,n:bytes.length,m:info.bytes.length,
    total:packed.length,enc:+((a-t)/1000).toFixed(3),dec:+((b-a)/1000).toFixed(3),
    sha:sha(bytes),stream:sha(info.bytes),equal:true}));
}
if(group==='telemetry'){
  const bytes=require('../data.cjs')(100000000);
  run('telemetry.log',bytes,'AUTO',fs.readFileSync(path.join(__dirname,'../lake.png')));
}else{
  const methods=requested.length?requested:['AUTO','MAX'];
  for(const [file,meta] of Object.entries(manifest[group])){
    if(process.env.NP_FILE && file!==process.env.NP_FILE)continue;
    const bytes=fs.readFileSync(path.join(root,group==='enwik8'?'':group,file));
    assert.equal(bytes.length,meta.size);assert.equal(sha(bytes),meta.sha256);
    for(const mode of methods)run(file,bytes,mode,null);
  }
}
