'use strict';
const tables = require('./tables.json');
const binary = require('./wasm/np2.json');
let compiled, spare, peak=0, created=0;
function newSlot(){
  compiled ||= new WebAssembly.Module(Uint8Array.from(atob(binary), ch=>ch.charCodeAt(0)));
  const slot={callback:null};
  const env={report(i){if(slot.callback)slot.callback(i,slot.length);}};
  slot.api=new WebAssembly.Instance(compiled,{env}).exports;
  created++;
  return slot;
}
function np2(input,size,progress){
  const read=size!==undefined,n=read?size:input.length;
  if(!Number.isSafeInteger(n)||n<0||n>128000000||input.length>256000016)
    throw Error('Размер NP2 вне допустимых пределов');
  if(!read && n<5)return input;
  if(typeof WebAssembly==='undefined')throw Error('Для NP2 нужен WebAssembly');
  // Take the instance out of the pool before any user callback can re-enter.
  const reuse=!!spare,slot=spare||newSlot();
  spare=null;
  const {memory,run,__heap_base}=slot.api;
  const s=Number(__heap_base),l=s+2*tables.sigmoid.length;
  const start=l+2*tables.log.length,out=start+input.length;
  const pages=Math.ceil((out+n-memory.buffer.byteLength)/65536);
  try{
    if(pages>0)memory.grow(pages);
  }catch{throw Error('Недостаточно памяти для NP2');}
  const bytes=new Uint8Array(memory.buffer),view=new DataView(memory.buffer);
  peak=Math.max(peak,bytes.length);
  // This module has only zero-initialized mutable model arrays below heap_base.
  // Discard all previous counts, positions and weights between streams.
  if(reuse)bytes.fill(0,0,s);
  tables.sigmoid.forEach((v,i)=>view.setUint16(s+2*i,v,true));
  tables.log.forEach((v,i)=>view.setInt16(l+2*i,v,true));
  bytes.set(input,start);
  slot.callback=progress;slot.length=n;
  // Do not cache a trapped instance or one interrupted in an imported callback.
  const wrote=run(s,l,start,input.length,out,n,Number(read));
  slot.callback=null;
  if(wrote<0)throw Error('Повреждён поток NP2');
  const result=!read&&!wrote?input:bytes.slice(out,out+wrote);
  if(bytes.length<=96*1024*1024){
    bytes.fill(0,start,out+n);
    spare=slot;
  }
  return result;
}
np2.stats=()=>({created,peakBytes:peak,cachedBytes:spare?.api.memory.buffer.byteLength||0});
np2.release=()=>{spare=null;};
module.exports=np2;
