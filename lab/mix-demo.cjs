'use strict';
// Run from the repository root. Write one local sample only if it does not exist.
const fs=require('node:fs'),assert=require('node:assert/strict');
const np=require('../container.cjs'),source=require('./stage4.cjs')('mixed');
const packed=np.pack(source,'mixed',null,null,'MIX');
const {data,codec,segments}=np.unpack(packed);
assert(source.equals(data));assert.equal(codec,'MIX');
console.table(segments);
console.log('NPA',packed.length,'bytes');
if(process.argv[2])fs.writeFileSync(process.argv[2],packed,{flag:'wx'});
