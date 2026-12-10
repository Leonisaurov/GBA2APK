"use strict";

// Independent mGBA behavioral oracle: GBAStoreMultiple retains low SRAM
// address bits and STORE_SRAM selects that byte, unlike ordinary RAM.
// https://github.com/mgba-emu/mgba/blob/master/src/gba/memory.c
// Neither empty lists nor transfers across bus regions are inferred here.
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync,spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),temp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-multistore-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const javaFiles=d=>fs.readdirSync(d).filter(x=>x.endsWith(".java")).map(x=>path.join(d,x));
function fixture(offset,mutate=false){
    const d=fs.mkdtempSync(path.join(temp,"run-")),gen=path.join(d,"gen"),classes=path.join(d,"classes");
    const rom=Buffer.alloc(0x900),seeds=[];
    rom.writeUInt32LE(0xea00002e,0);rom[0xb2]=0x96;rom.writeUInt32LE(0xeafffffe,0xc0);
    rom.write("SRAM_V113",0x800,"ascii");
    // STMIA r3!,{r0,r2,r5}; STMIA r1!,{r1,r4,r6};
    // STMIA r5!,{r0,r2,r5}; PUSH {r0,r2,r5}; PUSH {r0,r2,r5,lr}.
    [0xc325,0xc152,0xc525,0xb425,0xb525].forEach((op,i)=>{
        const p=offset+8*i;
        rom.writeUInt16LE(mutate&&i===0?0x46c0:op,p);
        rom.writeUInt16LE(0x4738,p+2); // BX R7, leaving LR as store data.
        seeds.push(0x08000001+p);
    });
    const input=path.join(d,"fixture.gba"),profile=path.join(d,"profile.json");
    fs.writeFileSync(input,rom);fs.writeFileSync(profile,JSON.stringify({seeds,relocations:[]}));
    execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),input,"104",
        "--java-dir",gen,"--profile",profile,"--no-cartridge"],{stdio:"pipe"});
    fs.unlinkSync(input);
    const probe=path.join(d,"MultiStoreLanes.java");
    fs.writeFileSync(probe,`
package com.gba2apk.game;
final class MultiStoreLanes {
  static final int[] KEY={${seeds.join(",")}};
  static final int[] BASE={3,1,5,13,13};
  static final int[][] LIST={{0,2,5},{1,4,6},{0,2,5},{0,2,5},{0,2,5,14}};
  static int cases, assertions;
  static void eq(String label,int actual,int expected){
    if(actual!=expected)throw new AssertionError(label+" actual="+Integer.toHexString(actual)+" expected="+Integer.toHexString(expected));
    assertions++;
  }
  public static void main(String[] args){
    for(int region:new int[]{0x0e000380,0x0e8f0380,0x0f000380,0x0f7f0380,0x02040380,0x03008380,0x05000780,0x06020380,0x07000780})
    for(int job=0;job<LIST.length;job++)
    for(int lane=0;lane<4;lane++){
      Game g=new Game(new byte[0]);
      int start=region+lane, n=LIST[job].length, startReg=job<3?start:start+4*n, finalReg=job<3?start+4*n:start;
      boolean save=(region>>>24)>=14;
      byte[] oracle=g.save(); java.util.Arrays.fill(oracle,(byte)0x99); g.loadSave(oracle);
      if(!save)for(int i=-4;i<=4*n;i+=4)g.ww(region+i,0x199d59d7);
      for(int r=0;r<15;r++)g.R[r]=0x81726354+0x01020102*r;
      g.R[BASE[job]]=startReg;
      g.R[7]=0x080000c0;
      g.R[15]=KEY[job]&~1;
      g.CPSR=0xa000003f;
      int[] original=g.R.clone();
      if(Program.run(g,KEY[job])<=0)throw new AssertionError("missing translated store");
      // Inspect memory first so the mutation and old alignment fault
      // cannot be mistaken for a control-transfer failure.
      for(int i=0;i<n;i++){
        int r=LIST[job][i],value=(job==2&&r==BASE[job]&&i>0)?finalReg:original[r];
        if(save){
          int addr=(start+4*i)&65535;
          oracle[addr]=(byte)(value>>>(lane*8));
          eq("SRAM lane job="+job+" lane="+lane,g.save()[addr]&255,oracle[addr]&255);
        }else eq("ordinary word job="+job,g.rw(region+4*i),value);
      }
      if(save){
        if(!java.util.Arrays.equals(g.save(),oracle))throw new AssertionError("unexpected SRAM collateral");
      }else{
        eq("left guard",g.rw(region-4),0x199d59d7);
        eq("right guard",g.rw(region+4*n),0x199d59d7);
      }
      eq("writeback",g.R[BASE[job]],finalReg);
      eq("return",g.R[15],0x080000c0);
      eq("flags and ARM return state",g.CPSR,0xa000001f);
      for(int r=0;r<15;r++)if(r!=BASE[job])eq("unchanged register",g.R[r],original[r]);
      cases++;
    }
    System.out.println("PASS "+cases+" detached Thumb multiple stores, "+assertions+" lane/word/state assertions");
  }
}
`);
    execFileSync(java,["-Xmx380m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...javaFiles(gen),...javaFiles(path.join(root,"java/src/com/gba2apk/game")),probe],{stdio:"pipe"});
    const r=spawnSync(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.MultiStoreLanes"],{encoding:"utf8"});
    if(r.error)throw r.error;
    if(mutate){
        if(r.status!==1||!r.stderr.includes("AssertionError: SRAM lane job=0 lane=0"))
            throw Error("unexpected mutation result: "+r.stderr);
    }else{
        if(r.status!==0)throw Error(r.stderr);
        process.stdout.write(r.stdout);
    }
}
try{
    fixture(0x180);fixture(0x4c2);fixture(0x4c2,true);
    console.log("PASS Thumb STMIA-to-NOP mutation rejected");
}finally{fs.rmSync(temp,{recursive:true,force:true});}
