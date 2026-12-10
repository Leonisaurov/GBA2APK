"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-loadlanes-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
function run(offset){
    const dir=path.join(tmp,offset.toString(16));
    fs.mkdirSync(dir);
    const rom=Buffer.alloc(0xd00), keys=[],base=0x08000000;
    const w=(p,v)=>rom.writeUInt32LE(v>>>0,p),h=(p,v)=>rom.writeUInt16LE(v,p);
    w(0,0xea00002e);w(0xc0,0xeafffffe);rom[0xb2]=0x96;
    rom.write("SRAM_V113",0xc00,"ascii");
    for(let mode=0;mode<4;mode++){
        const p=offset+16*mode;
        w(p,0xe8310029|((mode&1)?0x800000:0)|((mode&2)?0x1000000:0));
        w(p+4,0xe12fff1e);keys.push(base+p);
    }
    [0xc929,0xbc29,0xbd29].forEach((op,i)=>{
        const p=offset+0x60+10*i;
        h(p,op);h(p+2,0x4770);keys.push(base+p+1);
    });
    const cart=path.join(dir,"test.gba"), profile=path.join(dir,"profile.json"), classes=path.join(dir,"classes");
    fs.writeFileSync(cart,rom);
    fs.writeFileSync(profile,JSON.stringify({seeds:keys,relocations:[]}));
    execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),cart,"128","--java-dir",dir,
        "--profile",profile,"--no-cartridge"],{stdio:"pipe"});
    fs.unlinkSync(cart);
    fs.writeFileSync(path.join(dir,"BlockReads.java"),`
package com.gba2apk.game;
final class BlockReads {
    static final int[] KEYS={${keys.join(",")}};
    static final int[] REGS={0,3,5}, WORDS={0x84ceda09,0x09127fa3,0x7734ab65,0x08002123};
    static int checked;
    static void eq(String what,int got,int want){
        if(got!=want)throw new AssertionError(what+" got "+Integer.toHexString(got)+" expected "+Integer.toHexString(want));
        checked++;
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE||Program.SAVE_KIND!=0)throw new AssertionError("not detached SRAM");
        for(int mode=0;mode<KEYS.length;mode++)for(int lane=0;lane<4;lane++)
        for(int home:new int[]{0x0e002120,0x0f3c2120,0x02042120,0x0300a120}){
            Game g=new Game(new byte[0]);
            boolean thumb=mode>=4, loadPC=mode==6, save=home>=0x0e000000;
            int bias=thumb?0:new int[]{-8,0,-12,4}[mode];
            int start=home+bias, n=loadPC?4:3, baseReg=mode>=5?13:1;
            byte[] bytes=g.save();
            int[] want=new int[n];
            for(int i=0;i<n;i++){
                if(save) {
                    for(int l=0;l<4;l++)bytes[(start+4*i+l)&65535]=(byte)(0x30+0x10*i+l);
                    want[i]=(0x30+0x10*i+lane)*0x01010101;
                }else{
                    g.ww(start+i*4,WORDS[i]);want[i]=WORDS[i];
                }
            }
            if(save)g.loadSave(bytes);
            g.CPSR=0x8000001f|(thumb?32:0);g.R[15]=KEYS[mode]&~1;
            g.R[14]=0x080000c0;g.R[baseReg]=home+lane;
            if(Program.run(g,KEYS[mode])==0)throw new AssertionError("original load not translated");
            for(int i=0;i<3;i++)
                eq("LDM word "+mode+" lane "+lane+" region "+(home>>>24),g.R[REGS[i]],want[i]);
            int step=thumb?n*4:((mode&1)!=0?12:-12);
            eq("LDM writeback",g.R[baseReg],home+lane+step);
            eq("LDM continuation",g.R[15],loadPC?want[3]&~1:0x080000c0);
            eq("LDM mode and flags",g.CPSR,0x8000001f|(loadPC?32:0));
            if(save&&!java.util.Arrays.equals(bytes,g.save()))throw new AssertionError("read changed SRAM");
        }
        System.out.println("PASS "+checked+" original detached block read assertions");
    }
}
`);
    execFileSync(java,["-Xmx360m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...sources(dir),...sources(path.join(root,"java/src/com/gba2apk/game"))],
        {stdio:"pipe"});
    execFileSync(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.BlockReads"],{stdio:"inherit"});
}
try{run(0x240);run(0x690);}finally{fs.rmSync(tmp,{recursive:true,force:true});}
