'use strict';
const fs=require('node:fs'),path=require('node:path');
const np=require('./container.cjs');
const folder=require('./folder.cjs');
const args=process.argv.slice(2);
const modes={'--dedup':'DEDUP','--mix':'MIX','--match':'NP1-M','--match2':'NP1-M2','--np1':'NP1','--np2':'NP2','--pce':'PCE','--max':'MAX','--auto':'AUTO'};
const usage='node cli.cjs [--auto|--np1|--match|--match2|--np2|--pce|--mix|--dedup|--max] pack INPUT OUTPUT [COVER.png] | unpack ARCHIVE OUTPUT | info ARCHIVE | folder-pack SOURCE_DIR ARCHIVE.npf [--folder-max] | folder-unpack ARCHIVE.npf DEST_DIR | folder-info ARCHIVE.npf';
function read(p,limit){
  if(!fs.statSync(p).isFile()||fs.statSync(p).size>limit)throw Error('Размер файла вне лимита');
  return fs.readFileSync(p);
}
async function folderCommand(op,rest){
  const clean=rest.filter((value,index,all)=>value!=='--folder-max'&&(!value.startsWith('--')||all.indexOf(value)!==index));
  const unknown=rest.filter(value=>value.startsWith('--')&&value!=='--folder-max');
  if(unknown.length)throw Error(usage);
  if(op==='folder-pack'){
    if(clean.length!==2)throw Error(usage);
    const result=await folder.packFolder(clean[0],clean[1],{mode:rest.includes('--folder-max')?'MAX':'AUTO'});
    console.log(JSON.stringify(result));
    console.log('OK:',result.sourceBytes,'->',result.archiveBytes,'bytes');
    return;
  }
  if(op==='folder-unpack'){
    if(clean.length!==2||rest.includes('--folder-max'))throw Error(usage);
    const result=await folder.unpackFolder(clean[0],clean[1]);
    console.log(JSON.stringify(result));
    console.log('OK:',result.bytes,'bytes');
    return;
  }
  if(op==='folder-info'){
    if(clean.length!==1||rest.includes('--folder-max'))throw Error(usage);
    console.log(JSON.stringify(await folder.folderInfo(clean[0])));
    return;
  }
  throw Error(usage);
}
async function main(){
  const [first,...rest]=args;
  if(['folder-pack','folder-unpack','folder-info'].includes(first)){
    await folderCommand(first,rest);
    return;
  }
  const mode=Object.hasOwn(modes,args[0])?modes[args.shift()]:'AUTO';
  const [op,src,dst,cover]=args;
  if(!src||!['pack','unpack','info'].includes(op)||(!dst&&op!=='info'))throw Error(usage);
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
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
