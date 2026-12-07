"use strict";

// Independent byte-wide save-bus model. Real ARM and Thumb emitted guest
// loads/stores, not Java calls standing in for guest memory operations.
// Wide SRAM lanes are cross-checked against the standalone mGBA bus model:
// https://github.com/mgba-emu/mgba/blob/master/src/gba/memory.c
// This does not verify physical SRAM chip size or timing.
const fs=require("node:fs"), os=require("node:os"), path=require("node:path");
const {execFileSync,spawnSync}=require("node:child_process");
const project=path.resolve(__dirname,"../..");
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),"gba-save-lanes-"));
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
function fixture(layout,mutant){
    const dir=fs.mkdtempSync(path.join(scratch,"case-"));
    const rom=Buffer.alloc(0x1100),base=0x08000000,seeds=[];
    const w=(p,v)=>rom.writeUInt32LE(v>>>0,p),h=(p,v)=>rom.writeUInt16LE(v,p);
    w(0,0xea00002e);rom[0xb2]=0x96;w(0xc0,0xeafffffe);
    rom.write("SRAM_V113",0x1000,"ascii");
    // Thumb register-offset signed operations use r2=0. ARM signed loads
    // use split immediate zero. Others use unsigned immediate zero.
    const arm=[0xe5c10000,0xe1c100b0,0xe5810000,0xe5d10000,0xe1d100b0,0xe5910000,0xe1d100d0,0xe1d100f0];
    const thumb=[0x7008,0x8008,0x6008,0x7808,0x8808,0x6808,0x5688,0x5e88,0x5288,0x5088];
    const keys=[arm,thumb].map((ops,t)=>ops.map((op,i)=>{
        const p=layout+0x100*t+12*i+2*t*Number(layout===0x680),key=base+p+t;
        if(t){h(p,op);h(p+2,0x4770);}
        else{w(p,mutant&&i===1?0xe1a00000:op);w(p+4,0xe12fff1e);}
        seeds.push(key);
        return key;
    }));
    const cart=path.join(dir,"fixture.gba"),profile=path.join(dir,"profile.json"),classes=path.join(dir,"classes");
    fs.writeFileSync(cart,rom);
    fs.writeFileSync(profile,JSON.stringify({seeds,relocations:[]}));
    execFileSync(process.execPath,[path.join(project,"tools/recompiler.js"),cart,"128",
        "--java-dir",dir,"--profile",profile,"--no-cartridge"],{cwd:dir,stdio:"pipe"});
    fs.unlinkSync(cart);
    fs.writeFileSync(path.join(dir,"CheckSaveLanes.java"),`
package com.gba2apk.game;
final class CheckSaveLanes {
    static final int[][] keys={${keys.map(k=>"{"+k.join(",")+"}").join(",")}};
    static final int LAND=0x080000c0, CPSR=0x9000001f, DATA=0x8cfe3475;
    static int checked;
    static void eq(String what,int actual,int expected) {
        if(actual!=expected) throw new AssertionError(what+": "+Integer.toHexString(actual)+" vs "+Integer.toHexString(expected));
        checked++;
    }
    static int execute(Game g,int mode,int op,int address,int value){
        int key=keys[mode][op];
        g.CPSR=CPSR|32*mode; g.R[15]=key&~1; g.R[14]=LAND;
        int index=op>=8?3:0;
        g.R[0]=value; g.R[1]=address-index; g.R[2]=index;
        if(Program.run(g,key)==0)throw new AssertionError("guest code not emitted");
        eq("return",g.R[15],LAND);eq("state and flags after return",g.CPSR,CPSR);
        eq("base unchanged",g.R[1],address-index);eq("offset unchanged",g.R[2],index);
        return g.R[0];
    }
    // A save chip contributes one byte, replicated for a wide read;
    // the core's odd-address LDRH rotates that replicated halfword.
    static int referenceRead(int op,int byteValue,boolean odd){
        switch(op){
        case 3:return byteValue;
        case 4:return odd?(byteValue<<24)|byteValue:257*byteValue;
        case 5:return byteValue*0x01010101;
        case 6:return byteValue>=128?byteValue-256:byteValue;
        case 7:int v=odd?byteValue:257*byteValue;return byteValue>=128?v-(odd?256:65536):v;
        default:throw new AssertionError("oracle kind");
        }
    }
    static void ordinaryMemory(){
        for(int region:new int[]{0x02040000,0x03008000,0x05000400,0x06020000,0x07000400})
        for(int lane=0;lane<4;lane++)for(int op:new int[]{1,2,8,9}){
            Game g=new Game(new byte[0]);
            int width=(op==1||op==8)?2:4, aligned=lane&~(width-1);
            // Seed and read via guest code too. Offsets of previous and
            // next words are independently observed for clobber checks.
            execute(g,0,2,region,0xa1b2c3d4);
            execute(g,0,2,region+4,0x1a2b3c4d);
            execute(g,1,op,region+lane,DATA);
            int expected=width==4?DATA:
                aligned==0?0xa1b20000|(DATA&65535):(DATA<<16)|0xc3d4;
            eq("ordinary memory alignment",execute(g,0,5,region,0),expected);
            eq("ordinary memory neighbor",execute(g,0,5,region+4,0),0x1a2b3c4d);
        }
        // IE bit 0 is writable, bit 1 remains a distinct flag. The odd
        // MMIO halfword write must still hit the aligned IE register.
        Game g=new Game(new byte[0]);
        execute(g,1,8,0x04000201,1);
        eq("odd Thumb halfword to aligned IRQ enable",execute(g,0,4,0x04000200,0),1);
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE||Program.SAVE_KIND!=0)throw new AssertionError("not detached SRAM");
        for(int mode=0;mode<2;mode++)for(int window:new int[]{0x0e000000,0x0e0f0000,0x0f000000,0x0fff0000})
        for(int start:new int[]{0,0x2364,0xfffc})for(int lane=0;lane<4;lane++)for(int form=0;form<(mode==1?5:3);form++){
            int op=form<3?form:form+5, width=form<3?(1<<form):(1<<(form-2));
            int offset=start+lane,addr=window+offset;
            Game g=new Game(new byte[0]);
            byte[] model=g.save();
            java.util.Arrays.fill(model,(byte)0x99);
            g.loadSave(model);
            int expected=(DATA>>>(8*(offset&(width-1))))&255;
            execute(g,mode,op,addr,DATA);
            byte[] persisted=g.save();
            eq("store changed expected one-lane byte mode="+mode+" op="+op+" address="+Integer.toHexString(addr),persisted[offset]&255,expected);
            model[offset]=(byte)expected;
            if(!java.util.Arrays.equals(model,persisted))throw new AssertionError("store touched other lanes");
            Game reopened=new Game(new byte[0]);
            reopened.loadSave(persisted);
            for(int read=3;read<8;read++){
                int wanted=referenceRead(read,expected,(offset&1)!=0);
                eq("read through a different save window",execute(reopened,1-mode,read,0x0f7c0000+offset,0),wanted);
            }
        }
        ordinaryMemory();
        System.out.println("PASS "+checked+" exact detached SRAM and ordinary-memory bus assertions");
    }
}
`);
    execFileSync(java,["-Xmx380m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...sources(dir),...sources(path.join(project,"java/src/com/gba2apk/game"))],{stdio:"pipe"});
    const r=spawnSync(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.CheckSaveLanes"],{cwd:dir,encoding:"utf8"});
    if(r.error)throw r.error;
    if(mutant){
        if(r.status!==1||!r.stderr.includes("AssertionError: store changed expected one-lane byte mode=0 op=1 address="))
            throw new Error("unexpected mutation result: "+r.stderr);
    }else{
        if(r.status!==0)throw Error(r.stderr);
        process.stdout.write(r.stdout);
    }
}
try{
    fixture(0x280,false);fixture(0x680,false);fixture(0x680,true);
    console.log("PASS ARM STRH-to-NOP mutation rejected");
}finally{fs.rmSync(scratch,{recursive:true,force:true});}
