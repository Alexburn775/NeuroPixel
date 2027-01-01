'use strict';
// Each file is an independent stream, including the first one (cold start).
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib');
const C=z.constants,hash=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
const codecs={
 NP1:[require('../neural.cjs'),require('../neural.cjs')],
 'NP1-M':[require('../match.cjs'),require('../match.cjs')],
 'deflate-9':[x=>z.deflateSync(x,{level:9}),x=>z.inflateSync(x)]
};
for(const level of [3,9,19]) codecs['zstd-'+level]=[x=>z.zstdCompressSync(x,{params:{[C.ZSTD_c_compressionLevel]:level}}),x=>z.zstdDecompressSync(x)];
for(const level of [6,9,11]) codecs['brotli-'+level]=[x=>z.brotliCompressSync(x,{params:{[C.BROTLI_PARAM_QUALITY]:level}}),x=>z.brotliDecompressSync(x)];
const [selection,...files]=process.argv.slice(2);
if(!files.length) throw Error('node run.cjs NP1,zstd-9 file1 [file2 ...]');
for(const file of files){
 const input=fs.readFileSync(file),sha=hash(input);
 for(const label of selection.split(',')){
 const [encode,decode]=codecs[label];
 const cpu=process.cpuUsage(),start=performance.now(),b=encode(input),t=performance.now(),out=decode(b,input.length),end=performance.now(),elapsed=process.cpuUsage(cpu);
 if(!input.equals(out))throw Error('Byte mismatch '+file+' '+label);
 console.log(JSON.stringify({file:path.basename(file),codec:label,n:input.length,m:b.length,enc:+((t-start)/1000).toFixed(6),dec:+((end-t)/1000).toFixed(6),cpu:(elapsed.system+elapsed.user)/1e6,sha,packed_sha:hash(b),match:true}));
 }
}
