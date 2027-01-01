'use strict';
// D5 is a per-file stream. Only offsets into already reconstructed data
// may be referenced. A fresh index is built for each compression call.
function createDedup({match,inspect}){
  const HEAD=28, MIN=24, RUN=1<<20, MAX=128000000;
  const view=a=>new DataView(a.buffer,a.byteOffset,a.byteLength);
  function valid(ok){if(!ok)throw Error('Повреждён поток DEDUP');}

  function describe(a,n){
    valid(a.length>HEAD && a.length<n && n<=MAX);
    const v=view(a);
    valid(v.getUint16(0)===0x4435 && a[2]===1 && (a[3]===0||a[3]===2));
    const stream=v.getUint32(4),literal=v.getUint32(8),exact=v.getUint32(12);
    const changes=v.getUint32(16),copies=v.getUint32(20),patches=v.getUint32(24);
    const patched=n-literal-exact;
    valid(stream>0 && stream<=n-HEAD && (a[3]?a.length-HEAD>=4 && a.length-HEAD<stream:a.length-HEAD===stream));
    valid(literal>0 && literal<stream && patched>=0 && copies+patches>0);
    valid(copies*MIN<=exact && exact<=copies*RUN && patches*MIN<=patched && patched<=patches*RUN);
    valid(changes>=patches && changes<=patched && changes*2<=stream);
    return {literal,exact,patched,changes,copies,patches,stream,backend:a[3]?'NP1-M':'RAW'};
  }

  function encode(a,progress,best=0){
    const n=a.length;
    if(n<HEAD+MIN+2)return null;
    // Two positions per bucket: retain a distant candidate as well as a recent one.
    // Index every 16th byte but probe at every byte to allow unaligned matches.
    const bits=Math.max(10,Math.min(22,Math.ceil(Math.log2(n/8))));
    const first=new Uint32Array(1<<bits),last=new Uint32Array(1<<bits);
    const input=view(a),body=new Uint8Array(n-HEAD);
    let pos=0,literal=0,exact=0,changes=0,copies=0,patches=0;
    function put(x){
      while(x>=128){body[pos++]=(x&127)|128;x>>>=7;}
      body[pos++]=x;
    }
    function key(i){
      const h=Math.imul(input.getUint32(i,true),0x9e3779b1)^Math.imul(input.getUint32(i+4,true),0x85ebca6b);
      return Math.imul(h^(h>>>16),0xc2b2ae35)>>>(32-bits);
    }
    function index(i,h){
      if(!first[h])first[h]=i+1;
      last[h]=i+1;
    }
    function emit(a0,b0){
      const len=b0-a0;
      if(!len)return true;
      put(len*4);literal+=len;
      if(pos+len>=body.length)return false;
      body.set(a.subarray(a0,b0),pos);pos+=len;return true;
    }
    function equal8(i,j){
      return input.getUint32(i)===input.getUint32(j) && input.getUint32(i+4)===input.getUint32(j+4);
    }
    function prefix(i,j){
      if(j<0 || !equal8(i,j) || !equal8(i+8,j+8) || !equal8(i+16,j+16))return 0;
      let k=MIN;
      const limit=Math.min(n-i,RUN);
      while(k<limit && a[i+k]===a[j+k])k++;
      return k;
    }
    let i=0,plain=0,nextProgress=0;
    while(i+MIN<=n){
      if(i>=nextProgress){
        if(progress)progress(i,n,'Поиск повторов');
        nextProgress=i+262144;
      }
      const h=key(i),old=first[h]-1,recent=last[h]-1;
      let src=recent,len=prefix(i,recent);
      if(old!==recent && len<RUN){
        const alt=prefix(i,old);
        if(alt>len){len=alt;src=old;}
      }
      if(!len){
        if((i&15)===0)index(i,h);
        i++;continue;
      }
      const anchor=i,distance=i-src;
      // Recover the unindexed bytes before a matched anchor.
      while(i>plain && src>0 && len<RUN && a[i-1]===a[src-1]){i--;src--;len++;}
      if(!emit(plain,i))return null;
      const limit=Math.min(n-i,RUN);
      let edits=0;
      // Bridge a burst of up to four changed bytes only if eight exact bytes follow.
      while(len+9<=limit){
        let skip=1;
        while(skip<=4 && len+skip+8<=limit && !equal8(i+len+skip,src+len+skip))skip++;
        if(skip>4 || len+skip+8>limit)break;
        for(let k=0;k<skip;k++)if(a[i+len+k]!==a[src+len+k])edits++;
        len+=skip+8;
        while(len<limit && a[i+len]===a[src+len])len++;
      }
      put(len*4+(edits?2:1));put(distance);
      if(edits){
        patches++;changes+=edits;put(edits);
        let cursor=0;
        for(let k=0;k<len;k++)if(a[i+k]!==a[src+k]){
          put(k-cursor);body[pos++]=a[i+k];cursor=k+1;
        }
      }else{copies++;exact+=len;}
      if(pos>=body.length)return null;
      i+=len;plain=i;
      for(let j=(anchor+15)&~15;j<i && j+8<=n;j+=16)index(j,key(j));
    }
    if(!copies&&!patches || !emit(plain,n) || pos>=body.length)return null;
    let data=body.subarray(0,pos),backend=0;
    // Optional second pass only for plausible gains over the current whole-file result.
    if(best && pos<=n*0.85 && pos>=4096){
      const sample=inspect(data).sample;
      const trial=match(sample);
      if(trial.length<sample.length && trial.length*pos/sample.length+HEAD<best*1.05){
        const coded=sample===data?trial:match(data,undefined,progress);
        if(coded.length<pos){data=coded;backend=2;}
      }
    }
    const result=new Uint8Array(HEAD+data.length),v=view(result);
    v.setUint16(0,0x4435);result[2]=1;result[3]=backend;
    [pos,literal,exact,changes,copies,patches].forEach((value,k)=>v.setUint32(4+k*4,value));
    result.set(data,HEAD);
    return result;
  }

  function decode(a,n,progress){
    const meta=describe(a,n),payload=a.subarray(HEAD);
    const data=a[3]?match(payload,meta.stream,progress):payload;
    const out=new Uint8Array(n);
    let pos=0,w=0,literal=0,exact=0,changes=0,copies=0,patches=0,nextProgress=0;
    function get(){
      let value=0;
      for(let shift=0;shift<=28;shift+=7){
        valid(pos<data.length);
        const b=data[pos++];
        value+=(b&127)*2**shift;
        if(b<128){valid(!shift || b!==0);return value;}
      }
      throw Error('Некорректная длина DEDUP');
    }
    while(pos<data.length){
      if(w>=nextProgress){if(progress)progress(w,n,'Восстановление повторов');nextProgress=w+262144;}
      const tag=get(),kind=tag%4,len=Math.floor(tag/4);
      valid(len>0 && len<=n-w && kind!==3);
      if(!kind){
        valid(len<=data.length-pos);
        out.set(data.subarray(pos,pos+len),w);pos+=len;w+=len;literal+=len;
        continue;
      }
      const distance=get();
      valid(len>=MIN && len<=RUN && distance>0 && distance<=w);
      const end=w+len;
      if(kind===1){copies++;exact+=len;}
      else{
        const edits=get();patches++;changes+=edits;
        valid(edits>0 && edits<=len && edits*2<=data.length-pos);
        for(let k=0;k<edits;k++){
          const stop=w+get();
          valid(stop<end && pos<data.length);
          // Sequential copies also support overlapping runs and their corrections.
          while(w<stop){out[w]=out[w-distance];w++;}
          const value=data[pos++];valid(value!==out[w-distance]);out[w++]=value;
        }
      }
      while(w<end){out[w]=out[w-distance];w++;}
    }
    valid(w===n && literal===meta.literal && exact===meta.exact && changes===meta.changes &&
      copies===meta.copies && patches===meta.patches);
    return out;
  }
  return {encode,decode,describe};
}
module.exports=createDedup;
