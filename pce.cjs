'use strict';
// PCE1: lossless column transform for repeated line structures.
// Work with byte strings, never decode or normalize the source Unicode.
function pce(input, size, progress) {
  const blockBytes=1048576, maxRows=8192, maxFields=64;
  const reading=size!==undefined, out=new Uint8Array(reading?size:input.length);
  const dst=new DataView(out.buffer), src=new DataView(input.buffer,input.byteOffset,input.byteLength);
  let r=0, w=0;
  function valid(ok){ if(!ok) throw Error('Повреждён блок PCE'); }
  function take(){valid(r+4<=input.length);const x=src.getUint32(r,true);r+=4;return x;}
  function raw(n){
    valid(n>0 && n<=blockBytes && r+n<=input.length && w+n<=out.length);
    out.set(input.subarray(r,r+n),w);r+=n;w+=n;
  }
  function string(a,b){
    let s='';
    for(let i=a;i<b;i+=8192)s+=String.fromCharCode(...input.subarray(i,Math.min(i+8192,b)));
    return s;
  }
  function decimal(v,scale){
    if(!scale)return String(v);
    let s=String(v).padStart(scale+1,'0');
    s=s.slice(0,-scale)+'.'+s.slice(-scale);
    return s.replace(/0+$/,'').replace(/\.$/,'');
  }
  // Serialize one column. Mode 0: dictionary, mode 1: decimal, mode 2: affine.
  function column(values,arr){
    const n=values.length;
    const dict=new Map(), codes=[];
    let scale=0, numeric=true;
    for(const s of values){
      if(!dict.has(s))dict.set(s,dict.size);
      codes.push(dict.get(s));
      if(!/^(?:0|[1-9]\d{0,9})(?:\.\d{0,5}[1-9])?$/.test(s))numeric=false;
      else if(s.includes('.'))scale=Math.max(scale,s.length-1-s.indexOf('.'));
    }
    const numbers=[];
    if(numeric && dict.size>1){
      for(const s of values){
        const x=Math.round(Number(s)*10**scale);
        if(x>0xffffffff || decimal(x,scale)!==s){numeric=false;break;}
        numbers.push(x);
      }
    }else numeric=false;
    const word=x=>{arr.push(x&255,(x>>>8)&255,(x>>>16)&255,x>>>24);};
    if(numeric){
      const step=numbers[1]-numbers[0];
      if(Math.abs(step)<=2147483647 && numbers.every((x,i)=>x===numbers[0]+step*i)){
        arr.push(2,scale);word(numbers[0]);word(step);return;
      }
    }
    // A repeating sequence can be emitted just once, including a partial final cycle.
    let period=n;
    for(let i=1;i<=Math.min(512,n>>1);i++){
      if(codes[0]!==codes[i])continue;
      let j=i;while(j<n && codes[j]===codes[j-i])j++;
      if(j===n){period=i;break;}
    }
    const useDict=!numeric || (dict.size<=64 && period>128);
    let nums=codes,base=0;
    if(useDict){
      arr.push(0);word(dict.size);
      for(const s of dict.keys()){
        word(s.length);
        for(let i=0;i<s.length;i++)arr.push(s.charCodeAt(i));
      }
    }else{
      nums=numbers;base=Math.min(...nums);
      arr.push(1,scale);word(base);
    }
    // Combine triples in their true radix when it saves at least one bit.
    // 3 * 15 bits + 7 carried bits fit in an exact JS integer.
    const radix=Math.max(...nums)-base+1;
    const width=32-Math.clz32(radix-1);
    const triples=width>0 && width<=15 && period>128 && radix**3<=2**(3*width-1);
    const bits=triples?Math.ceil(Math.log2(radix**3)):width;
    if(triples){arr.push(255);word(radix);}
    arr.push(bits);word(period);
    let buf=0,left=0;
    for(let i=0;i<period;){
      let v=nums[i++]-base;
      if(triples){
        if(i<period)v+=(nums[i++]-base)*radix;
        if(i<period)v+=(nums[i++]-base)*radix*radix;
      }
      buf+=v*2**left;left+=bits;
      while(left>=8){arr.push(buf&255);buf=Math.floor(buf/256);left-=8;}
    }
    if(left)arr.push(buf);
  }
  function encode(a,b){
    const lines=string(a,b-1).split('\n');
    if(lines.length<8 || lines.length>maxRows || lines.length*16>b-a)return null;
    let cols;
    for(const line of lines){
      if(line.length>16384)return null;
      const fields=line.match(/\d+(?:\.\d+)?|[^\d]+/g);
      if(!fields || fields.length>maxFields)return null;
      if(!cols)cols=fields.map(()=>[]);
      if(cols.length!==fields.length)return null;
      for(let j=0;j<fields.length;j++)cols[j].push(fields[j]);
    }
    const arr=[lines.length&255,lines.length>>8,cols.length];
    for(const values of cols){
      column(values,arr);
      if(arr.length>=b-a)return null;
    }
    return arr;
  }
  function readColumn(n,limit,budget){
    const mode=input[r++];
    valid(mode<=2);
    let dict,base=0,scale=0;
    if(mode===0){
      const count=take();valid(count>0 && count<=n);dict=[];
      for(let j=0;j<count;j++){
        const len=take();
        budget.bytes-=len;valid(budget.bytes>=0 && len>0 && len<=16384 && r+len<=input.length);
        dict.push(string(r,r+len));r+=len;
      }
    }else {
      scale=input[r++];valid(scale<=6);base=take();
      if(mode===2){
        const step=take()|0,end=base+step*(n-1);
        valid(end>=0 && end<=0xffffffff);
        return i=>decimal(base+step*i,scale);
      }
    }
    let bits=input[r++],radix=0;
    if(bits===255){
      radix=take();bits=input[r++];
      valid(radix>=2 && radix<=32768 && bits>0 && bits<=45 && radix**3<=2**bits);
    }else valid(bits<=32);
    const period=take(),group=radix?3:1;
    valid(period>=1 && period<=n && r+Math.ceil(Math.ceil(period/group)*bits/8)<=input.length);
    const vals=[];
    let buf=0,left=0,total=0;
    while(vals.length<period){
      while(left<bits){buf+=input[r++]*2**left;left+=8;}
      let digits=buf%2**bits;
      buf=Math.floor(buf/2**bits);left-=bits;
      for(let j=0;j<group && vals.length<period;j++){
        const v=base+(radix?digits%radix:digits);
        digits=radix?Math.floor(digits/radix):0;
        valid(v<=0xffffffff && (!dict || v<dict.length));
        const s=dict?dict[v]:decimal(v,scale);
        total+=s.length;valid(total<=limit);vals.push(s);
      }
      valid(digits===0);
    }
    valid(buf===0);
    return i=>vals[i%period];
  }
  function decode(){
    while(r<input.length){
      if(progress)progress(r,input.length);
      const tag=take(),count=tag&0x7fffffff;
      if(!(tag>>>31)){raw(count);continue;}
      const end=w+count;
      valid(count<=blockBytes && end<=out.length && r+3<=input.length);
      const n=src.getUint16(r,true),width=input[r+2];r+=3;
      valid(n>=8 && n<=maxRows && width>=1 && width<=maxFields && n*(width+1)<=count);
      const cols=[],budget={bytes:count};
      for(let j=0;j<width;j++)cols.push(readColumn(n,count,budget));
      for(let i=0;i<n;i++){
        for(const col of cols){
          const s=col(i);valid(w+s.length<end);
          for(let k=0;k<s.length;k++)out[w++]=s.charCodeAt(k);
        }
        out[w++]=10;
      }
      valid(w===end);
    }
    valid(w===size);return out;
  }
  if(reading)return decode();
  // Choose boundaries at LF. Keep blocks with incompatible structures verbatim.
  let saved=false;
  // A column-name header in CSV/TSV often has fewer tokens than data lines.
  // Emit the first line literally only when the following two agree.
  if(input.length>256){
    const first=input.subarray(0,16384).indexOf(10);
    if(first>0){
      const shape=line=>(line.match(/\d+(?:\.\d+)?|[^\d]+/g)||[]).length;
      const lines=string(0,Math.min(input.length,16384)).split('\n',4);
      if(lines.length===4 && shape(lines[0])!==shape(lines[1]) && shape(lines[1])===shape(lines[2])){
        // The literal header alone cannot beat RAW. Decline before writing.
        if(first+5>=out.length)return null;
        dst.setUint32(w,first+1,true);w+=4;raw(first+1);
      }
    }
  }
  function emit(end,arr){
    const count=end-r;
    if(w+4+(arr?arr.length:count)>=out.length)return false;
    dst.setUint32(w,count+(arr?0x80000000:0),true);w+=4;
    if(arr){out.set(arr,w);w+=arr.length;r=end;saved=true;}
    else raw(count);
    return true;
  }
  // Recover runs within a rejected block, without changing PCE1 framing.
  // Never emit per-row headers on highly irregular text.
  function rescue(end){
    const origin=r;
    let start=r,fields=-1,rows=0;
    for(let i=r;i<end;){
      const next=input.subarray(i,end).indexOf(10)+1;
      if(!next)break;
      const shape=next>16385?0:(string(i,i+next-1).match(/\d+(?:\.\d+)?|[^\d]+/g)||[]).length;
      if(shape!==fields){
        if(rows>=16 && fields>0 && fields<=maxFields){
          const arr=encode(start,i);
          if(arr && arr.length+8<i-start){
            if(start>r && !emit(start,null))return false;
            if(!emit(i,arr))return false;
          }
        }
        fields=shape;start=i;rows=0;
      }
      i+=next;rows++;
    }
    if(rows>=16 && start>origin && fields>0 && fields<=maxFields){
      const arr=encode(start,end);
      if(arr && arr.length+8<end-start){
        if(start>r && !emit(start,null))return false;
        return emit(end,arr);
      }
    }
    return emit(end,null);
  }
  while(r<input.length){
    if(progress)progress(r,input.length);
    let end=r,stop=Math.min(input.length,r+blockBytes);
    for(let j=0;j<maxRows;j++){
      const i=input.subarray(end,stop).indexOf(10);
      if(i<0)break;
      end+=i+1;
    }
    const arr=end>r?encode(r,end):null;
    if(!arr && end-r>=512){
      if(!rescue(end))return null;
    }else if(!emit(end===r?stop:end,arr))return null;
  }
  return saved?out.slice(0,w):null;
}
module.exports=pce;
