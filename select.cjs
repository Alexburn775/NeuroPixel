'use strict';
// Classification only guides the trial. It is never needed during decoding.
function inspect(input){
  const window=32768, n=input.length;
  let sample=input;
  if(n>window*3){
    sample=new Uint8Array(window*3);
    const mid=Math.floor((n-window)/16)*8, tail=Math.floor((n-window)/8)*8;
    sample.set(input.subarray(0,window));
    sample.set(input.subarray(mid,mid+window),window);
    sample.set(input.subarray(tail,tail+window),window*2);
  }
  let control=0,lines=0,digits=0;
  for(const x of sample){
    if(x<9 || (x>13 && x<32))control++;
    if(x===10)lines++;
    if(x>=48 && x<=57)digits++;
  }
  const text=control*100<=sample.length;
  const records=text && lines>=8 && digits>=lines;
  const type=records?'Строки с числами':text?'Текст':'Двоичные данные';
  return {sample,records,text,type};
}
// Look only within each window. A coincidence between distant windows
// belongs to DEDUP and must not trigger a full context-mixing pass.
inspect.dense=function(sample){
  if(sample.length!==3*32768)return false;
  const d=new DataView(sample.buffer,sample.byteOffset,sample.length);
  for(let offset=0;offset<sample.length;offset+=32768){
    const freq=new Uint32Array(256),changes=new Uint32Array(256),seen=new Set();
    for(let i=offset;i<offset+32768;i++){
      freq[sample[i]]++;
      if(i>offset)changes[(sample[i]-sample[i-1])&255]++;
      if(!(i&3))seen.add(d.getUint32(i));
    }
    if(seen.size<8180)return false;
    for(const counts of [freq,changes]){
      let h=0;
      for(const x of counts)if(x)h+=x*Math.log2(32768/x);
      if(h<7.96*32768)return false;
    }
  }
  return true;
};
module.exports=inspect;
