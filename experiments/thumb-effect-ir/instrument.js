'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const [source,dest]=process.argv.slice(2);
let js=fs.readFileSync(source,'utf8');
function edit(s,t){assert.equal(js.split(s).length,2,s);js=js.replace(s,t);}
edit('  const auditExternal=[],auditPredicatedArms=[];',
  '  const auditExternal=[],auditPredicatedArms=[],effectRows=[];');
edit('      const asm = disasmThumb(half, a, next);',
  "      const capturedEffect=require('./effects')(half,a,key);\n"+
  "      effectRows.push({...capturedEffect,kind:'unknown',reason:'not-confirmed-by-ordinary-lowering'});\n"+
  "      const asm = disasmThumb(half, a, next);");
edit('      lines.push(`  /* 0x${a.toString(16)}: ${asm} */`);\n      lines.push(`  ${c.replace(/goto gba_dispatch;/g, "return;")}`);\n      if(auditPath&&(half',
  '      effectRows[effectRows.length-1]=c===original?capturedEffect:{...capturedEffect,kind:"unknown",reason:"changed-lowering"};\n'+
  '      lines.push(`  /* 0x${a.toString(16)}: ${asm} */`);\n      lines.push(`  ${c.replace(/goto gba_dispatch;/g, "return;")}`);\n      if(auditPath&&(half');
edit('  blocks.push({ key, lines, ninstr:', '  blocks.push({ key, lines, effectRows, ninstr:');
edit('    const aliases=blocks.filter(b=>b.aliasOf!==undefined);',
  '    summary.thumbEffectFixture=blocks.flatMap(b=>(b.effectRows??[]).filter(x=>x.block===b.key));\n'+
  '    const aliases=blocks.filter(b=>b.aliasOf!==undefined);');
fs.writeFileSync(dest,js);
