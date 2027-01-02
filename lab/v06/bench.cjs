'use strict';
// Each (input, mode) series runs in a fresh process. Times exclude file I/O and
// the external byte comparison, but include internal wrapper and CRC costs.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawnSync}=require('node:child_process'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto'),z=require('node:zlib');
const sha=a=>createHash('sha256').update(a).digest('hex');
const root=path.resolve(__dirname,'../..');
function corpus(name){
  if(name==='versions')return require('../versions.cjs')();
  if(name==='limit')return Buffer.alloc(128000000,65);
  if(name==='irregular')return Buffer.from(Array.from({length:8192},(_,i)=>
    i===4096?'warning: missing sensor\n':'event id='+i+' sensor='+i%28+' value='+i%997+'\n').join(''));
  if(name==='telemetry')return require('../../data.cjs')(100000000);
  if(['edited','unique','splice','shift','mix04','photos'].includes(name))return require('../stage5.cjs')(name);
  if(name.startsWith('file=')){
    const p=name.slice(5);
    assert(fs.statSync(p).size<=128000000);
    return fs.readFileSync(p);
  }
  const [g,f]=name==='enwik8'?['enwik8','enwik8']:name.split('/');
  const record=require('../manifest.json')[g][f];
  const a=fs.readFileSync(path.join(process.env.CORPORA||'corpora',name));
  assert.equal(sha(a),record.sha256);return a;
}
function series(name,label){
  const old=label.startsWith('05-'),mode=old?label.slice(3):label;
  if(old&&!process.env.BASELINE)throw Error('Set BASELINE to an exported 0.5 tree');
  const dir=old?path.resolve(process.env.BASELINE):root;
  const np=require(path.join(dir,'container.cjs')),np2=require(path.join(dir,'np2.cjs'));
  const src=corpus(name),file=name==='versions'?'versions.bin':path.basename(name.replace(/^file=/,''));
  const zstd=/^ZSTD-(3|9|19)(-w23|-long)?$/.exec(mode),C=z.constants;
  const route=mode==='ROUTE-9';
  const router=route?require('./route.cjs'):null,planes=route?require('./stride.cjs'):null;
  function routePack(a,trace){
    const t=performance.now(),{s,mode}=router.select(a),mid=performance.now();
    const out=router.encode(a,s,mode,9);
    trace.push({phase:'probe',method:'windows',ms:mid-t},
               {phase:'codec',method:['direct','shuffle','predict'][mode],ms:performance.now()-mid,bytes:out.length});
    return out;
  }
  let opts;
  if(zstd){
    const params={[C.ZSTD_c_compressionLevel]:+zstd[1]};
    if(zstd[2])params[C.ZSTD_c_windowLog]=zstd[2]==='-long'?27:23;
    if(zstd[2]==='-long')params[C.ZSTD_c_enableLongDistanceMatching]=1;
    opts={params};
  }
  const cover=!zstd && name==='versions'?fs.readFileSync(path.join(root,'lake.png')):null;
  const count=Number(process.env.REPEATS||5);
  assert(Number.isInteger(count)&&count>=5&&count<=100);
  const runs=[];
  let stored,total,codec,hash;
  for(let i=0;i<=count;i++){
    if(global.gc)global.gc();
    const trace=[],start=performance.now();
    const packed=route?routePack(src,trace):zstd?z.zstdCompressSync(src,opts):np.pack(src,file,cover,null,mode,trace);
    const mid=performance.now();
    const output=route?(packed[0]?planes.unpack(packed.subarray(1)):z.zstdDecompressSync(packed.subarray(1))):zstd?z.zstdDecompressSync(packed):np.unpack(packed).data;
    const stop=performance.now();
    assert(src.equals(output),'round trip');
    const digest=sha(packed);
    if(!i){
      const info=(route||zstd)?null:np.parse(packed);
      stored=info?info.bytes.length:packed.length;total=packed.length;
      codec=info?info.codec:mode;hash=digest;
    }else{
      assert.equal(digest,hash,'unstable archive');
      const run={pack_ms:mid-start,read_ms:stop-mid};
      if(trace.length)for(const key of ['probe','codec','container'])
        run[key+'_ms']=trace.filter(t=>t.phase===key).reduce((s,t)=>s+t.ms,0);
      runs.push({...run,trace});
    }
  }
  const summary={};
  for(const key of Object.keys(runs[0]).filter(k=>k.endsWith('_ms'))){
    const a=runs.map(r=>r[key]).sort((a,b)=>a-b);
    function q(p){const v=(a.length-1)*p,i=Math.floor(v);return a[i]+(a[Math.ceil(v)]-a[i])*(v-i);}
    summary[key]={median:q(.5),q1:q(.25),q3:q(.75),iqr:q(.75)-q(.25)};
  }
  const memory=process.memoryUsage();
  const result={file:name.startsWith('file=')?file:name,mode:label,codec,n:src.length,sha:sha(src),
    stored,total,hash,format:route?'route':zstd?'zstd':cover?'png':'npa',equal:true,
    node:process.version,zstd:process.versions.zstd,os:os.platform(),arch:os.arch(),cpu:os.cpus()[0].model,
    flags:process.execArgv,peakRSSKiB:process.resourceUsage().maxRSS,externalEnd:memory.external,
    wasm:np2.stats?.()??null,warmup:1,count,summary,runs};
  console.log(JSON.stringify(result,(_,x)=>typeof x==='number'?+x.toFixed(5):x));
}
const args=process.argv.slice(2);
if(args[0]==='--child')series(args[1],args[2]);
else{
  if(!args.length)throw Error('node lab/v06/bench.cjs versions:AUTO,ZSTD-9-w23 edited:AUTO,05-AUTO');
  for(const spec of args){
    const k=spec.lastIndexOf(':');assert(k>0);
    for(const mode of spec.slice(k+1).split(',')){
      const r=spawnSync(process.execPath,['--expose-gc',__filename,'--child',spec.slice(0,k),mode],
        {stdio:'inherit',env:process.env});
      if(r.status!==0)throw r.error||Error('Failed '+spec+' '+r.signal);
    }
  }
}
