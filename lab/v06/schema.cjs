'use strict';
// Trusted local benchmark only. No user-supplied payloads.
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib'),assert=require('node:assert/strict');
const pce=require('../../pce.cjs');
const z9=a=>z.zstdCompressSync(a,{params:{[z.constants.ZSTD_c_compressionLevel]:9}});
function word(v){const b=Buffer.alloc(4);b.writeUInt32LE(v);return b;}
function rows(a){
 const list=[];let i=0;
 while(i<a.length){
  const lf=a.indexOf(10,i),end=lf<0?a.length:lf+1;
  list.push(a.subarray(i,end));i=end;
 }
 return list;
}
function group(a){
 const lines=rows(a),map=new Map(),seq=Buffer.alloc(lines.length);
 lines.forEach((s,i)=>{
  const fields=(s.toString('latin1').match(/\d+(?:\.\d+)?|[^\d]+/g)||[]).length;
  const k=fields>64?0:fields;
  if(!map.has(k))map.set(k,{id:map.size,lines:[]});
  const g=map.get(k);seq[i]=g.id;g.lines.push(s);
 });
 const order=z9(seq);
 const parts=[Buffer.from('GP01'),Buffer.of(map.size),word(order.length),order];
 let used=0;
 for(const g of map.values()){
   const raw=Buffer.concat(g.lines),b=raw.length>256?pce(raw):null;
   if(b)used+=g.lines.length;
   parts.push(Buffer.of(b?1:0),word(raw.length),word((b||raw).length),b||raw);
 }
 return {buf:Buffer.concat(parts),groups:map.size,lines:lines.length,routed:used};
}
function restore(buf){
 assert.equal(buf.toString('latin1',0,4),'GP01');
 const order=z.zstdDecompressSync(buf.subarray(9,9+buf.readUInt32LE(5)));
 let i=9+buf.readUInt32LE(5);const lists=[],cursor=[];
 for(let j=0;j<buf[4];j++){
  const mode=buf[i],n=buf.readUInt32LE(i+1),len=buf.readUInt32LE(i+5);
  i+=9;const data=buf.subarray(i,i+len);i+=len;
  lists.push(rows(mode?Buffer.from(pce(data,n)):data));cursor.push(0);
 }
 assert.equal(i,buf.length);
 const out=[];for(const id of order)out.push(lists[id][cursor[id]++]);
 for(let j=0;j<lists.length;j++)assert.equal(cursor[j],lists[j].length);
 return Buffer.concat(out);
}
function report(name,a){
 const b=pce(a),base=z9(a),{buf,...info}=group(a);
 const gz=z9(buf);assert(a.equals(restore(z.zstdDecompressSync(gz))));
 if(b)assert(a.equals(pce(b,a.length)));
 assert(a.equals(z.zstdDecompressSync(base)));assert(a.equals(restore(buf)));
 console.log(JSON.stringify({name,n:a.length,sha:require('node:crypto').createHash('sha256').update(a).digest('hex'),
  plainPCE:b?.length??null,zstd9:base.length,grouped:buf.length,groupedZstd9:gz.length,...info,equal:true}));
}
module.exports={group,restore};
if(require.main===module){
const src=path.resolve(process.argv[2]);
for(const step of [0,8192,32,2]){
 const lines=Array.from({length:8192},(_,i)=>'event id='+i+' sensor='+i%28+' value='+i%997+'\n');
 if(step)for(let i=step/2;i<8192;i+=step)lines[i]='warning: missing sensor\n';
 report('generated-'+step,Buffer.from(lines.join('')));
}
const dir=path.join(src,'lab');
const names=fs.readdirSync(dir,{recursive:true}).filter(p=>p.endsWith('.jsonl')).map(s=>s.split(path.sep).join('/')).sort();
const data=Buffer.concat(names.map(name=>fs.readFileSync(path.join(dir,name))));
report('lab-jsonl',data);
}
