'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const [input,output]=process.argv.slice(2);
let src=fs.readFileSync(input,'utf8');
function once(before,after){
 assert.equal(src.split(before).length,2,before);
 src=src.replace(before,after);
}
// Read-only observer on an isolated compiler copy. This is not exposed in the
// normal compiler or Factory and no generated preview is executed or shipped.
once('  const abiCallbacks=new Set(', [
 '  const retainedPreview=process.argv.includes("--experimental-retained-preview");',
 '  if(retainedPreview&&(!javaDir||!auditPath||!noCartridge||!profile||',
 '      Object.keys(profile).some(k=>k!=="seeds"&&k!=="relocations")||',
 '      !Array.isArray(profile.seeds)||profile.seeds.length||',
 '      !Array.isArray(profile.relocations)||profile.relocations.length))',
 '    throw Error("retained preview requires strict blank profile and audit");',
 '  const retainedPreviewRoots=retainedPreview?require("./retained-preview-plan")(rom):[];',
 '  const abiCallbacks=new Set(',
].join('\n'));
once('  const callbackEdges=[];', [
 '  for(const root of retainedPreviewRoots)abiCallbacks.add(root);',
 '  const callbackEdges=[];',
].join('\n'));
once('    const aliases=blocks.filter(b=>b.aliasOf!==undefined);', [
 '    if(process.argv.includes("--experimental-retained-preview")){',
 '      const references=require("./retained-preview-plan").references(rom);',
 '      const roots=references.map(x=>x.target);',
 '      summary.retainedTranslationPreview={roots,references,emittedKeys:blocks.filter(b=>b.aliasOf===undefined).map(b=>b.key),entryKeys:roots.filter(k=>blocks.some(b=>b.key===k&&b.aliasOf===undefined)),',
 '        authority:"none; generated preview must not be installed or executed"};',
 '    }',
 '    const aliases=blocks.filter(b=>b.aliasOf!==undefined);',
].join('\n'));
fs.writeFileSync(output,src);
