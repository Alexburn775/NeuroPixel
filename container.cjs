'use strict';
const neuralCore=require('./neural.cjs');
const matchCore=require('./match.cjs');
const neural=(a,n,cb)=>neuralCore(a,n,cb,true);
const match=(a,n,cb)=>matchCore(a,n,cb,true);
const pce=require('./pce.cjs');
const np2=require('./np2.cjs');
const inspect=require('./select.cjs');
const dictionary=require('./dictionary.cjs');
const createMix=require('./mix.cjs');
const createDedup=require('./dedup.cjs');
const LIMIT=128000000, PNGMAX=32000000, ARCHIVE_MAX=LIMIT*2+PNGMAX+4096;
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const crcTable=Uint32Array.from({length:256},(_,x)=>{
  for(let i=0;i<8;i++)x=(x>>>1)^((x&1)?0xedb88320:0);
  return x;
});
function crc(b){
  let x=-1;
  for(let i=0;i<b.length;i++)x=(x>>>8)^crcTable[(x^b[i])&255];
  return (~x)>>>0;
}
const view=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
function check(ok,msg='Файл повреждён или формат не поддерживается'){if(!ok)throw Error(msg)}
function join(...arrays){
  const out=new Uint8Array(arrays.reduce((n,a)=>n+a.length,0));
  let p=0;for(const a of arrays){out.set(a,p);p+=a.length}return out;
}
function same(a,b){
  if(a.length!==b.length)return false;
  for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false;
  return true;
}
function fileName(filename){
  check(typeof filename==='string' && filename.length>0 && filename.length<=1024,'Некорректное имя файла');
  const name=encoder.encode(filename);
  check(name.length<=1024,'Имя превышает 1024 байта UTF-8');
  return name;
}
function packet(input,compressed,filename,force=false,codec=1){
  const name=fileName(filename);
  check(input.length<=LIMIT&&name.length>0&&name.length<=1024,'Размер или имя вне допустимых пределов');
  const use=force||compressed.length<input.length;
  const h=new Uint8Array(15),d=view(h);
  h.set(encoder.encode('NPA1'));h[4]=use?codec:0;
  d.setUint32(5,input.length);d.setUint32(9,crc(input));d.setUint16(13,name.length);
  const bytes=join(h,name,use?compressed:input,new Uint8Array(4));
  view(bytes).setUint32(bytes.length-4,crc(bytes.subarray(0,-4)));
  return bytes;
}
function splitPNG(png){
  check(png.length<=ARCHIVE_MAX&&same(png.subarray(0,8),Uint8Array.of(137,80,78,71,13,10,26,10)),'Требуется исходный PNG');
  let payload,seenData=false;
  const d=view(png);
  for(let p=8;p+12<=png.length;){
    const len=d.getUint32(p),end=p+8+len;
    check(end+4<=png.length&&crc(png.subarray(p+4,end))===d.getUint32(end),'Ошибка CRC или длины блока PNG');
    const type=decoder.decode(png.subarray(p+4,p+8));
    if(p===8)check(type==='IHDR'&&len===13);
    if(type==='IDAT')seenData=true;
    if(type==='npAX'){check(!payload);payload=png.subarray(p+8,end)}
    if(type==='IEND'){
      check(len===0&&end+4===png.length&&seenData);
      return {offset:p,payload};
    }
    p=end+4;
  }
  throw Error('Нет конца PNG');
}
function validateCover(png){
  check(png.length<=PNGMAX,'Обложка больше 32 МБ');
  const parts=splitPNG(png);check(!parts.payload,'PNG уже содержит архив');
  return parts;
}
function wrap(png,archive){
  return insert(png,archive,validateCover(png));
}
function insert(png,archive,parts){
  const h=new Uint8Array(8),tail=new Uint8Array(4);
  view(h).setUint32(0,archive.length); h.set(encoder.encode('npAX'),4);
  const file=join(png.subarray(0,parts.offset),h,archive,tail,png.subarray(parts.offset));
  const pos=parts.offset+8+archive.length;
  view(file).setUint32(pos,crc(file.subarray(parts.offset+4,pos)));
  return file;
}
function parse(file){
  check(file.length<=ARCHIVE_MAX,'Превышен размер архива');
  const b=file[0]===137?splitPNG(file).payload:file;
  check(b&&b.length>=20&&decoder.decode(b.subarray(0,4))==='NPA1','Архив NeuroPixel не найден');
  const d=view(b),size=d.getUint32(5),nameSize=d.getUint16(13);
  check(size<=LIMIT&&nameSize&&nameSize<=1024&&19+nameSize<=b.length&&codecs[b[4]]);
  const filename=decoder.decode(b.subarray(15,15+nameSize));
  const bytes=b.subarray(15+nameSize,-4);
  check(b[4]?bytes.length>=4&&bytes.length<=2*size+16:bytes.length===size);
  check(d.getUint32(b.length-4)===crc(b.subarray(0,-4)),'Архив повреждён (CRC)');
  const info={filename,bytes,size,codec:codecs[b[4]],checksum:d.getUint32(9)};
  if(info.codec==='DEDUP')info.dedup=dedup.describe(bytes,size);
  return info;
}
const mix=createMix({pce,dictionary,match,neural,np2,crc,same,inspect});
const dedup=createDedup({match,inspect});
const codecs=['RAW','NP1','NP1-M',null,'PCE','NP2','MIX','DEDUP'];
const algorithms={NP1:neural,'NP1-M':match,PCE:pce,NP2:np2,MIX:mix.decode,DEDUP:dedup.decode};
function unpack(file,progress){
  const info=parse(file);
  const data=info.codec==='RAW'?info.bytes:algorithms[info.codec](info.bytes,info.size,progress);
  check(info.checksum===crc(data),'Результат не прошёл контроль CRC');
  return {data,filename:info.filename,codec:info.codec,segments:segments(info),dedup:info.dedup};
}
function segments(info){
  return info.codec==='MIX'?mix.describe(info.bytes,info.size):undefined;
}
// A trace is opt-in. The benchmark measures non-overlapping phases.
function pack(input,name,cover,progress,mode='AUTO',trace){
  check(input.length<=LIMIT,'Лимит файла 128 МБ');
  check(['AUTO','MAX','DEDUP','MIX','NP1','NP1-M','PCE','NP2'].includes(mode),'Неизвестный режим');
  function timed(phase,method,run){
    if(!trace)return run();
    const start=performance.now(),value=run();
    trace.push({phase,method,ms:performance.now()-start,bytes:value?.length??null});
    return value;
  }
  fileName(name);
  const parts=cover?timed('container','PNG read',()=>validateCover(cover)):null;
  let chosen='RAW',best=input,initialPce;
  function accept(method,coded){
    if(coded && coded.length<best.length){chosen=method;best=coded;}
  }
  function trial(method,bytes,cb){
    if(method==='NP2' && mode!=='NP2' && typeof WebAssembly==='undefined')return null;
    return timed(bytes===input?'codec':'probe',method,()=>algorithms[method](bytes,undefined,cb));
  }
  function consider(method){
    const cb=progress?((i,n)=>progress(i,n,method)):undefined;
    const coded=trial(method,input,cb);
    if(method==='PCE')initialPce=coded;
    accept(method,coded);
  }
  let directDedup=false,compact=false;
  if(mode==='MAX'){
    for(const key of ['PCE','NP1','NP1-M','NP2'])consider(key);
  }else if(mode==='AUTO'){
    if(progress)progress(0,1,'Анализ данных');
    const {sample,records,text}=timed('probe','inspect',()=>inspect(input));
    if(records)consider('PCE');
    compact=input.length>sample.length && best.length*10<=input.length;
    if(!compact && input.length>=262144){
      directDedup=timed('probe','density',()=>{
        // Sampled padding alone is not proof of a constant input.
        if(sample.every(x=>x===sample[0])){
          for(let i=1;i<input.length;i++)if(input[i]!==input[0])return false;
          return true;
        }
        return !text && inspect.dense(sample);
      });
    }
    if(!compact && !directDedup){
      const candidates=['NP1-M','NP1','NP2'];
      if(input===sample){
        for(const key of candidates)consider(key);
      }else{
        let pick='RAW',min=sample.length;
        for(const key of candidates){
          const probe=trial(key,sample);
          if(!probe || probe.length>=sample.length)continue;
          const score=probe.length*(key==='NP2' && text && input.length>=1000000?0.97:1);
          if(score<min){min=score;pick=key;}
        }
        if(pick!=='RAW' && min*input.length<best.length*sample.length)consider(pick);
      }
    }
  }else if(mode!=='MIX' && mode!=='DEDUP')consider(mode);
  if(!directDedup && !compact && ['AUTO','MIX','MAX'].includes(mode) && input.length>=256){
    accept('MIX',timed('codec','MIX',()=>mix.encode(input,progress,{
      whole:mode!=='MIX',deep:mode==='MAX',initialPce})));
  }
  if(!compact && ['AUTO','MAX','DEDUP'].includes(mode) && best.length>28){
    const limit=mode==='DEDUP'||directDedup?0:best.length;
    accept('DEDUP',timed('codec','DEDUP',()=>dedup.encode(input,progress,limit)));
  }
  return timed('container','NPA',()=>{
    const archive=packet(input,best,name,false,codecs.indexOf(chosen));
    return cover?insert(cover,archive,parts):archive;
  });
}
module.exports={pack,unpack,parse,wrap,packet,same,crc,inspect,segments,ARCHIVE_MAX};
