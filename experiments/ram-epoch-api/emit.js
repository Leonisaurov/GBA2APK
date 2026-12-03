"use strict";
const fs=require("node:fs"),path=require("node:path"),a=require("node:assert/strict"),base=0x08000000;
const bankAudit=require("../../tools/cpuset-bank-audit");
const asm=require("../../tools/arm"),{lower}=require("../../tools/java_backend");
const {attribute}=require("../ram-epoch-dataflow/audit");
function prepare(b){
 const report=attribute(b);
 if(report.reject)throw Error("RAM image proof refused: "+JSON.stringify(report.reject));
 return report.proofs.map(({image,identity,installer,installerIdentity},id)=>{
  const {source,control}=installer,{dest,bytes,tag:entry}=image;
  const q=bankAudit.classify(b,{source,dest,bytes,entryPoints:[entry],thumbEntry:!!(entry&1)},true);
  a.deepEqual(q.findings,[]);
  return {id:id+1,...installer,source,control,dest,bytes,entry,end:image.span[1],
    code:q.instructions.slice().sort((a,b)=>a.offset-b.offset),identity,installerIdentity};
 });
}
function emit(dir,b,plans){
const dest=plans[0].dest,bytes=plans[0].bytes,w=p=>b.readUInt32LE(p),h=p=>b.readUInt16LE(p);
const out=['package com.gba2apk.game;','import static com.gba2apk.game.Game.*;','final class EpochBank {'];
for(const p of plans)
 out.push("private static final EpochDescriptor D"+p.id+"=new EpochDescriptor("+
  [p.id,p.site+8,p.source,dest,p.control|0,p.end,p.base,...p.list,p.entry,JSON.stringify(p.identity),
   JSON.stringify(p.installerIdentity)].join(",")+");");
out.push('static void ensureRuntime(Game g){g.requireEpochRuntime(1);}',
 'static boolean registered(EpochDescriptor d){return d==D1||d==D2;}',
 'static boolean install(Game g,int id){ensureRuntime(g);return id==1?g.installExactEpoch(D1):id==2&&g.installExactEpoch(D2);}',
 "static boolean owns(int key){return (key&~1)>="+dest+"&&(key&~1)<"+(dest+bytes)+";}",
 'static int run(Game g,int key){ensureRuntime(g);',
 'if(g.R[15]!=(key&~1)||((g.CPSR&32)!=0)!=((key&1)!=0))return 0;',
 'if(g.hasEpoch(D1))return run0(g,key);if(g.hasEpoch(D2))return run1(g,key);',
 'g.unsupported("banco experimental RAM sin imagen válida");return 0;}');
for(const [i,p] of plans.entries()){
 out.push(`static int run${i}(Game g,int key){int[] R=g.R;switch(key){`);
 for(const [j,k] of p.code.entries()){
  const phys=dest+k.offset,s=p.source-base+k.offset,
    word=k.thumb?h(s):w(s),code=k.thumb?asm.translateThumb(word,phys,null):asm.translateARM(word,phys);
  a.ok(code);let source=lower(code.replace(/goto gba_dispatch;/g,'return;'),phys|Number(k.thumb));
  source=source.replace(/if\(g.endBlock\(\)\)return;/g,'return 1;');
  out.push(`case ${phys|Number(k.thumb)}:g.requireStartupCode(${dest},${p.end});`);
  if(!k.thumb)out.push(`R[15]=${phys+8};`);
  out.push(source);
  if(j!==p.code.length-1)out.push(`R[15]=${phys+k.width};return 1;`);
 }
 out.push('default:g.unsupported("modo o entrada no pertenecen a la imagen RAM activa");return 0;}}');
}
// Bank descriptor fingerprints include code provenance from compiler input,
// not the diagnostic runtime's placeholder RAM bytes.

for(const method of ['descriptor','installerDescriptor','size','key']){
 const type=method.endsWith('escriptor')?'String':'int';
 out.push(`static ${type} ${method}(int image){switch(image){`);
 for(const [i,p] of plans.entries()){
  const value=method==='key'?p.entry:method==='size'?p.end:
    JSON.stringify(method==="descriptor"?p.identity:p.installerIdentity);
  out.push(`case ${i+1}:return ${value};`);
 }
 out.push('default:throw new IllegalArgumentException("unknown epoch image");}}');
}
out.push('}');
fs.writeFileSync(path.join(dir,'EpochBank.java'),out.join('\n')+'\n');

}
module.exports={prepare,emit};
