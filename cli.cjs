'use strict';
const fs=require('node:fs'),path=require('node:path');
const np=require('./container.cjs');
const args=process.argv.slice(2);
const modes={'--dedup':'DEDUP','--mix':'MIX','--match':'NP1-M','--np1':'NP1','--np2':'NP2','--pce':'PCE','--max':'MAX','--auto':'AUTO'};
const mode=Object.hasOwn(modes,args[0])?modes[args.shift()]:'AUTO';
const [op,src,dst,cover]=args;
function read(p,limit){
  if(!fs.statSync(p).isFile()||fs.statSync(p).size>limit)throw Error('Размер файла вне лимита');
  return fs.readFileSync(p);
}
try {
  if(!src||!['pack','unpack','info'].includes(op)||(!dst&&op!=='info'))throw Error('node cli.cjs [--auto|--np1|--match|--np2|--pce|--mix|--dedup|--max] pack INPUT OUTPUT [COVER.png] | unpack ARCHIVE OUTPUT | info ARCHIVE');
  if(dst&&fs.existsSync(dst))throw Error('Выберите новое имя. Файл уже существует.');
  const input=read(src,op==='pack'?128000000:np.ARCHIVE_MAX);
  let out;
  if(op==='pack'){
    out=np.pack(input,path.basename(src),cover?read(cover,32000000):null,undefined,mode);
    const result=np.unpack(out);
    if(!np.same(result.data,input))throw Error('Ошибка проверки');
    console.log(np.inspect(input).type,'·',result.codec,'·',out.length<=10000000?'До 10 МБ':'Больше 10 МБ');
  }else if(op==='unpack')out=np.unpack(input).data;
  else{
    const info=np.parse(input),{filename,bytes,size,codec}=info;
    console.log(JSON.stringify({filename,codec,size,stored:bytes.length,total:input.length,segments:np.segments(info),dedup:info.dedup}));
  }
  if(out){
    fs.writeFileSync(dst,out,{flag:'wx'});
    console.log('OK:',input.length,'->',out.length,'bytes');
  }
}catch(e){console.error(e.message);process.exitCode=1}
