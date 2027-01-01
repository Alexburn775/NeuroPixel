const z=require('node:zlib'),fs=require('node:fs'),path=require('node:path');
for(const f of process.argv.slice(2)){
 const a=fs.readFileSync(f);
 for(const [name,compress,decompress] of [
  ['zstd-19',x=>z.zstdCompressSync(x,{params:{[z.constants.ZSTD_c_compressionLevel]:19}}),z.zstdDecompressSync],
  ['brotli-11',x=>z.brotliCompressSync(x,{params:{[z.constants.BROTLI_PARAM_QUALITY]:11}}),z.brotliDecompressSync]]){
  const t=performance.now(),p=compress(a),u=performance.now(),b=decompress(p),v=performance.now();
  if(!a.equals(b))throw Error('mismatch');
  console.log([path.basename(f),a.length,name,p.length,((u-t)/1000).toFixed(4),((v-u)/1000).toFixed(4),'PASS'].join('\t'))
 }
}
