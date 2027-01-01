'use strict';
// Run separately from the interactive tool. Arguments are files to test.
const fs=require('node:fs'),z=require('node:zlib'),path=require('node:path');
const nn=require('./neural.cjs'),C=z.constants;
const tests=[
 ['zstd-9',x=>z.zstdCompressSync(x,{params:{[C.ZSTD_c_compressionLevel]:9}}),x=>z.zstdDecompressSync(x)],
 ['brotli-6',x=>z.brotliCompressSync(x,{params:{[C.BROTLI_PARAM_QUALITY]:6}}),x=>z.brotliDecompressSync(x)],
 ['deflate-9',x=>z.deflateSync(x,{level:9}),x=>z.inflateSync(x)],
 ['NP1',x=>nn(x),nn]];
for(const f of process.argv.slice(2)){
 const data=fs.readFileSync(f);
 for(const [name,encode,decode] of tests){
   if(process.env.SKIP_NP && name==='NP1')continue;
   const start=performance.now(),payload=encode(data),middle=performance.now(),check=decode(payload,data.length),end=performance.now();
   if(!data.equals(check))throw Error('Round trip failed');
   console.log([path.basename(f),data.length,name,payload.length,((middle-start)/1e3).toFixed(4),((end-middle)/1e3).toFixed(4),'PASS'].join('\t'));
 }
}
