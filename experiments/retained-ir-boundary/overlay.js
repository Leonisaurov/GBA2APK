'use strict';
const fs=require('node:fs'), assert=require('node:assert/strict');
const [input,output]=process.argv.slice(2);
let s=fs.readFileSync(input,'utf8');
function replace(before,after){
  assert.equal(s.split(before).length,2,before);
  s=s.replace(before,after);
}
replace('  const auditExternal=[],auditPredicatedArms=[];',
        '  const auditExternal=[],auditPredicatedArms=[],retainedStoreEffects=[],retainedLoadEffects=[];');
const fmt='      lines.push('+String.fromCharCode(96)+'  '+String.fromCharCode(36)+'{c.replace(/goto gba_dispatch;/g, "return;")}'+String.fromCharCode(96)+');\n      if(auditPath&&(half&0xff00)===0xdf00)';
replace(fmt,'      if(auditPath&&c===original){\n'+
        '        const effect=require("./retained-effects")(half,a,key);\n'+
        '        if(effect.kind==="store")retainedStoreEffects.push(effect);\n'+
        '        if(effect.kind==="load")retainedLoadEffects.push(effect);\n'+
        '      }\n'+fmt);
replace('  blocks.push({ key, lines, ninstr:', '  blocks.push({ key, lines, retainedStoreEffects, retainedLoadEffects, ninstr:');
const mark='    const aliases=blocks.filter(b=>b.aliasOf!==undefined);';
assert.equal(s.split(mark).length,2);
fs.writeFileSync(output,s.replace(mark,`
    // Experimental observer only: do not change selection or emission.
    summary.retainedFixtureBoundary=blocks.map(b=>({
      key:b.key,alias:b.aliasOf!==undefined,
      storeEffects:b.aliasOf===undefined?b.retainedStoreEffects:[],
      loadEffects:b.aliasOf===undefined?b.retainedLoadEffects:[],
      instructions:b.lines.flatMap(l=>{
        const m=/^ *\\/\\* 0x([0-9a-f]+): (.*?) \\*\\/$/.exec(l);
        return m?[{pc:parseInt(m[1],16),display:m[2]}]:[];
      }),
      successors:b.succs?.map(t=>({key:keyAt(t.addr,t.thumb),source:t.auditDirect?.site,route:t.auditRoute})),
      exit:b.auditExit,
      literalReads:b.auditLiteralReads
    }));
`+mark));
