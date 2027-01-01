const fs=require('node:fs');
const get=p=>fs.readFileSync(__dirname+'/'+p,'utf8');
const core=get('neural.cjs').replace("require('./tables.json')",get('tables.json')).split('module.exports')[0]+
get('container.cjs').replace("const neural=require('./neural.cjs');","const neural=code;").split('module.exports')[0];
fs.writeFileSync(__dirname+'/NeuroPixel.html',get('interface.in').replace('__CORE__',()=>core));
