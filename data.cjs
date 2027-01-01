'use strict';
function logs(n) {
  const b=Buffer.alloc(n);
  let seed=298,offset=0;
  for(let i=0;offset<n;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const s=JSON.stringify({ts:1700000000+i,sensor:'unit-'+(i%127),value:((seed>>>12)%20000)/100,status:i%199===0?'warn':'ok',region:'central',firmware:'2.0.4'})+'\n';
    offset+=b.write(s,offset,undefined,'ascii');
  }
  return b;
}
module.exports=logs;
if(require.main===module)require('fs').writeFileSync(process.argv[2],logs(100000000),{flag:'wx'});
