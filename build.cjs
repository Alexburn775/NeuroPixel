'use strict';
const fs=require('node:fs');
const get=p=>fs.readFileSync(__dirname+'/'+p,'utf8');
const codec=(file,name)=>'(()=>{'+get(file).replace("require('./tables.json')",'weightsTables').split('module.exports')[0]+'return '+name+';})()';
const core='const weightsTables='+get('tables.json')+';\n'+get('container.cjs')
.replace("require('./neural.cjs')",()=>codec('neural.cjs','code'))
.replace("require('./match.cjs')",()=>codec('match.cjs','matchCode')).split('module.exports')[0];
fs.writeFileSync(__dirname+'/NeuroPixel.html',get('interface.in').replace('__CORE__',()=>core));
