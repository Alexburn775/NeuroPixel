'use strict';
// Insert known literals into the original bitstream. Never recompress a ZIP member.
function assert(ok){if(!ok)throw Error('Invalid DEFLATE instructions');}
function codes(widths){
  const count=new Uint16Array(16),next=new Uint32Array(16),entries=new Uint32Array(256);
  for(const w of widths){assert(w<=15);if(w)count[w]++;}
  for(let i=1;i<=15;i++){
    next[i]=(next[i-1]+count[i-1])*2;
    assert(next[i]+count[i]<=2**i);
  }
  for(let i=0;i<256;i++){
    const w=widths[i];if(!w)continue;
    let c=next[w]++,rev=0;
    for(let j=0;j<w;j++){rev=2*rev+(c&1);c>>>=1;}
    entries[i]=rev*16+w;
  }
  return entries;
}
function emit(src,recipe,n){
  const out=new Uint8Array(n),view=new DataView(recipe.buffer,recipe.byteOffset,recipe.byteLength);
  let p=0,i=0,w=0,bits=0,acc=0,table;
  function put(value,width){
    acc|=value<<bits;bits+=width;
    while(bits>=8){
      if(w>=n)throw Error('output limit');
      out[w++]=acc&255;acc>>>=8;bits-=8;
    }
  }
  while(i<recipe.length){
    const op=recipe[i++];assert(op<=4);
    if(op===2){
      assert(i+288<=recipe.length);table=codes(recipe.subarray(i,i+288));i+=288;continue;
    }
    const len=view.getUint32(i);i+=4;
    if(op===0){
      assert(len<=8192&&i+Math.ceil(len/8)<=recipe.length);
      for(let j=0;j<len;j+=8){
        const width=Math.min(8,len-j),value=recipe[i++];
        if(value>=2**width)throw Error('padding');
        put(value,width);
      }
    }else{
      const end=p+len;assert(end<=src.length);
      if(op===1){
        assert(!bits&&w+len<=n);out.set(src.subarray(p,end),w);w+=len;
      }else if(op===3){
        assert(table);
        for(let j=p;j<end;j++){
          const v=table[src[j]];if(!v)throw Error('literal');
          put(v>>>4,v&15);
        }
      }
      p=end;
    }
  }
  assert(!bits&&w===n&&p===src.length);
  return out;
};
module.exports=emit;
