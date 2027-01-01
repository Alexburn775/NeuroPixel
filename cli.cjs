'use strict';
const fs=require('node:fs'),path=require('node:path');
const np=require('./container.cjs');
const args=process.argv.slice(2);
const mode=args[0]==='--match'?(args.shift(),'NP1-M'):'NP1';
const [op,src,dst,cover]=args;
function read(p,limit){
  if(!fs.statSync(p).isFile()||fs.statSync(p).size>limit)throw Error('Размер файла вне лимита');
  return fs.readFileSync(p);
}
try {
  if(!src||!['pack','unpack','info'].includes(op)||(!dst&&op!=='info'))throw Error('node cli.cjs [--match] pack INPUT OUTPUT [COVER.png] | unpack ARCHIVE OUTPUT | info ARCHIVE');
  if(dst&&fs.existsSync(dst))throw Error('Выберите новое имя. Файл уже существует.');
  const input=read(src,op==='pack'?128000000:289000000);
  let out;
  if(op==='pack'){
    out=np.pack(input,path.basename(src),cover?read(cover,32000000):null,undefined,mode);
    if(!np.same(np.unpack(out).data,input))throw Error('Ошибка проверки');
  }else if(op==='unpack')out=np.unpack(input).data;
  else{
    const {filename,bytes,size,codec}=np.parse(input);
    console.log(JSON.stringify({filename,codec,size,stored:bytes.length,total:input.length}));
  }
  if(out){
    fs.writeFileSync(dst,out,{flag:'wx'});
    console.log('OK:',input.length,'->',out.length,'bytes');
  }
}catch(e){console.error(e.message);process.exitCode=1}
