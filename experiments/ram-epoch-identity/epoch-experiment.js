"use strict";
const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict'),base=0x08000000,dest=0x03002000;
const b=fs.readFileSync(process.argv[2]),dir=process.argv[3],w=p=>b.readUInt32LE(p),h=p=>b.readUInt16LE(p);
const crt=require(process.argv[4]+'/tools/crt-resource-audit'),bankAudit=require(process.argv[4]+'/tools/cpuset-bank-audit');
const asm=require(process.argv[4]+'/tools/arm'),{lower}=require(process.argv[4]+'/tools/java_backend');
const plans=crt.discoverArmStartupBanks(b);
a.equal(plans.length,2);
a.equal(w(0),0xea00002e); // original cold harness, no user ROM admission
for(const [i,p] of plans.entries()){
 const at=p.site-base;
 a.equal(p.dest,dest);a.equal(p.bytes,32);a.equal(p.control,i===0?0x84000008:0x80000010);
 a.equal(p.site,base+(i===0?0xe8:0x110));a.equal(w(at),0xe8890025);
 a.deepEqual(p.dma,{base:9,stm:[0,2,5],writeback:false});
 // Use actual terminated immediate-copy corridor, not the global address
 // list. Exact installer -> MOV argument -> literal entry -> ARM link -> BX.
 a.equal(w(at+4),i===0?0xe3a00007:0xe3a00009);
 const ldr=w(at+8);a.equal((ldr&0xfffff000)>>>0,0xe59fc000);
 a.equal(w(at+12),0xe1a0e00f);a.equal(w(at+16),0xe12fff1c);
 const entry=w(at+16+(ldr&4095));a.ok(entry===dest||entry===(dest|1));
 a.ok(p.entryPoints.includes(entry));if(i===0)a.equal(entry,dest|1);
 p.entry=entry;
 const q=bankAudit.classify(b,{...p,entryPoints:[entry],thumbEntry:!!(entry&1)},true);
 a.deepEqual(q.findings,[]);a.deepEqual(q.literals,[]);
 const ins=q.instructions.slice().sort((a,b)=>a.offset-b.offset),thumb=!!(entry&1),len=thumb?10:12;
 a.equal(ins.length,thumb?5:3);
 const source=p.source-base;
 for(let j=0;j<ins.length;j++){
  const k=ins[j];a.equal(k.offset,j*(thumb?2:4));a.equal(k.thumb,thumb);
  if(thumb){const op=h(source+k.offset);a.equal(j===2?op&0xff00:op,[0x2105,0x4348,0x2100,0x4048,0x4770][j]);}
  else {const op=w(source+k.offset);a.ok(j===0?op===0xe0800100:j===1?((op&0xffffff00)>>>0)===0xe2200000:op===0xe12fff1e);}
 }
 a.ok(b.subarray(source+len,source+32).every(q=>q===0));
 p.code=ins;p.end=len;
}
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
 out.push(`case ${i}:if(g.R[15]!=${p.site+8}||!g.writeProvenDmaRamStm(9,0,2,5,false,${p.source},${dest},0x${p.control.toString(16)},new int[]{0,${p.end}},new int[0],new int[0]))return false;g.experimentalRamImage=${i+1};g.experimentalRamSize=${p.end};return true;`);
}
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
const hash=require('node:crypto').createHash;
for(const method of ['descriptor','size','key']){
 const type=method==='descriptor'?'String':'int';
 out.push(`static ${type} ${method}(int image){switch(image){`);
 for(const [i,p] of plans.entries()){
  const value=method==='key'?p.entry:method==='size'?p.end:
    '"'+hash('sha256').update(JSON.stringify({
      schema:"epoch-bank-v1",installer:p.site,donor:p.source,base:p.dest,
      control:p.control,entry:p.entry,span:[0,p.end],
      instructionMap:p.code,donorCodeSha256:hash('sha256')
        .update(b.subarray(p.source-base,p.source-base+p.end)).digest('hex')
    })).digest('hex')+'"';
  out.push(`case ${i+1}:return ${value};`);
 }
 out.push('default:throw new IllegalArgumentException("unknown epoch image");}}');
}
out.push('}');
fs.writeFileSync(path.join(dir,'EpochBank.java'),out.join('\n')+'\n');
