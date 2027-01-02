'use strict';
// Lab-only byte-plane shuffle. Format: magic, stride u16, original size u32,
// one prediction byte per column, one zstd frame for all residuals.
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib'),assert=require('node:assert/strict');
const hash=a=>require('node:crypto').createHash('sha256').update(a).digest('hex');
function detect(a){
  const max=Math.min(256,Math.floor(a.length/2)),n=Math.min(8192,a.length-max);
  let mx=-1,best=1;
  const scores=new Uint32Array(257);
  for(let i=0;i<n;i++){
    const j=Math.floor(i*(a.length-max)/n);
    for(let d=1;d<=max;d++)scores[d]+=a[j]===a[j+d];
  }
  for(let d=1;d<=max;d++)if(scores[d]>mx){best=d;mx=scores[d];}
  return best;
}
function predict(a,j,s){
  const h=new Uint32Array(1024);
  const step=Math.max(1,Math.floor(a.length/(s*16384)));
  for(let k=j+2*s;k<a.length;k+=step*s){
    const x=a[k],p=a[k-s],q=a[k-2*s];
    h[x]++;h[256+((x-p)&255)]++;h[512+(x^p)]++;h[768+((x-2*p+q)&255)]++;
  }
  let best=0,mx=-1;
  for(let m=0;m<4;m++){
    let score=0;
    for(const n of h.subarray(256*m,256*m+256))if(n)score+=n*Math.log2(n);
    if(score>mx){best=m;mx=score;}
  }
  return best;
}
function plane(a,s,adaptive){
  const h=Buffer.alloc(10+s),b=Buffer.alloc(a.length);
  h.write('SP01');h.writeUInt16LE(s,4);h.writeUInt32LE(a.length,6);
  let t=0;
  for(let j=0;j<s;j++){
    const m=h[j+10]=adaptive?predict(a,j,s):0;
    for(let k=j,p=0,q=0;k<a.length;k+=s){
      const x=a[k];
      b[t++]=m===0?x:m===1?x-p:m===2?x^p:x-2*p+q;
      q=p;p=x;
    }
  }
  assert.equal(t,a.length);
  return {h,b};
}
function unpack(buf){
  assert.equal(buf.toString('latin1',0,4),'SP01');
  const s=buf.readUInt16LE(4),n=buf.readUInt32LE(6);
  assert(s>0&&s<=256&&n<=128000000);
  const b=z.zstdDecompressSync(buf.subarray(10+s),{maxOutputLength:Math.max(n,1)});
  assert.equal(b.length,n);
  const a=Buffer.alloc(n);
  let t=0;
  for(let j=0;j<s;j++){
    const m=buf[10+j];assert(m<=3);
    for(let k=j,p=0,q=0;k<n;k+=s){
      const x=b[t++];
      a[k]=m===0?x:m===1?x+p:m===2?x^p:x+2*p-q;
      q=p;p=a[k];
    }
  }
  return a;
}
function test(){
  for(const n of [0,1,7,63,512,519,10331]){
    const a=Buffer.from(Array.from({length:n},(_,i)=>(i*i+7*i)%251));
    for(const s of [1,2,3,4,28,256]){
      const {h,b}=plane(a,s,true);
      assert(unpack(Buffer.concat([h,z.zstdCompressSync(b)])).equals(a));
    }
  }
}
function main(){
  test();
  const [src,root,...levels]=process.argv.slice(2);
  const manifest=JSON.parse(fs.readFileSync(path.join(src,'lab/manifest.json')));
  for(const l of levels.length?levels:[9,19]){
    const level=Number(l);
    const enc=a=>z.zstdCompressSync(a,{params:{[z.constants.ZSTD_c_compressionLevel]:level}});
    for(const file of [...Object.keys(manifest.silesia).map(f=>'silesia/'+f),'calgary/geo','enwik8']){
      const a=fs.readFileSync(path.join(root,file)),[g,f]=file.split('/');
      assert.equal(hash(a),manifest[g][f||g].sha256);
      const s=detect(a),base=enc(a);
      assert(z.zstdDecompressSync(base).equals(a));
      const r={file,level,n:a.length,sha256:hash(a),stride:s,base:base.length};
      for(const m of ['shuffle','predict']){
        const {h,b}=plane(a,s,m==='predict'),stream=Buffer.concat([h,enc(b)]);
        assert(unpack(stream).equals(a));r[m]=stream.length;
        if(m==='predict')r.modes=[...h.subarray(10)];
      }
      console.log(JSON.stringify({...r,equal:true,node:process.version,zstd:process.versions.zstd}));
    }
  }
}
if(require.main===module)main();
module.exports={detect,plane,unpack};
