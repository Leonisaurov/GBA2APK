"use strict";

// Stock compiled guest stores driving the host's detached Flash model.
// Tests command/address byte selection, not physical Flash timing, EEPROM,
// real-card mirror behavior, or Android.
const fs=require("node:fs"), os=require("node:os"), path=require("node:path");
const {execFileSync,spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../..");
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-flash-lane-"));
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
function fixture(large,mutant){
    const dir=fs.mkdtempSync(path.join(temp,"case-"));
    const rom=Buffer.alloc(0x1000), base=0x08000000, seeds=[];
    const w=(p,v)=>rom.writeUInt32LE(v>>>0,p), h=(p,v)=>rom.writeUInt16LE(v,p);
    w(0,0xea00002e);w(0xc0,0xeafffffe);rom[0xb2]=0x96;
    rom.write(large?"FLASH1M_V103":"FLASH512_V130",0xf00,"ascii");
    const ops=[[0xe5c10000,0xe1c100b0,0xe5810000],[0x7008,0x8008,0x6008,0x5288,0x5088]];
    for(let mode=0;mode<2;mode++)for(let i=0;i<ops[mode].length;i++){
        const p=(large?0x560:0x240)+mode*0x100+12*i+2*mode;
        seeds.push(base+p+mode);
        if(mode){h(p,ops[mode][i]);h(p+2,0x4770);}
        else {w(p,mutant&&i===2?0xe1a00000:ops[mode][i]);w(p+4,0xe12fff1e);}
    }
    const cart=path.join(dir,"fixture.gba"), profile=path.join(dir,"profile.json"), classes=path.join(dir,"classes");
    fs.writeFileSync(cart,rom);
    fs.writeFileSync(profile,JSON.stringify({seeds,relocations:[]}));
    execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),cart,"160","--java-dir",dir,
        "--no-cartridge","--profile",profile],{cwd:dir,stdio:"pipe"});
    fs.unlinkSync(cart);
    fs.writeFileSync(path.join(dir,"CheckFlash.java"),`
package com.gba2apk.game;
import java.util.Arrays;
final class CheckFlash {
    static final int[] KEYS={${seeds.join(",")}};
    static final int[] WIDTH={1,2,4,1,2,4,2,4};
    static final int W0=0x0e000000,W1=0x0f7b0000,LAND=0x080000c0;
    static final boolean LARGE=${large};
    static int assertions;
    static void eq(String label,int got,int want){
        if(got!=want)throw new AssertionError(label+": "+Integer.toHexString(got)+" != "+Integer.toHexString(want));
        assertions++;
    }
    static void raw(Game g,int form,int address,int value){
        int key=KEYS[form], offset=form>=6?3:0;
        g.CPSR=0x9000001f|((key&1)<<5);
        g.R[15]=key&~1;g.R[14]=LAND;g.R[0]=value;g.R[1]=address-offset;g.R[2]=offset;
        if(Program.run(g,key)==0)throw new AssertionError("missing guest block");
        eq("return",g.R[15],LAND);
        eq("base",g.R[1],address-offset);
        eq("index",g.R[2],offset);
        eq("flags and return mode",g.CPSR,0x9000001f);
    }
    static void token(Game g,int form,int address,int token){
        int shift=8*(address&(WIDTH[form]-1));
        // All other lanes are poison, including the low byte.
        raw(g,form,address,(0x3b4c6d7e&~(255<<shift))|(token<<shift));
    }
    static void unlock(Game g,int a,int b){
        token(g,a,W0+0x5555,0xaa);token(g,b,W1+0x2aaa,0x55);
    }
    static void command(Game g,int form,int cmd){
        unlock(g,form,(form+3)%8);token(g,form,W0+0x5555,cmd);
    }
    static void bank(Game g,int form,int bank){
        command(g,form,0xb0);token(g,form,W1,bank);
    }
    static void program(Game g,int cmd,int payload,int at,int b){
        command(g,cmd,0xa0);token(g,payload,W1+at,b);
    }
    static void same(Game g,byte[] e){
        if(!Arrays.equals(g.save(),e))throw new AssertionError("Flash persisted data/adjacent lanes");
        assertions++;
    }
    public static void main(String[] args){
        if(!Program.NO_CARTRIDGE||Program.SAVE_KIND!=(LARGE?2:1))throw new AssertionError("wrong cartridge model");
        // For each command shape, independently vary the payload shape and the actual lane.
        for(int form=0;form<8;form++)for(int payload=0;payload<8;payload++)for(int lane=0;lane<4;lane++){
            Game g=new Game(new byte[0]);
            byte[] expected=g.save();
            eq("size",expected.length,LARGE?131072:65536);
            for(byte v:expected)if((v&255)!=255)throw new AssertionError("not erased");
            command(g,form,0x90);
            eq("manufacturer ID",g.rb(W0),0xc2);
            eq("device ID",g.rb(W1+1),LARGE?9:0x1c);
            token(g,payload,W0+0x10b3,0xf0);
            eq("reset ID",g.rb(W0),255);
            if(LARGE)bank(g,form,1);
            int at=0x4120+lane, ofs=(LARGE?65536:0)+at;
            program(g,form,payload,at,0x6f);
            expected[ofs]=0x6f;same(g,expected);
            program(g,form,payload,at,0xbd);
            expected[ofs]=0x2d;same(g,expected);
            if(LARGE){bank(g,form,0);eq("distinct bank",g.rb(W0+at),255);bank(g,form,1);}
            eq("program read",g.rb(W1+at),0x2d);
            program(g,form,payload,at+0x1100,0x48);
            expected[ofs+0x1100]=0x48;
            command(g,form,0x80);unlock(g,form,payload);token(g,payload,W1+at,0x30);
            expected[ofs]=(byte)255;same(g,expected);
            command(g,form,0x80);unlock(g,payload,form);token(g,payload,W0+0x5555,0x10);
            expected[ofs+0x1100]=(byte)255;same(g,expected);
        }
        for(int form:new int[]{1,2,4,5,6,7}){
            Game g=new Game(new byte[0]);
            raw(g,form,W0+0x5555,0xaa); // token occupies the wrong byte lane
            token(g,form,W1+0x2aaa,0x55);token(g,form,W0+0x5555,0x90);
            eq("wrong-lane unlock rejected",g.rb(W0),255);
        }
        System.out.println("PASS 256 detached Flash command/data lane sequences, "+assertions+" assertions");
    }
}
`);
    execFileSync(java,["-Xmx380m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...sources(dir),...sources(path.join(root,"java/src/com/gba2apk/game"))],{stdio:"pipe"});
    const r=spawnSync(java,["-Xmx120m","-cp",classes,"com.gba2apk.game.CheckFlash"],{cwd:dir,encoding:"utf8"});
    if(r.error)throw r.error;
    if(mutant){
        if(r.status!==1||!r.stderr.includes("AssertionError: reset ID: c2 != ff"))
            throw Error("unexpected mutation result: "+r.stderr);
    }else{if(r.status!==0)throw Error(r.stderr);process.stdout.write(r.stdout);}
}
try{
    fixture(false,false);fixture(true,false);fixture(true,true);
    console.log("PASS ARM STR command mutation rejected");
}finally{fs.rmSync(temp,{recursive:true,force:true});}
