// Browser reader for trusted NPX2 files. Deflate the metadata only on the writer.
const limit=32000000;
const view=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
const u32=(a,i)=>view(a).getUint32(i);
const same=(a,b)=>a.length===b.length&&a.every((x,i)=>x===b[i]);
const sha=async a=>new Uint8Array(await crypto.subtle.digest('SHA-256',a));
function join(parts){
  const n=parts.reduce((s,p)=>s+p.length,0);
  assert(n<=limit);
  const a=new Uint8Array(n);
  let i=0;
  for(const p of parts){a.set(p,i);i+=p.length;}
  return a;
}
const lut=Uint32Array.from({length:256},(_,c)=>{
  for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);
  return c;
});
function crc(a){
  let x=-1;
  for(const v of a)x=(x>>>8)^lut[(v^x)&255];
  return (~x)>>>0;
}
async function inflate(src,len){
  const stream=new Blob([src]).stream().pipeThrough(new DecompressionStream('deflate'));
  const out=new Uint8Array(len),reader=stream.getReader();
  let n=0;
  while(true){
    const {value,done}=await reader.read();
    if(done)break;
    if(n+value.length>len){await reader.cancel();throw Error('Unexpected size');}
    out.set(value,n);n+=value.length;
  }
  assert(n===len);
  return out;
}
async function readNPX(b){
  assert(b.length<=limit&&same(b.subarray(0,8),[137,80,78,71,13,10,26,10]));
  let meta,cover,count=0;
  const parts=[];
  for(let i=8;i<b.length;){
    const end=i+12+u32(b,i),tag=u32(b,i+4);
    assert(++count<=65536&&end<=b.length&&crc(b.subarray(i+4,end-4))===u32(b,end-4));
    if(i===8)assert(tag===0x49484452&&end===33);
    if(tag===0x49444154)parts.push(b.subarray(i+8,end-4));
    if(tag===0x6e705244){
      assert(!meta&&end===b.length-12);
      meta=b.subarray(i+8,end-4);
      cover=join([b.subarray(0,i),b.subarray(end)]);
    }
    if(tag===0x49454e44||end===b.length)assert(tag===0x49454e44&&end===b.length&&end-i===12);
    i=end;
  }
  assert(parts.length&&meta?.length>=86&&u32(meta,0)===0x4e505832);
  const mode=meta[4],method=meta[5],n=u32(meta,6),pos=u32(meta,10),k=u32(meta,14),r=u32(meta,18);
  assert(mode<=2&&method<=1&&pos<=r&&r<=n&&n<=limit&&k+r<=limit&&!!mode===!!k);
  assert(same(await sha(cover),meta.subarray(54,86)));
  const raw=await inflate(meta.subarray(86),k+r),rest=raw.subarray(k);
  let doc=rest;
  if(mode===0)assert(!method&&pos===0&&n===r);
  if(mode){
    const cut=4+u32(raw,0);
    assert(cut<=k&&(mode===2)===(cut>4));
    if(mode===2){
      const flat=join(parts),prefix=u32(raw,4),total=u32(raw,8),start=12+4*total;
      assert(total&&total<=65536&&start+prefix<=cut&&cut+flat.length+8*total-12<=limit);
      const chunks=[raw.subarray(start,start+prefix)];
      let offset=0;
      for(let j=0;j<total;j++){
        const size=u32(raw,12+4*j);
        assert(offset+size<=flat.length);
        const block=new Uint8Array(size+12),v=view(block);
        v.setUint32(0,size);v.setUint32(4,0x49444154);
        block.set(flat.subarray(offset,offset+size),8);
        v.setUint32(size+8,crc(block.subarray(4,-4)));chunks.push(block);offset+=size;
      }
      assert(offset===flat.length);
      chunks.push(raw.subarray(start+prefix,cut));
      cover=join(chunks);
    }
    assert(method||cut===k);
    const span=method?emit(cover,raw.subarray(cut,k),n-r):cover;
    assert(span.length===n-r);
    doc=join([rest.subarray(0,pos),span,rest.subarray(pos)]);
  }
  const digest=await sha(doc);
  assert(doc.length===n&&same(digest,meta.subarray(22,54)));
  return {doc,mode,hex:Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('')};
}
