'use strict';
// NP1-M. Binary context mixing. Fixed integer tables shared by encoder and decoder.
// Inputs: counts in five contexts + past sequence match. First layer is a bank of online logistic
// units (one selected by bit position and preceding byte class). A second
// adaptive table calibrates each output interval. No external weights.
const tables = require('./tables.json');
const squash = Uint16Array.from(tables.sigmoid);
const stretch = Int16Array.from(tables.log);
const clamp = (n,l,h) => Math.min(h,Math.max(l,n));
function matchCode(input, size, progress, onlySmaller=false) {
  const reading = size !== undefined;
  const n = reading ? size : input.length;
  // Direct lab callers also need expanded streams. Only the container can
  // decline a result that is no smaller than the original.
  const limited = !reading && onlySmaller;
  if(limited && n<=4)return input;
  const result = new Uint8Array(reading || limited ? n : (n*2+16));
  let out=0;
  let pos=0, low=0, high=0xffffffff, x=0;
  function take() {
    if (pos>=input.length) throw Error('Короткий поток NP1-M');
    return input[pos++];
  }
  if(reading) for(let j=0;j<4;j++) x=(x*256+take())>>>0;
  const banks=[512,131072,8388608,8388608,8388608].map(n=>new Uint8Array(n));
  const weights=new Int32Array(256*6);
  const adjust=new Int32Array(256*33);
  for(let k=0;k<weights.length;k++) weights[k]=[410,715,715,715,715,2400][k%6];
  const idx=new Uint32Array(5), features=new Int32Array(6);
  let hist=0, older=0;
  // Lookup only in bytes preceding the current position. Offsets point
  // immediately past a 4-byte prefix. Continue the same match across runs.
  const positions=new Uint32Array(1<<20), past=reading?result:input;
  let next=0, streak=0;
  for(let i=0;i<n;i++) {
    if(progress && !(i%262144)) progress(i,n);
    // All hashes are formed from bytes that have already been decoded.
    const a=hist&255, b=hist&65535;
    const h4=(Math.imul(hist,0x9e3779b1)>>>18);
    const h8=(Math.imul(hist^Math.imul(older,0x85ebca6b),0xc2b2ae35)>>>18);
    if(i>=4){
      const key=Math.imul(hist,0x9e3779b1)>>>12;
      if(!streak){
        const prev=positions[key];
        if(prev && past[prev-1]===a && past[prev-2]===((hist>>>8)&255)
          && past[prev-3]===((hist>>>16)&255) && past[prev-4]===(hist>>>24)){
          next=prev;streak=1;
        }
      }
      positions[key]=i;
    }
    const candidate=streak?past[next]:0;
    let active=streak>0;
    const magnitude=120+42*(31-Math.clz32(Math.min(streak||1,1024)));
    let node=1;
    for(let j=7;j>=0;j--){
      idx[0]=node*2;
      idx[1]=(a*256+node)*2;
      idx[2]=((b&16383)*256+node)*2;
      idx[3]=(h4*256+node)*2;
      idx[4]=(h8*256+node)*2;
      const unit=(a>>3)*8+j, w=unit*6;
      let logit=0;
      for(let k=0;k<5;k++){
        const c=banks[k], t=idx[k];
        const f=stretch[c[t+1]]-stretch[c[t]];
        features[k]=f;
        logit+=weights[w+k]*f;
      }
      const guessed=(candidate>>>j)&1;
      features[5]=active?(guessed?magnitude:-magnitude):0;
      logit+=features[5]*weights[w+5];
      const p0=squash[clamp(768+(logit>>12),0,1536)];
      const slot=unit*33+((p0+512)>>10);
      const p=clamp(p0+(adjust[slot]>>6),1,32767);
      const split=low+Math.floor((high-low)*p/32768);
      const bit=reading ? +(x<=split) : ((input[i]>>>j)&1);
      if(bit!==guessed)active=false;
      if(bit) high=split; else low=split+1;
      while((low>>>24)===(high>>>24)){
        if(reading) x=((x<<8)|take())>>>0; else {
          if(limited && out+5>=n)return input;
          if(out+4>=result.length)throw Error('Превышен размер потока');
          result[out++]=low>>>24;
        }
        low=(low<<8)>>>0; high=((high<<8)|255)>>>0;
      }
      const err=bit*32768-p;
      adjust[slot]=clamp(adjust[slot]+err,-131072,131072);
      for(let k=0;k<5;k++){
        const delta=err*features[k];
        weights[w+k]=clamp(weights[w+k]+Math.trunc(delta/131072),-8192,12288);
        const t=idx[k], c=banks[k];
        if(c[t+bit]===255){c[t]>>=1;c[t+1]>>=1}
        c[t+bit]++;
        if(c[t+1-bit]>6)c[t+1-bit]=4+(c[t+1-bit]>>1);
      }
      weights[w+5]=clamp(weights[w+5]+Math.trunc(err*features[5]/131072),-8192,12288);
      node=2*node+bit;
    }
    if(active){next++;streak++;}else streak=0;
    const v=node&255;
    if(reading) result[i]=v;
    older=(older<<8)|(hist>>>24);hist=(hist<<8)|v;
  }
  if(reading){
    if(pos!==input.length)throw Error('Лишние байты в NP1-M');
    return result;
  }
  result.set([low>>>24,low>>>16,low>>>8,low],out);
  return result.slice(0,out+4);
}
module.exports=matchCode;
