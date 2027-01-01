'use strict';
const neural=require('./neural.cjs');
const match=require('./match.cjs');
const LIMIT=128000000, PNGMAX=32000000;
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
function packet(input,compressed,filename,force=false,codec=1){
  const name=encoder.encode(filename);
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
  check(png.length<=(LIMIT*2+PNGMAX+4096)&&same(png.subarray(0,8),Uint8Array.of(137,80,78,71,13,10,26,10)),'Требуется исходный PNG');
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
function wrap(png,archive){
  check(png.length<=PNGMAX,'Обложка больше 32 МБ');
  const parts=splitPNG(png);check(!parts.payload,'PNG уже содержит архив');
  const h=new Uint8Array(8),tail=new Uint8Array(4);
  view(h).setUint32(0,archive.length); h.set(encoder.encode('npAX'),4);
  const file=join(png.subarray(0,parts.offset),h,archive,tail,png.subarray(parts.offset));
  const pos=parts.offset+8+archive.length;
  view(file).setUint32(pos,crc(file.subarray(parts.offset+4,pos)));
  return file;
}
function parse(file){
  const b=file[0]===137?splitPNG(file).payload:file;
  check(b&&b.length>=20&&decoder.decode(b.subarray(0,4))==='NPA1','Архив NeuroPixel не найден');
  const d=view(b),size=d.getUint32(5),nameSize=d.getUint16(13);
  check(size<=LIMIT&&nameSize&&nameSize<=1024&&19+nameSize<=b.length&&b[4]<=2);
  check(d.getUint32(b.length-4)===crc(b.subarray(0,-4)),'Архив повреждён (CRC)');
  const filename=decoder.decode(b.subarray(15,15+nameSize));
  const bytes=b.subarray(15+nameSize,-4);
  check(b[4]?bytes.length>=4&&bytes.length<=2*size+16:bytes.length===size);
  return {filename,bytes,size,codec:['RAW','NP1','NP1-M'][b[4]],checksum:d.getUint32(9)};
}
function unpack(file,progress){
  const info=parse(file);
  const data=info.codec==='RAW'?info.bytes:(info.codec==='NP1'?neural:match)(info.bytes,info.size,progress);
  check(info.checksum===crc(data),'Результат не прошёл контроль CRC');
  return {data,filename:info.filename,codec:info.codec};
}
function pack(input,name,cover,progress,mode='NP1'){
  check(mode==='NP1'||mode==='NP1-M','Неизвестный режим');
  check(input.length<=LIMIT,'Лимит файла 128 МБ');
  const coded=(mode==='NP1'?neural:match)(input,undefined,progress);
  const archive=packet(input,coded,name,false,mode==='NP1'?1:2);
  return cover?wrap(cover,archive):archive;
}
module.exports={pack,unpack,parse,wrap,packet,same,crc};
