"use strict";
const assert=require('node:assert/strict'),fs=require('node:fs');
const ROM=0x08000000;
const slices=[
 [0x00,[0xb5f0,0xaf03,0xb082,0x0016,0x2a0f,0xd80f]],
 [0x2c,[0x78cb,0x70c3,0x788b,0x7083,0x784b,0x7043,0x780b,0x7003,
  0x2303,0x400b,0x2404,0x1ae5,0x194a,0x9000,0x1944,0x9601,0x1b75,0x08ad,
  0xca40,0x7026,0x0e33,0x70e3,0x0c33,0x70a3,0x0a33,0x7063,0x1d24,0x1e6d,0xd1f4,
  0x9801,0x1f02,0x5c8b,0x9800,0x5483,0x1880,0x1889,0x78ca,0x70c2,0x788a,0x7082,0xe029]],
 [0xd2,[0x7849,0x7041,0xb002,0xbcf0,0xbc01,0x4700]]];
function proof(b,p){
 const h=x=>b.readUInt16LE(x),w=x=>b.readUInt32LE(x),imm=(x,r)=>{
  const op=h(x);if((op&0xff00)!==(0x4800|(r<<8)))throw Error();
  const slot=((x+4)&~3)+(op&255)*4;return [slot,w(slot)];
 };
 try{
  const [[endAt,end],[dstAt,dst],[srcAt,src]]=[imm(p,1),imm(p+2,0),imm(p+10,1)];
  if(h(p+4)!==0x4288||h(p+6)!==0xd203||h(p+8)!==0x1a0a)return null;
  const hi=h(p+12),lo=h(p+14),j=p+16+((hi<<21>>21)<<12)+((lo&2047)<<1);
  if((hi&0xf800)!==0xf000||(lo&0xf800)!==0xf800)return null;
  const n=end-dst,off=src-ROM;
  if(n<16||n>4096||dst<0x02000000||end>0x02040000||off<0xc0||off+n>b.length)return null;
  const changed=[[p,p+16],[endAt,endAt+4],[dstAt,dstAt+4],[srcAt,srcAt+4],[j,j+0xde],[off,off+n]];
  for(let i=0;i<changed.length;i++)for(let l=0;l<i;l++){
   if(changed[i][0]<changed[l][1]&&changed[l][0]<changed[i][1])return null;
  }
  if(!slices.every(([at,ops])=>ops.every((v,i)=>h(j+at+i*2)===v)))return null;
  const prologue=[3,2,1,0],head=4-(src&3),bulk=[],tail=[n-4,n-1,n-2,n-3];
  for(let i=0;i<((n-head)>>>2);i++)bulk.push(head+4*i);
  const reads=prologue.map(at=>[at,1]).concat(bulk.map(at=>[at,4]),tail.map(at=>[at,1]));
  const order=prologue.concat(bulk.flatMap(x=>[x,x+3,x+2,x+1]),tail);
  if(reads.some(([at,width])=>at<0||at+width>n||(width===4&&((src+at)&3)))||
     new Set(order).size!==n)return null;
  return {src,dst,n,reads,order,bytes:[...b.subarray(off,off+n)],ret:(ROM+p+16)|1};
 }catch{return null;}
}
if(process.argv[2]==='--inspect'){
 const plan=proof(fs.readFileSync(process.argv[3]),Number(process.argv[4]));
 assert.ok(plan);console.log('bound original caller',plan.n,'bytes:',plan.reads.filter(r=>r[1]===4).length,'aligned words; final stores', plan.order.slice(-4),'return',plan.ret.toString(16));
}else{
// Four independent relocated synthetic images: aligned long exact, aligned/unaligned
// non-multiples of four, and the minimum long path. No actual demo data.
for(const [i,n,misalign] of [[0,212,0],[1,17,0],[2,31,1],[3,16,3]]){
 const b=Buffer.alloc(2048),p=0xc0+i*0x12,j=0x200+i*0x20,pool=(p+0x18)&~3,
     off=0x601+i*0x20+((misalign+3)&3),dst=0x02000101+i*17;
 const h=(x,v)=>b.writeUInt16LE(v,x),w=(x,v)=>b.writeUInt32LE(v,x);
 const lit=(x,r,l)=>h(x,0x4800|r<<8|((l-((x+4)&~3))/4));
 lit(p,1,pool);lit(p+2,0,pool+4);h(p+4,0x4288);h(p+6,0xd203);h(p+8,0x1a0a);lit(p+10,1,pool+8);
 let d=j-(p+16);h(p+12,0xf000|(d>>12&2047));h(p+14,0xf800|(d>>1&2047));
 w(pool,dst+n);w(pool+4,dst);w(pool+8,ROM+off);
 for(const [start,ops] of slices)ops.forEach((v,k)=>h(j+start+k*2,v));
 for(let k=0;k<n;k++)b[off+k]=(i*47+k*11)&255;
 const plan=proof(b,p);assert.ok(plan);assert.equal(plan.src&3,misalign);
 assert.deepEqual(plan.order.slice(0,4),[3,2,1,0]);assert.deepEqual(plan.order.slice(-4),[n-4,n-1,n-2,n-3]);
 if(i===0){assert.equal(plan.reads.filter(r=>r[1]===4).length,52);assert.deepEqual(plan.order.slice(-8),[208,211,210,209,208,211,210,209]);}
 for(const op of [
 z=>z.writeUInt16LE(0xd80e,j+10), z=>z.writeUInt16LE(0x700a,j+0x2e),
 z=>z.writeUInt16LE(0xca80,j+0x50),z=>z.writeUInt16LE(0xd1f3,j+0x64),
 z=>z.writeUInt16LE(0x1f42,j+0x68),z=>z.writeUInt16LE(0xbc02,j+0xda),
 z=>z.writeUInt32LE(dst+15,pool),z=>z.writeUInt32LE(ROM+b.length-n+1,pool+8),
 z=>z.writeUInt32LE(ROM+j,pool+8),z=>z.writeUInt16LE((b.readUInt16LE(p+14)+1)&0xffff,p+14)
 ]){const q=Buffer.from(b);op(q);assert.equal(proof(q,p),null);}
 const lines=plan.order.map(at=>`g.wb(${dst+at},(byte)${plan.bytes[at]});`).join('\n');
 fs.writeFileSync(process.argv[2]+`/MixedLength${i}.java`,`package com.gba2apk.game;
 final class MixedLength${i} {
 public static void main(String[] args){
  if(!Program.NO_CARTRIDGE)throw new AssertionError();
  Game g=new Game(new byte[0]);
  g.wb(${dst-1},(byte)0xa5); g.wb(${dst+n},(byte)0x5a);
  ${lines}
  for(int i=0;i<${n};i++)if(g.rb(${dst}+i)!=((${i}*47+i*11)&255))throw new AssertionError("payload "+i);
  if(g.rb(${dst-1})!=0xa5||g.rb(${dst+n})!=0x5a)throw new AssertionError("range");
  for(int p:new int[]{${ROM+off-1},${ROM+off},${ROM+off+n}}) {
   try { g.rb(p);throw new AssertionError("ROM unexpectedly readable"); }
   catch(IllegalStateException e){if(!e.getMessage().contains("lectura de cartucho no traducida"))throw e;}
  }
  System.out.println("PASS ${n} bytes copied; source alignment ${misalign}, untouched guards, ROM unreadable");
 }
 }`);
}
console.log('PASS 40 mutated callers, bulk and tail operations rejected');
}
