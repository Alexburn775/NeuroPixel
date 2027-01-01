'use strict';
// Twenty deterministic, closely related snapshots in ONE file, no external base.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const hash=a=>require('node:crypto').createHash('sha256').update(a).digest('hex');
function snapshots(){
  const stride=5000000,count=20,data=Buffer.alloc(stride*count);
  let seed=4271;
  for(let i=0;i<stride;i++){
    seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;
    data[i]=seed&255;
  }
  for(let id=1;id<count;id++){
    const start=id*stride;
    data.copyWithin(start,start-stride,start);
    for(let i=id*137;i<stride;i+=4096)data[start+i]^=id;
  }
  return data;
}
module.exports=snapshots;
if(require.main===module){
  const [base,mode,dst]=process.argv.slice(2);
  if(!mode)throw Error('node lab/versions.cjs CODE AUTO|DEDUP [new.png]');
  const np=require(path.resolve(base,'container.cjs')),a=snapshots();
  const cover=fs.readFileSync(path.join(__dirname,'../lake.png'));
  const t=performance.now(),png=np.pack(a,'versions.bin',cover,null,mode),u=performance.now();
  const restored=np.unpack(png),end=performance.now();
  assert.equal(restored.filename,'versions.bin');assert(a.equals(restored.data));
  const info=np.parse(png);
  if(dst)fs.writeFileSync(dst,png,{flag:'wx'});
  console.log(JSON.stringify({name:'versions.bin',mode,n:a.length,m:info.bytes.length,cover:cover.length,
    total:png.length,codec:info.codec,enc:+((u-t)/1000).toFixed(4),dec:+((end-u)/1000).toFixed(4),
    sha:hash(a),packed:hash(png),dedup:restored.dedup,equal:true}));
}
