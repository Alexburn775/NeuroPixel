'use strict';
// MIX1. The container supplies the existing codecs, CRC and byte comparison.
// Only a fixed transform and one terminal coder are allowed per segment.
function createMix({pce,dictionary,match,match2,neural,np2,planes,d5split,crc,same,inspect}){
  const unit=65536, maxCount=128, entry=14;
  const transforms=['RAW','D8','D16','D32','PCE','DICT','REF','SP','D5S'];
  const names=['RAW','NP1','NP1-M',null,null,'NP2',null,null,'NP1-M2'];
  const codes=[null,neural,match,null,null,np2,null,null,null];
  if(match2)codes[8]=match2;
  const view=a=>new DataView(a.buffer,a.byteOffset,a.byteLength);
  function valid(ok){if(!ok)throw Error('Повреждена структура MIX');}

  // Histogram of byte differences for each candidate little-endian word width.
  function delta(a,width,reverse){
    const out=new Uint8Array(a.length);
    let i=0,prev=0;
    for(;i+width<=a.length;i+=width){
      let x=a[i];
      if(width>=2)x|=a[i+1]<<8;
      if(width===4)x|=(a[i+2]<<16)|(a[i+3]<<24);
      const y=reverse?x+prev:x-prev;
      out[i]=y;
      if(width>=2)out[i+1]=y>>>8;
      if(width===4){out[i+2]=y>>>16;out[i+3]=y>>>24;}
      prev=reverse?y|0:x;
    }
    out.set(a.subarray(i),i);
    return out;
  }
  function entropy(a){
    const counts=new Uint32Array(256);
    for(let i=0;i<a.length;i++)counts[a[i]]++;
    let h=0;
    for(const n of counts)if(n)h+=n*Math.log2(a.length/n);
    return h/a.length;
  }
  function profile(a){
    const {text,records}=inspect(a);
    const h=entropy(a);
    if(text){
      let digits=0,lf=0;
      for(let i=0;i<a.length;i++){
        digits+=+(a[i]>=48&&a[i]<=57);lf+=+(a[i]===10);
      }
      return records && digits*12>a.length && lf*1024>a.length?'rows':'text';
    }
    return h>7.95?'dense':h<4?'sparse':'binary';
  }
  function ranges(a){
    const n=a.length;
    if(n<=unit)return n?[[0,n]]:[];
    const step=Math.max(unit,Math.ceil(n/maxCount/unit)*unit);
    const kinds=[];
    for(let i=0;i<n;i+=step)kinds.push(profile(a.subarray(i,i+step)));
    // Suppress an isolated change inside an otherwise homogeneous run.
    const clean=kinds.map((k,i)=>i>0&&kinds[i-1]===kinds[i+1]?kinds[i-1]:k);
    const result=[];
    let start=0;
    for(let i=1;i<clean.length;i++){
      const end=i*step;
      if(clean[i]!==clean[i-1] && n-end>=unit){
        result.push([start,end]);start=end;
      }
    }
    result.push([start,n]);return result;
  }

  // First validate the complete record table, before invoking a decoder.
  function plan(bytes,size){
    const d=view(bytes);
    valid(bytes.length>=4 && d.getUint16(0)===0x4d34);
    const count=d.getUint16(2);
    let offset=4+count*entry,start=0;
    valid(count>0 && count<=maxCount && offset<=bytes.length);
    const rows=[];
    for(let i=0;i<count;i++){
      const p=4+i*entry,t=bytes[p],c=bytes[p+1];
      const n=d.getUint32(p+2),mid=d.getUint32(p+6),len=d.getUint32(p+10);
      valid(t<transforms.length && names[c] && n>0 && (count===1 || n>=unit));
      valid(start+n<=size && offset+len<=bytes.length);
      if(t===6){
        valid(c===0 && mid<i && len===0 && rows[mid].n===n && rows[mid].t!==6);
      }else{
        valid(mid>0 && (t<=3 ? mid===n : t===7 ? mid>n && mid<=n+10+256 : t===8 ? mid>=76 && mid<=n+76 : mid<n));
        valid(c===0?len===mid:len>=4 && len<mid);
      }
      rows.push({t,c,n,mid,len,start,offset});
      offset+=len;start+=n;
    }
    valid(start===size && offset===bytes.length);
    return rows;
  }
  function describe(bytes,size){
    return plan(bytes,size).map(({t,c,n,mid,len,start})=>({
      start,size:n,stored:len,method:t===6?'REF #'+(mid+1):
        (t===0?names[c]:transforms[t]+(c?' → '+names[c]:''))
    }));
  }
  function decode(bytes,size,progress){
    const rows=plan(bytes,size),out=new Uint8Array(size);
    for(const {t,c,n,mid,len,start,offset} of rows){
      if(progress)progress(start,size);
      if(t===6){out.copyWithin(start,rows[mid].start,rows[mid].start+n);continue;}
      let a=bytes.subarray(offset,offset+len);
      const cb=progress?((i,m)=>progress(start+Math.floor(n*i/m),size)):undefined;
      if(c)a=codes[c](a,mid,cb);
      if(t===5)a=dictionary(a,n);
      else if(t===4)a=pce(a,n);
      else if(t===7){
        valid(planes);
        a=planes.inverse(a,n);
      }
      else if(t===8){
        valid(d5split);
        a=d5split.restore(a,n);
      }
      else if(t)a=delta(a,1<<(t-1),true);
      valid(a.length===n);out.set(a,start);
    }
    return out;
  }
  function encode(input,progress,options={}){
    const {whole=true,deep=false,initialPce}=options;
    const spans=ranges(input), count=spans.length;
    const header=4+entry*count;
    if(!count || input.length<=header)return null;
    const records=[],seen=new Map();
    let total=header;
    for(let ix=0;ix<count;ix++){
      const [start,end]=spans[ix],a=input.subarray(start,end),n=a.length;
      const label='MIX '+(ix+1)+'/'+count;
      const cb=progress?((i,m)=>progress(start+Math.floor(n*i/m),input.length,label)):undefined;
      if(progress)progress(start,input.length,label);
      const hash=crc(a),prior=seen.get(hash);
      let best={t:0,c:0,n,mid:n,data:a};
      function tryPath(t,mid,c){
        if(!mid || (c===5 && typeof WebAssembly==='undefined'))return;
        const data=c?codes[c](mid,undefined,cb):mid;
        if(data.length<best.data.length && (!c || data.length<mid.length))
          best={t,c,n,mid:mid.length,data};
      }
      if(prior!==undefined && same(a,input.subarray(...spans[prior]))){
        best={t:6,c:0,n,mid:prior,data:new Uint8Array(0)};
      }else{
        seen.set(hash,ix);
        const {sample,text,records:lines}=inspect(a);
        const h=entropy(sample);
        const p=whole&&count===1&&initialPce!==undefined?initialPce:
          (lines||deep?pce(a,undefined,cb):null);
        if(p){
          tryPath(4,p,0);
          if(deep||entropy(inspect(p).sample)<7.96)tryPath(4,p,2);
          if(deep&&match2)tryPath(4,p,8);
        }
        // Whole-file codecs are already compared by the outer selector.
        if((!whole||count>1) && (deep || (h<7.95 && best.data.length*10>n))){
          tryPath(0,a,2);
          if(deep&&match2)tryPath(0,a,8);
          if(deep||text)tryPath(0,a,5);
          if(deep)tryPath(0,a,1);
        }
        if((!text || deep) && n>=16){
          let width=0,score=h;
          for(const k of [1,2,4]){
            const cost=entropy(delta(sample,k,false));
            if(cost<score){score=cost;width=k;}
          }
          if(width && (deep||score<h-0.18)){
            const d=delta(a,width,false),t=width===4?3:width;
            tryPath(t,d,2);
            if(deep)tryPath(t,d,5);
            if(deep&&match2)tryPath(t,d,8);
          }
        }
        if(planes && n>=4096 && (!text || deep)){
          const sp=planes.transform(a);
          tryPath(7,sp,2);
          if(deep&&match2)tryPath(7,sp,8);
          if(deep)tryPath(7,sp,5);
        }
        if(d5split && n>=4096 && deep){
          const ds=d5split.split(a);
          if(ds){
            tryPath(8,ds,2);
            if(match2)tryPath(8,ds,8);
            tryPath(8,ds,5);
          }
        }
        if(text && n>=8192 && (deep||best.data.length*4>n) && typeof WebAssembly!=='undefined'){
          const dict=dictionary(a);
          if(dict){
            tryPath(5,dict,0);
            tryPath(5,dict,5);
          }
        }
      }
      records.push(best);
      total+=best.data.length;
      if(total>=input.length)return null;
    }
    const out=new Uint8Array(total),d=view(out);
    d.setUint16(0,0x4d34);d.setUint16(2,count);
    let offset=header;
    records.forEach(({t,c,n,mid,data},i)=>{
      const p=4+entry*i;
      out[p]=t;out[p+1]=c;
      d.setUint32(p+2,n);d.setUint32(p+6,mid);d.setUint32(p+10,data.length);
      out.set(data,offset);offset+=data.length;
    });
    return out;
  }
  return {encode,decode,describe,ranges,delta};
}
module.exports=createMix;
