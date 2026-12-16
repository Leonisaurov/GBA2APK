"use strict";
// Diagnostic preload for the synthetic Timer0 fixture only. Instrument the
// *actual* current guards in memory; leave the installed emitter unchanged.
const assert=require("node:assert/strict"),fs=require("node:fs"),
    Module=require("node:module"),path=require("node:path");
const file=path.resolve(__dirname,"../../tools/java_backend.js");
const mod=new Module(file,module);
mod.filename=file;mod.paths=Module._nodeModulePaths(path.dirname(file));
let source=fs.readFileSync(file,"utf8");
function inject(before,after){
    assert.equal(source.split(before).length,2,"Timer0 tracing anchor changed: "+before);
    source=source.replace(before,()=>after);
}
inject("const conditionalBlocks=new Set(), conditionalTargets=new Set();",`
  const trace=new Map();
  const traceCount={n:0};
  const traceRow=(b,detail)=>{
    if(!trace.has(b.key)||traceCount.n>=128)return;
    const row=trace.get(b.key);
    process.stdout.write("GBA_TIMER_CUT_GATE "+JSON.stringify({
      key:b.key,isa:b.key&1?"Thumb":"ARM",...row,...detail})+"\\n");
    traceCount.n++;
  };
  const conditionalBlocks=new Set(), conditionalTargets=new Set();`);
inject("if(!branch||branch.dest<=pc||!owners.has(branch.dest|isa))continue;",`
      if(branch&&branch.dest<pc){
        const owner=owners.get(branch.dest|isa);
        const actual=lower(b.lines[i+(isa?1:2)]||"",b.key).trim();
        const existing=trace.get(b.key);
        if(!existing)trace.set(b.key,{branch:pc,target:branch.dest,targetOwner:!!owner,
          exactLowering:actual===branch.code,backwardBranches:1,refillGate:"forward-only"});
        else existing.backwardBranches++;
      }
      if(!branch||branch.dest<=pc||!owners.has(branch.dest|isa))continue;`);
inject("if(!ok||parts.length<3||parts.length>40){out.push(b);continue;}",`
    if(!ok||parts.length<3||parts.length>40){
      traceRow(b,{cut:"block-shape",parts:parts.length});out.push(b);continue;
    }`);
inject("const bounds=new Set([0,parts.length]);\n    for(let j=0;j<parts.length&&ok;j++){\n      const p=parts[j],off=p.at-ROM",`
    const bounds=new Set([0,parts.length]);let lastPart=null;
    for(let j=0;j<parts.length&&ok;j++){
      lastPart=parts[j].at;
      const p=parts[j],off=p.at-ROM`);
inject("    if(!ok||cuts.length<3||cuts.slice(1,-1).some(j=>keys.has(parts[j].at|isa))){\n      out.push(b);continue;\n    }\n    for(let i=1;i<cuts.length;i++){\n      const begin=",`
    if(!ok||cuts.length<3||cuts.slice(1,-1).some(j=>keys.has(parts[j].at|isa))){
      traceRow(b,{cut:!ok?"instruction-shape":cuts.length<3?"no-read-cut":"owned-cut",
        at:lastPart,overlap:join>0?parts[join]?.at??null:null,conditionalRefill});
      out.push(b);continue;
    }
    traceRow(b,{cut:"admitted",conditionalRefill});
    for(let i=1;i<cuts.length;i++){
      const begin=`);
mod._compile(source,file);
require.cache[file]=mod;
