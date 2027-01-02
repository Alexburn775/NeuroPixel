'use strict';
// H1. Local research only. Reuse D5's match finder, separate four streams,
// predict replacement bytes by XOR with the exact source at that distance.
const assert=require('node:assert/strict'),z=require('node:zlib');
const np=require('../../container.cjs');
const d5=require('../../dedup.cjs')({...np,match:require('../../match.cjs')});
const compress=b=>z.zstdCompressSync(b,{params:{[z.constants.ZSTD_c_compressionLevel]:9}});
function stream(a){
  let p=0;
  function integer(){
    let x=0;
    for(let k=0;k<=28;k+=7){
      assert(p<a.length);
      const b=a[p++];x+=(b&127)*2**k;
      if(b<128){assert(!k||b!==0);return x;}
    }
    throw Error('varint');
  }
  function take(n){
    assert(n>=0 && p+n<=a.length);
    const b=a.subarray(p,p+n);p+=n;
    return b;
  }
  return {integer,take,get pos(){return p;},get more(){return p<a.length;}};
}
function split(a,raw=d5.encode(a)){
  if(!raw)return null;
  const meta=d5.describe(raw,a.length);assert.equal(meta.backend,'RAW');
  const input=stream(raw.subarray(28)),lit=Buffer.alloc(meta.literal),ops=Buffer.alloc(meta.stream-meta.literal);
  const gaps=Buffer.alloc(3*meta.changes+meta.patches),diff=Buffer.alloc(meta.changes);
  let w=0,l=0,c=0,g=0,r=0;
  function move(dst,i){
    const from=input.pos,x=input.integer(),n=input.pos-from;
    dst.set(raw.subarray(28+from,28+from+n),i);
    return [x,i+n];
  }
  while(input.more){
    let tag,d,k;
    [tag,c]=move(ops,c);
    const len=Math.floor(tag/4),kind=tag%4;
    if(!kind){lit.set(input.take(len),l);l+=len;}
    else{
      [d,c]=move(ops,c);
      if(kind===2){
        [k,c]=move(ops,c);
        let cursor=w;
        while(k--){
          let gap;[gap,g]=move(gaps,g);
          cursor+=gap;diff[r++]=input.take(1)[0]^a[cursor-d];cursor++;
        }
      }
    }
    w+=len;
  }
  assert(w===a.length&&r===meta.changes&&l===meta.literal);
  const header=Buffer.alloc(49),pieces=[header];
  header.write('DS01');header.writeUInt32LE(w,4);header.writeUInt32LE(np.crc(a),8);
  const lanes=[lit,ops.subarray(0,c),gaps.subarray(0,g),diff];
  lanes.forEach((lane,i)=>{
    const start=13+i*9;
    // Do not run a full extra pass over high-entropy literals.
    const dense=i===0&&lane.length>=262144&&np.inspect.dense(np.inspect(lane).sample);
    const trial=dense?lane:compress(lane);
    const use=trial.length<lane.length,stored=use?trial:lane;
    header[start]=Number(use);
    header.writeUInt32LE(lane.length,start+1);header.writeUInt32LE(stored.length,start+5);
    pieces.push(stored);
  });
  return Buffer.concat(pieces);
}
function restore(packet){
  assert(packet.length>=49&&packet.toString('latin1',0,4)==='DS01'&&packet[12]===0);
  const n=packet.readUInt32LE(4);assert(n>0&&n<=128000000);
  let p=49,total=0;
  const channels=[];
  for(let i=0;i<4;i++){
    const q=13+i*9,mode=packet[q],size=packet.readUInt32LE(q+1),len=packet.readUInt32LE(q+5);
    total+=size;
    assert(total<=n&&mode<=1&&(mode?len<size:len===size)&&p+len<=packet.length);
    const b=packet.subarray(p,p+len);p+=len;
    const lane=mode?z.zstdDecompressSync(b,{maxOutputLength:size}):b;
    assert(lane.length===size);channels.push(stream(lane));
  }
  assert(p===packet.length);
  const [lit,ops,gaps,diff]=channels,out=Buffer.alloc(n);
  let w=0;
  while(ops.more){
    const tag=ops.integer(),kind=tag%4,len=Math.floor(tag/4),end=w+len;
    assert(kind<3&&len>0&&end<=n);
    if(!kind){out.set(lit.take(len),w);w=end;continue;}
    const d=ops.integer();assert(d>0&&d<=w&&len>=24&&len<=1048576);
    let count=kind===2?ops.integer():0;
    assert(count<=len&&(kind!==2||count));
    while(count--){
      const next=w+gaps.integer();assert(next<end);
      while(w<next){out[w]=out[w-d];w++;}
      const delta=diff.take(1)[0];assert(delta!==0);
      out[w]=out[w-d]^delta;w++;
    }
    while(w<end){out[w]=out[w-d];w++;}
  }
  assert(w===n&&channels.every(c=>!c.more)&&np.crc(out)===packet.readUInt32LE(8));
  return out;
}
module.exports={split,restore};
if(require.main===module){
  const fixture=require('../stage5.cjs'),crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
  const test=(label,a)=>{
    const raw=d5.encode(a),packet=split(a,raw);
    if(packet){
      assert(a.equals(restore(packet)));
      assert.throws(()=>restore(packet.subarray(0,-1)));
      const broken=Buffer.from(packet);broken[8]^=1;assert.throws(()=>restore(broken));
    }
    const C=z.constants;
    const base=z.zstdCompressSync(a,{params:{[C.ZSTD_c_compressionLevel]:9,[C.ZSTD_c_windowLog]:23}});
    assert(a.equals(z.zstdDecompressSync(base)));
    console.log(JSON.stringify({label,n:a.length,sha:crypto.createHash('sha256').update(a).digest('hex'),
      d5:raw?.length??null,split:packet?.length??null,zstd9w23:base.length,equal:true}));
  };
  for(const name of ['splice','edited','shift','unique','photos'])test(name,fixture(name));
  if(process.argv[2]){
    const files=['container.cjs','interface.in','NeuroPixel.html'];
    const pieces=[];
    for(const dir of process.argv.slice(2))for(const f of files)pieces.push(fs.readFileSync(path.join(dir,f)));
    test('source-history',Buffer.concat(pieces));
  }
  test('versions',require('../versions.cjs')());
}
