'use strict';
const tables = require('./tables.json');
const binary = require('./wasm/np2.json');
let compiled;
function np2(input, size, progress) {
  const read = size !== undefined, n = read ? size : input.length;
  if (!read && n < 5) return input;
  if (typeof WebAssembly === 'undefined') throw Error('Для NP2 нужен WebAssembly');
  compiled ||= new WebAssembly.Module(Uint8Array.from(atob(binary), ch=>ch.charCodeAt(0)));
  const env = {report(i){ if(progress) progress(i,n); }};
  const {memory,run,__heap_base} = new WebAssembly.Instance(compiled,{env}).exports;
  const s = Number(__heap_base), l = s + 2*tables.sigmoid.length;
  const start = l + 2*tables.log.length, out = start + input.length;
  memory.grow(Math.max(0, Math.ceil((out+n-memory.buffer.byteLength)/65536)));
  const bytes = new Uint8Array(memory.buffer), view = new DataView(memory.buffer);
  tables.sigmoid.forEach((v,i)=>view.setUint16(s+2*i,v,true));
  tables.log.forEach((v,i)=>view.setInt16(l+2*i,v,true));
  bytes.set(input,start);
  const wrote = run(s,l,start,input.length,out,n,Number(read));
  if (wrote < 0) throw Error('Повреждён поток NP2');
  return !read && !wrote ? input : bytes.slice(out,out+wrote);
}
module.exports=np2;
