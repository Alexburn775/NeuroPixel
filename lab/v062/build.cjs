'use strict';
const fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,f),'utf8');
const code=read('emit.cjs').split('module.exports=')[0]+read('read.js');
const digest=require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(__dirname,'Demo-Word.png'))).digest('hex');
const html=read('reader.in').replace('__CODE__',()=>code).replace('__HASH__',digest);
if(process.argv.includes('--check'))require('node:assert/strict').equal(read('Open-Word.html'),html);
else fs.writeFileSync(path.join(__dirname,'Open-Word.html'),html);
