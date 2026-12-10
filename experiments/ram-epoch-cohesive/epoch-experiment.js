"use strict";
const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict'),base=0x08000000,dest=0x03002000;
const b=fs.readFileSync(process.argv[2]),dir=process.argv[3],w=p=>b.readUInt32LE(p),h=p=>b.readUInt16LE(p);
const bankAudit=require(process.argv[4]+'/tools/cpuset-bank-audit');
const asm=require(process.argv[4]+'/tools/arm'),{lower}=require(process.argv[4]+'/tools/java_backend');
const report=require("../ram-epoch-attribution/audit").attribute(b);
a.equal(report.reject,null);
const plans=report.proofs.map(({image,identity,installer,installerIdentity})=>{
 const {source,site,control}=installer,{dest,bytes,tag:entry}=image;
 const q=bankAudit.classify(b,{source,dest,bytes,entryPoints:[entry],thumbEntry:!!(entry&1)},true);
 a.deepEqual(q.findings,[]);
 return {source,site,control,dest,bytes,entry,end:image.span[1],code:q.instructions.slice().sort((a,b)=>a.offset-b.offset),identity,installerIdentity};
});
a.ok(plans.every(p=>p.dest===dest&&p.bytes===32));
for(const file of fs.readdirSync(dir).filter(s=>/^JavaBlock\d+\.java$/.test(s))){
 const p=path.join(dir,file);let java=fs.readFileSync(p,'utf8');
 for(const [i,m] of plans.entries()){
  const pc=(m.site+8).toString(16),line=`R[15] = 0x${pc};\n  if (g.cond(0xe)) { g.jblock(8, 9, 37);  }`;
  if(java.includes(line)){
   a.equal(java.split(line).length,2);
   java=java.replace(line,`R[15] = 0x${pc};\n  if(!EpochBank.install(g,${i}))g.jblock(8, 9, 37);`);
   m.installed=true;
  }
 }
 fs.writeFileSync(p,java);
}
a.ok(plans.every(p=>p.installed));
const program=path.join(dir,'Program.java');let java=fs.readFileSync(program,'utf8');
a.ok(java.includes('static int run(Game g,int k) {return '));
java=java.replace('static int run(Game g,int k) {return ','static int run(Game g,int k) {if((k&~1)>=0x03002000&&(k&~1)<0x03002020)return EpochBank.run(g,k);return ');
fs.writeFileSync(program,java);
const out=['package com.gba2apk.game;','import static com.gba2apk.game.Game.*;','final class EpochBank {',
 'static boolean install(Game g,int id){if(!Program.NO_CARTRIDGE||id<0||id>=2)return false;switch(id){'];
for(const [i,p] of plans.entries()){
 out.push(`case ${i}:return g.installExactEpoch(${i+1},${p.site+8},${p.source},${dest},0x${p.control.toString(16)},${p.end});`);
}
out.push('default:return false;}}',
 'static boolean matches(int image,int pc,int src,int dst,int ctl,int end){switch(image){');
for(const [i,p] of plans.entries())
 out.push(`case ${i+1}:return pc==${p.site+8}&&src==${p.source}&&dst==${dest}&&ctl==0x${p.control.toString(16)}&&end==${p.end};`);
out.push('default:return false;}}','static int run(Game g,int key){',
 'if(g.R[15]!=(key&~1)||((g.CPSR&32)!=0)!=((key&1)!=0))return 0;',
 'switch(g.experimentalRamImage){');
for(const [i,p] of plans.entries()){
 out.push(`case ${i+1}:return run${i}(g,key);`);
}
out.push('default:g.unsupported("banco experimental RAM sin imagen válida");return 0;}}');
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
