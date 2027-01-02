'use strict';
// Initial dictionary for text. Keys are raw byte sequences, never normalized.
// Reserve 128..222 for the first 95 words, 223..254 for pairs, 255 for escapes.
function dictionary(input,size) {
  const reading=size!==undefined, out=new Uint8Array(reading?size:input.length);
  const maxWords=1200;
  let w=0;
  if(reading){
    function valid(ok){if(!ok)throw Error('Повреждён словарь MIX');}
    let pos=2;
    const count=input[0]*256+input[1],items=[];
    valid(count>0 && count<=maxWords);
    for(let i=0;i<count;i++){
      const n=input[pos++];
      valid(n>=3 && n<=40 && pos+n<=input.length);
      items.push(input.subarray(pos,pos+n));pos+=n;
    }
    while(pos<input.length){
      const b=input[pos++];
      valid(w<size);
      if(b<128)out[w++]=b;
      else if(b===255){valid(input[pos]>=128);out[w++]=input[pos++];}
      else {
        const id=b<223?b-128:95+(b-223)*256+input[pos++];
        valid(id<count && w+items[id].length<=size);
        out.set(items[id],w);w+=items[id].length;
      }
    }
    valid(w===size);return out;
  }
  const key=i=>((input[i]|32)>=97&&(input[i]|32)<=122)||input[i]>=128;
  function walk(fn){
    let i=0;
    while(i<input.length){
      const a=i++;
      if(!key(a)){fn(a,i,null);continue;}
      while(i<input.length&&key(i))i++;
      fn(a,i,i-a>=3&&i-a<=40?String.fromCharCode(...input.subarray(a,i)):null);
    }
  }
  const freq=new Map();
  walk((a,b,k)=>{if(k&&(freq.size<100000||freq.has(k)))freq.set(k,(freq.get(k)||0)+1);});
  // A literal high byte would cost an additional escape. Select profitable
  // two-byte entries first, then assign one-byte codes by frequency.
  const candidates=[];
  for(const [k,n] of freq){
    if(n<2)continue;
    let literal=k.length;
    for(let i=0;i<k.length;i++)literal+=Number(k.charCodeAt(i)>=128);
    const saving=n*(literal-2)-k.length-1;
    if(saving>0)candidates.push([k,n,saving]);
  }
  const dict=candidates.sort((a,b)=>b[2]-a[2]).slice(0,maxWords).sort((a,b)=>b[1]-a[1]);
  if(!dict.length)return null;
  const ids=new Map(dict.map(([k],i)=>[k,i]));
  out[w++]=dict.length>>8;out[w++]=dict.length&255;
  for(const [k] of dict){
    out[w++]=k.length;
    for(let i=0;i<k.length;i++)out[w++]=k.charCodeAt(i);
  }
  walk((a,b,k)=>{
    const code=ids.get(k);
    if(code!==undefined){
      if(code<95)out[w++]=128+code;
      else{out[w++]=223+((code-95)>>8);out[w++]=(code-95)&255;}
    }else for(let j=a;j<b;j++){
      if(input[j]>=128)out[w++]=255;
      out[w++]=input[j];
    }
  });
  return w<input.length?out.slice(0,w):null;
}
module.exports=dictionary;
