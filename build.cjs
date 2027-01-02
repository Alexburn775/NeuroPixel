'use strict';
const fs=require('node:fs');
const get=p=>fs.readFileSync(__dirname+'/'+p,'utf8');
const codec=(file,name)=>'(()=>{'+get(file).replace("require('./tables.json')",'weightsTables').replace("require('./wasm/np2.json')",()=>get('wasm/np2.json').trim()).split('module.exports')[0]+'return '+name+';})()';
const core='const weightsTables='+get('tables.json')+';\n'+get('container.cjs')
.replace("require('./neural.cjs')",()=>codec('neural.cjs','code'))
.replace("require('./match.cjs')",()=>codec('match.cjs','matchCode'))
.replace("require('./match2.cjs')",()=>codec('match2.cjs','match2Code'))
.replace("require('./np2.cjs')",()=>codec('np2.cjs','np2'))
.replace("require('./pce.cjs')",()=>codec('pce.cjs','pce'))
.replace("require('./dictionary.cjs')",()=>codec('dictionary.cjs','dictionary'))
.replace("require('./planes.cjs')",()=>codec('planes.cjs','{transform,inverse,detectStride,HEADER,MAX_STRIDE}'))
.replace("require('./d5split.cjs')",()=>codec('d5split.cjs','createD5Split'))
.replace("require('./mix.cjs')",()=>codec('mix.cjs','createMix'))
.replace("require('./dedup.cjs')",()=>codec('dedup.cjs','createDedup'))
.replace("require('./select.cjs')",()=>codec('select.cjs','inspect')).split('module.exports')[0];
fs.writeFileSync(__dirname+'/NeuroPixel.html',get('interface.in').replace('__CORE__',()=>core));
