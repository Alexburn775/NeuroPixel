'use strict';
// Independent reader of the trusted NPX2 test fixtures. No ZIP parser required.
const z=require('node:zlib'),assert=require('node:assert/strict'),fs=require('node:fs');
const sha=a=>require('node:crypto').createHash('sha256').update(a).digest();
const LIMIT=32000000;
function record(bytes){
  const b=Buffer.alloc(12+bytes.length);
  b.writeUInt32BE(bytes.length);b.write('IDAT',4);b.set(bytes,8);
  b.writeUInt32BE(z.crc32(b.subarray(4,-4)),b.length-4);return b;
}
function restore(b){
  assert(b.length<=LIMIT&&b.subarray(0,8).toString('hex')==='89504e470d0a1a0a');
  const chunks=[];
  let i=8,frame,photo;
  while(i<b.length){
    const tag=b.toString('latin1',i+4,i+8),end=i+12+b.readUInt32BE(i);
    assert(end<=b.length&&z.crc32(b.subarray(i+4,end-4))===b.readUInt32BE(end-4));
    if(i===8)assert(tag==='IHDR'&&end===33);
    if(tag==='IDAT')chunks.push(b.subarray(i+8,end-4));
    if(tag==='npRD'){
      assert(!frame&&end===b.length-12);
      frame=b.subarray(i+8,end-4);
      photo=Buffer.concat([b.subarray(0,i),b.subarray(end)]);
    }
    if(tag==='IEND'||end===b.length)assert(tag==='IEND'&&end===b.length&&i===end-12);
    i=end;
  }
  assert(chunks.length&&frame?.length>=86&&frame.toString('latin1',0,4)==='NPX2');
  const mode=frame[4],method=frame[5],n=frame.readUInt32BE(6),pos=frame.readUInt32BE(10);
  const k=frame.readUInt32BE(14),r=frame.readUInt32BE(18);
  assert(sha(photo).equals(frame.subarray(54,86))&&mode<=2&&method<=1);
  assert(pos<=r&&r<=n&&n<=LIMIT&&k+r<=LIMIT&&!!mode===!!k);
  const compressed=frame.subarray(86);
  const {buffer:raw,engine}=z.inflateSync(compressed,{info:true,maxOutputLength:Math.max(1,k+r)});
  assert(raw.length===k+r&&engine.bytesWritten===compressed.length);
  const rest=raw.subarray(k);
  let result=rest;
  if(mode===0)assert(!method&&!pos&&n===r);
  const cut=mode?4+raw.readUInt32BE(0):0;
  assert(cut<=k&&(mode===2)===(cut>4));
  if(mode===2){
    const data=Buffer.concat(chunks),prefix=raw.readUInt32BE(4),count=raw.readUInt32BE(8);
    const start=12+4*count;
    assert(count&&count<=65536&&start+prefix<=cut&&cut+data.length+8*count-12<=LIMIT);
    const items=[raw.subarray(start,start+prefix)];
    let offset=0;
    for(let j=0;j<count;j++){
      const len=raw.readUInt32BE(12+4*j);
      assert(offset+len<=data.length);
      items.push(record(data.subarray(offset,offset+len)));offset+=len;
    }
    assert(offset===data.length);items.push(raw.subarray(start+prefix,cut));
    photo=Buffer.concat(items);
  }
  if(mode){
    assert(method||cut===k);
    const part=method?require('./emit.cjs')(photo,raw.subarray(cut,k),n-r):photo;
    assert(part.length+r===n);
    result=Buffer.concat([rest.subarray(0,pos),part,rest.subarray(pos)]);
  }
  assert(result.length===n&&sha(result).equals(frame.subarray(22,54)));
  return result;
}
module.exports=restore;
if(require.main===module){
  const [src,dst]=process.argv.slice(2);
  assert(fs.statSync(src).size<=LIMIT);
  const doc=restore(fs.readFileSync(src));
  if(dst)fs.writeFileSync(dst,doc,{flag:'wx'});
  console.log(sha(doc).toString('hex'));
}
