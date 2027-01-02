'use strict';
// Experimental 0.6.1 ROUTE stream with faster SP01 inverse. Trusted lab inputs only.
const z=require('node:zlib');
const {select,encode}=require('../v06/route.cjs');
const LIMIT=128000000;
function check(ok){if(!ok)throw Error('Invalid plane stream');}
function expand(frame,n){
  const out=z.zstdDecompressSync(frame,{maxOutputLength:Math.max(n,1),
    chunkSize:Math.min(1<<20,Math.max(16384,n+1))});
  check(out.length===n);
  return out;
}
function decode(stream,n){
  check(Number.isSafeInteger(n)&&n>=0&&n<=LIMIT&&stream.length>1&&stream[0]<=2);
  if(!stream[0])return expand(stream.subarray(1),n);
  check(stream.length>11&&stream.toString('latin1',1,5)==='SP01');
  const step=stream.readUInt16LE(5);
  check(step>=1&&step<=256&&stream.length>11+step&&stream.readUInt32LE(7)===n);
  const modes=stream.subarray(11,11+step);
  for(const m of modes)check(m<=3&&(stream[0]===2||m===0));
  const b=expand(stream.subarray(11+step),n),a=Buffer.allocUnsafe(n);
  // One branch per column. Uint8 truncation implements arithmetic modulo 256.
  let t=0;
  for(let j=0;j<step;j++){
    let p=0,delta=0;
    switch(modes[j]){
      case 0:
        for(let i=j;i<n;i+=step)a[i]=b[t++];
        break;
      case 1:
        for(let i=j;i<n;i+=step)a[i]=(p+=b[t++]);
        break;
      case 2:
        for(let i=j;i<n;i+=step)a[i]=(p^=b[t++]);
        break;
      case 3:
        for(let i=j;i<n;i+=step){
          delta=(delta+b[t++])&255;
          a[i]=(p+=delta);
        }
    }
  }
  check(t===n);
  return a;
}
function pack(a,level=9,skipDirect=false){
  check(a.length<=LIMIT);
  const {s,mode}=select(a);
  return skipDirect&&!mode?null:encode(a,s,mode,level);
}
module.exports={pack,decode,LIMIT};
