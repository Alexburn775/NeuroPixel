'use strict';
// Separate controls for the audit. No modification of NeuroPixel's codecs.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib');
const sha=a=>require('node:crypto').createHash('sha256').update(a).digest('hex');
const root=path.resolve(__dirname,'../..');
const lab=name=>require(path.join(root,'lab',name+'.cjs'));
const read=name=>fs.readFileSync(path.join(root,'lab/stage5',name+'.jsonl'),'utf8').trim().split('\n').map(l=>JSON.parse(l));
const C=z.constants;
const zstd=(level,bits)=>a=>z.zstdCompressSync(a,{params:{
  [C.ZSTD_c_compressionLevel]:level,...(bits?{[C.ZSTD_c_windowLog]:bits}:{})
}});
const codecs=[
  ['zstd-9',zstd(9),z.zstdDecompressSync],
  ['zstd-9-w23',zstd(9,23),z.zstdDecompressSync],
  ['brotli-6',a=>z.brotliCompressSync(a,{params:{[C.BROTLI_PARAM_QUALITY]:6}}),z.brotliDecompressSync],
  ['gzip-6',a=>z.gzipSync(a,{level:6}),z.gunzipSync]
];
const names=process.argv.slice(2);
for(const name of names.length?names:['splice','unique','photos','versions.bin','telemetry']){
  const versions=name==='versions.bin';
  const base=(versions?read('versions05'):read('auto05')).find(x=>x.name===name);
  if(!base)throw Error('Missing 0.5 AUTO baseline for '+name);
  const a=versions?lab('versions')():lab('stage5')(name);
  assert.equal(sha(a),base.sha);
  for(const [codec,encode,decode] of codecs){
    const t=performance.now(),b=encode(a),u=performance.now(),check=decode(b),end=performance.now();
    assert(a.equals(check));
    console.log(JSON.stringify({name,codec,n:a.length,m:b.length,np05AutoStream:base.m,sha:base.sha,
      compressedSha:sha(b),enc:+((u-t)/1000).toFixed(4),dec:+((end-u)/1000).toFixed(4),
      node:process.version,zstd:process.versions.zstd,brotli:process.versions.brotli,zlib:process.versions.zlib,equal:true}));
  }
}
