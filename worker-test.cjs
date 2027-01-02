const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('NeuroPixel.html','utf8');
const parts=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)];
assert.equal(parts.length,2);
new vm.Script(parts[1][1]);
let last;
const self={postMessage:(v,transfer)=>{last=structuredClone(v,{transfer})}};
vm.compileFunction(parts[0][1],['self'])(self);
function processFile(data){
  self.onmessage({data});assert(!last.err,last.err);return last.output;
}
const cover=new Uint8Array(fs.readFileSync('lake.png'));
for(const input of [new Uint8Array(),new Uint8Array(100000),new Uint8Array(require('crypto').randomBytes(1024))]){
  for(const method of ["NP1","NP1-M","NP1-M2","PCE","NP2","AUTO","MAX","MIX","DEDUP"]) for(const image of [null,cover]){
    const archive=processFile({input,name:'Архив тест 🚀',cover:image,read:false,method});
    const result=processFile({input:archive,read:true});
    assert.deepEqual(result,input);assert.equal(last.filename,'Архив тест 🚀');
  }
}
console.log('HTML worker roundtrips PASS');
if(process.argv.includes('--full')){
 const result=processFile({input:new Uint8Array(fs.readFileSync('Demo-100MB.png')),read:true});
 assert.deepEqual(result,new Uint8Array(require('./data.cjs')(100000000)));
 console.log('Demo file PASS');
 const next=processFile({input:new Uint8Array(fs.readFileSync('Demo-PCE-100MB.png')),read:true});
 assert.equal(last.algo,'PCE');assert.deepEqual(next,result);
 console.log('PCE demo file PASS');
}
