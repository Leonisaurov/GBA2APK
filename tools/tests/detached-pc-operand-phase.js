"use strict";
// Authored ISA fixtures. Catalog and expectations are independent of the
// production decoder. The real CLI generates Java, then the input is deleted.
const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const assert=require("node:assert/strict");
const {execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../..");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-pc-operand-phase-"));
const base=0x08000000, initialFlags=0xb0000000, input=0x7fffffff;
const mask=0xffffffffn, i32=x=>Number(BigInt.asUintN(32,x));
const nz=x=>(x===0?0x40000000:0)+(x>=0x80000000?0x80000000:0);
const plus=(a,b)=>{
    const n=BigInt(a)+BigInt(b),s=BigInt.asIntN(32,BigInt(a))+BigInt.asIntN(32,BigInt(b)),x=i32(n);
    return [x,nz(x)+(n>mask?0x20000000:0)+(s!==BigInt.asIntN(32,s)?0x10000000:0)];
};
const lsl=(v,s)=>s===0?[v,initialFlags&0x20000000]:
    [s>=32?0:i32(BigInt(v)<<BigInt(s)),s>32?0:Number(BigInt(v)>>BigInt(32-s)&1n)*0x20000000];

try{
    const rom=Buffer.alloc(0x900), seeds=[], rows=[];
    rom.writeUInt32LE(0xea00006e,0); // ARM reset to unrelated closed loop.
    rom.writeUInt32LE(0xeafffffe,0x1c0);rom[0xb2]=0x96;
    function arm(off,ins,rs,oracle,execute=true){
        rom.writeUInt32LE(ins>>>0,off);rom.writeUInt32LE(0xeafffffe,off+4);
        const pc=base+off;
        seeds.push(pc);
        for(const amount of rs){
            const [value,flags]=execute?oracle(pc,amount):[0x12345678,initialFlags];
            rows.push([pc,0x1f,2,amount,value,flags+0x1f]);
        }
    }
    function thumb(off,ins,rd,oracle){
        rom.writeUInt16LE(ins,off);rom.writeUInt16LE(0xe7fe,off+2);
        const pc=base+off;
        seeds.push(pc+1);
        rows.push([pc+1,0x3f,rd,0,oracle(pc),initialFlags+0x3f]);
    }
    const amounts=[0,1,2,31,32,33,0x100,0x1ff];
    for(const a of [0x240,0x580]){
        const move=(v,s)=>{const [x,c]=lsl(v,s);return [x,nz(x)+c+(initialFlags&0x10000000)];};
        arm(a,    0xe1b0208f,[0],(pc)=>move(pc+8,1)); // MOVS r2,pc,LSL #1.
        arm(a+16, 0xe1b0211f,amounts,(pc,s)=>move(pc+12,s&255)); // MOVS r2,pc,LSL r1.
        arm(a+32, 0xe09f2080,[0],(pc)=>plus(pc+8,lsl(input,1)[0])); // ADDS r2,pc,r0,LSL #1.
        arm(a+48, 0xe09f2110,amounts,(pc,s)=>plus(pc+12,lsl(input,s&255)[0]));
        arm(a+64, 0xe09f211f,amounts,(pc,s)=>plus(pc+12,lsl(pc+12,s&255)[0]));
        arm(a+80, 0x01b0211f,amounts,undefined,false); // EQ skipped with Z clear.
        for(const [d,hs] of [[96,0],[114,2]]){
            assert.equal((a+d)%4,hs);
            thumb(a+d,  0x46f8,8,(pc)=>pc+4); // MOV r8,pc, no word alignment.
            thumb(a+d+4,0x44f8,8,(pc)=>i32(BigInt(input)+BigInt(pc+4)));
            thumb(a+d+8,0xa203,2,(pc)=>((pc+4)&~3)+12); // ADR does align.
        }
    }
    const cart=path.join(tmp,"fixture.gba"), profile=path.join(tmp,"profile.json");
    fs.writeFileSync(cart,rom);
    fs.writeFileSync(profile,JSON.stringify({seeds:seeds.map(x=>"0x"+x.toString(16)),relocations:[]}));
    const generated=path.join(tmp,"generated"), classes=path.join(tmp,"classes");
    execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),cart,"384",
        "--java-dir",generated,"--profile",profile,"--no-cartridge"],{cwd:tmp,stdio:"pipe"});
    fs.unlinkSync(cart);
    const cases=path.join(tmp,"cases.txt"), java=process.env.JAVA||"java",driver=path.join(tmp,"CheckPcOperandPhase.java");
    fs.writeFileSync(cases,rows.map(v=>v.map(x=>x.toString(16)).join(" ")).join("\n")+"\n");
    fs.writeFileSync(driver,`
package com.gba2apk.game;
import java.nio.file.*;
final class CheckPcOperandPhase {
  public static void main(String[] args) throws Exception {
    if(!Program.NO_CARTRIDGE)throw new AssertionError("runtime cartridge required");
    Game g=new Game(new byte[0]); int count=0;
    for(String line:Files.readAllLines(Paths.get(args[0]))) {
      String[] words=line.split(" ");int[] v=new int[words.length];
      for(int i=0;i<v.length;i++)v[i]=Integer.parseUnsignedInt(words[i],16);
      g.R[0]=0x7fffffff;g.R[1]=v[3];g.R[2]=0x12345678;
      g.R[8]=0x7fffffff;g.CPSR=0xb0000000|v[1];
      if(Program.run(g,v[0])==0||g.R[v[2]]!=v[4]||g.CPSR!=v[5])
        throw new AssertionError(line+" observed "+Integer.toHexString(g.R[v[2]])+" "+Integer.toHexString(g.CPSR));
      count++;
    }
    System.out.println("PASS "+count+" detached ARM/Thumb PC operand and status vectors across two relocations");
  }
}`);
    const src=d=>fs.readdirSync(d).filter(f=>f.endsWith(".java")).map(f=>path.join(d,f));
    execFileSync(java,["-Xmx380m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...src(generated),...src(path.join(root,"java/src/com/gba2apk/game")),driver],{stdio:"inherit"});
    execFileSync(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.CheckPcOperandPhase",cases],{cwd:tmp,stdio:"inherit"});
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
