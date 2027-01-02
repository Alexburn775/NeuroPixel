'use strict';
// Experimental file utility. Read only trusted local trials. Does not write NPA1.
const fs=require('node:fs'),z=require('node:zlib'),assert=require('node:assert/strict');
const planes=require('./planes.cjs'),{split,restore}=require('../v06/split.cjs');
const {LIMIT}=planes,HEADER=17;
const labels=['RAW','ZSTD','PLANES','SPLIT'];
function unpack(b){
  assert(b.length>=HEADER&&b.length<=LIMIT+HEADER&&b.toString('latin1',0,4)==='NPL2');
  const n=b.readUInt32LE(5),kind=b[4],body=b.subarray(HEADER);
  assert(kind<labels.length&&n<=LIMIT&&(kind?body.length<n:body.length===n));
  assert.equal(z.crc32(body,z.crc32(b.subarray(0,13))),b.readUInt32LE(13));
  let a;
  if(kind===0)a=body;
  if(kind===1)a=z.zstdDecompressSync(body,{maxOutputLength:n});
  if(kind===2)a=planes.decode(body,n);
  if(kind===3){
    assert(body.length>=49&&body.readUInt32LE(4)===n);
    a=restore(body);
  }
  assert(a.length===n&&z.crc32(a)===b.readUInt32LE(9));
  return a;
}
function pack(a,profile='planes'){
  assert(a.length<=LIMIT&&['planes','versions','both'].includes(profile));
  let best=a,kind=0;
  function consider(index,b){
    if(b&&b.length<best.length){best=b;kind=index;}
  }
  const C=z.constants,params={[C.ZSTD_c_compressionLevel]:9};
  if(profile!=='planes'){
    params[C.ZSTD_c_windowLog]=27;
    params[C.ZSTD_c_enableLongDistanceMatching]=1;
  }
  consider(1,z.zstdCompressSync(a,{params}));
  if(profile!=='versions'&&a.length>=256){
    consider(2,planes.pack(a,9,true));
  }
  if(profile!=='planes')consider(3,split(a));
  const h=Buffer.alloc(HEADER);
  h.write('NPL2');h[4]=kind;h.writeUInt32LE(a.length,5);h.writeUInt32LE(z.crc32(a),9);
  h.writeUInt32LE(z.crc32(best,z.crc32(h.subarray(0,13))),13);
  return Buffer.concat([h,best]);
}
module.exports={pack,unpack};
if(require.main===module){
  try{
    const [op,src,dst,...extra]=process.argv.slice(2);
    if(!['planes','versions','both','unpack'].includes(op)||!src||!dst||extra.length)
      throw Error('node lab/v062/archive.cjs planes|versions|both|unpack INPUT NEW_OUTPUT');
    const stat=fs.statSync(src);
    assert(stat.isFile()&&stat.size<=LIMIT+(op==='unpack'?HEADER:0));
    const a=fs.readFileSync(src),read=op==='unpack';
    const b=read?unpack(a):pack(a,op);
    if(!read)assert(a.equals(unpack(b)));
    fs.writeFileSync(dst,b,{flag:'wx'});
    console.log(JSON.stringify({profile:op,method:labels[(read?a:b)[4]],input:a.length,output:b.length}));
  }catch(e){console.error(e.message);process.exitCode=1;}
}
