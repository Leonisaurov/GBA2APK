"use strict";
// Authored cartridge stores with both ISAs, separated from read/audio timing.
// Optional oracle executes each store on the stock mGBA core.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-soundbias-lanes-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),
    java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:60000,encoding:"utf8"}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const values=[0,1,2,0xa5,0x301,0x3ff,0xc257,0xffff,0xa4c4ff3f];
const probe=`
package com.gba2apk.game;
final class SoundbiasLanesProbe {
    public static void main(String[] args) {
        int p=Integer.parseUnsignedInt(args[0],16),bias=0x04000088;
        int[] values={${values.map(v=>"0x"+v.toString(16))}};
        for(int mode=0;mode<2;mode++)for(int power=0;power<2;power++)
        for(int j=0;j<4;j++)for(int i=0;i<values.length;i++){
            Game g=new Game(new byte[0]);
            if(!Program.NO_CARTRIDGE||g.rom.length!=0)throw new AssertionError("expected detached program");
            int site=p+8*(mode*3+(j>0?j-1:0));
            g.wh(0x04000084,power==1?0x80:0);
            g.wh(0x04000082,0x0103);
            g.wh(bias,0xc2a0);
            g.CPSR=0xa00000df|(mode==1?32:0);g.R[15]=site;
            g.R[0]=bias+(j==1?1:0);g.R[1]=values[i];
            if(Program.run(g,site|mode)<=0)throw new AssertionError("missing lowered store");
            System.out.printf("%04x %02x %02x %04x %04x%n",g.rh(bias),g.rb(bias),g.rb(bias+1),
                g.rh(0x04000082),g.rh(0x04000084));
        }
        // Model a legacy checkpoint's raw high lane. Exercise the reads
        // through emitted ARM/Thumb code as well as the ordinary write fixture.
        Game restored=new Game(new byte[0]);
        for(int mode=0;mode<2;mode++)for(int high=0;high<256;high++){
            restored.io[0x88]=(byte)0xa1;
            restored.io[0x89]=(byte)high;
            restored.io[0x8a]=(byte)0x5a;
            restored.io[0x8b]=(byte)0x3c;
            for(int width=0;width<3;width++){
                int site=p+0x40+8*(mode*3+width);
                restored.CPSR=0xa00000df|(mode==1?32:0);
                restored.R[15]=site;
                restored.R[0]=bias+(width==0?1:0);
                restored.R[1]=0x5a3cfe91;
                int highExpected=high&0xc3;
                int expected=width==0?highExpected:highExpected<<8|0xa0;
                if(Program.run(restored,site|mode)<=0||restored.R[1]!=expected)
                    throw new AssertionError("reserved high bias bits leaked: width="+width
                        +" high="+Integer.toHexString(high)+" actual="+Integer.toHexString(restored.R[1]));
            }
            if((restored.io[0x89]&255)!=high||(restored.io[0x8a]&255)!=0x5a)
                throw new AssertionError("a read changed a raw latch");
        }
    }
}
`;
const hex=(v,n)=>v.toString(16).padStart(n,"0");
function expected(){
    const rows=[];
    for(let mode=0;mode<2;mode++)for(let power=0;power<2;power++)
    for(let j=0;j<4;j++)for(const v of values){
        const low=j===0?0xc200|(v&255):j===1?0x00a0|((v&255)<<8):v;
        const bias=low&0xc3fe;
        rows.push([hex(bias,4),hex(bias&255,2),hex(bias>>>8,2),"0103",power?"0080":"0000"].join(" "));
    }
    return rows;
}
function verify(actual,y,label){
    const lines=actual.split("\n");assert.equal(lines.length,y.length);
    for(let j=0;j<y.length;j++)assert.equal(lines[j],y[j],`${label} row=${j}`);
}
try{
    const check=path.join(tmp,"SoundbiasLanesProbe.java"),answer=expected();fs.writeFileSync(check,probe);
    for(const off of [0x180,0x434]){
        const cart=path.join(tmp,"synth.gba"),profile=path.join(tmp,"profile.json"),gen=path.join(tmp,"gen"+off),
            classes=path.join(tmp,"classes"+off),rom=Buffer.alloc(0x4000,255);
        rom.writeUInt32LE(0xea00002e,0);rom[0xb2]=0x96;
        rom.writeUInt32LE(0xeafffffe,0xc0);
        [0xe5c01000,0xe1c010b0,0xe5801000].forEach((op,i)=>{
            rom.writeUInt32LE(op,off+i*8);rom.writeUInt32LE(0xeafffffe,off+i*8+4);
        });
        [0x7001,0x8001,0x6001].forEach((op,i)=>{
            rom.writeUInt16LE(op,off+24+i*8);rom.writeUInt16LE(0xe7fe,off+26+i*8);
        });
        [0xe5d01000,0xe1d010b0,0xe5901000].forEach((op,i)=>{
            rom.writeUInt32LE(op,off+0x40+i*8);rom.writeUInt32LE(0xeafffffe,off+0x44+i*8);
        });
        [0x7801,0x8801,0x6801].forEach((op,i)=>{
            rom.writeUInt16LE(op,off+0x58+i*8);rom.writeUInt16LE(0xe7fe,off+0x5a+i*8);
        });
        const p=off+0x08000000;
        fs.writeFileSync(cart,rom);
        fs.writeFileSync(profile,JSON.stringify({seeds:[p,p+8,p+16,p+25,p+33,p+41,p+64,p+72,p+80,p+89,p+97,p+105],relocations:[],observed:[]}));
        if(oracle)verify(run(oracle,[cart,p.toString(16)]),answer,"mGBA "+off);
        run(process.execPath,["tools/recompiler.js",cart,"30","--profile",profile,"--java-dir",gen,"--no-cartridge","--audit",path.join(tmp,"bias-audit-"+off+".json")]);
        fs.unlinkSync(cart);
        fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
            "-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),check]);
        verify(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.SoundbiasLanesProbe",p.toString(16)]),answer,"JVM "+off);
    }
    console.log("288 detached SOUNDBIAS stores, exact readback and isolated neighbor lanes"+(oracle?", 288 mGBA comparisons":""));
    console.log("3072 translated reads with stale SOUNDBIAS backing bytes: defined bits only");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
