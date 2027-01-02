'use strict';
// Run the exact scripts from the generated HTML under Node's Web APIs.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'Open-Word.html'),'utf8');
const parts=[...src.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
assert.equal(parts.length,2);
const elements=new Map();
const document={getElementById(id){
  if(!elements.has(id))elements.set(id,{classList:{add(){},remove(){}}});
  return elements.get(id);
}};
const ui=new Function('document',parts.join('\n')+'\nreturn {openFile,readNPX};')(document);
const read=name=>new Uint8Array(fs.readFileSync(name));
async function main(){
  const b=read(path.join(__dirname,'Demo-Word.png'));
  await ui.openFile(new Blob([b],{type:'image/png'}));
  const el=id=>document.getElementById(id);
  assert(!el('ok').hidden&&!el('photo').hidden&&!el('pick').disabled);
  assert.equal(el('save').download,'NeuroPixel.docx');
  const doc=await (await fetch(el('save').href)).arrayBuffer();
  const sha=require('node:crypto').createHash('sha256').update(Buffer.from(doc)).digest('hex');
  assert.equal(sha,'629f18c108ba99aab66cc880e66ba73bd8616ee3cf6f8c4b768042b5c4bb1b3f');
  for(const a of [b.subarray(1),b.subarray(0,-1),read(path.join(__dirname,'../../lake.png'))]){
    await ui.openFile(new Blob([a]));assert(el('ok').hidden&&!el('pick').disabled);
  }
  if(process.argv[2]){
    const data=await ui.readNPX(read(process.argv[2]));
    assert(Buffer.from(data.doc).equals(fs.readFileSync(process.argv[3])));
  }
  console.log('PASS HTML scripts in Node');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
