"use strict";
// Bitmap modes only: a 16KiB slice of each 128KiB VRAM aperture is
// unselected, rather than mapped onto BG. Neighboring tile/OBJ mirrors
// are unaffected. This validates bus values, not physical PPU contention.
// mGBA 0.10.5: src/gba/memory.c LOAD_VRAM, GBALoad16/8, STORE_VRAM.
// Independent model: NanoBoyAdvance release notes, PPU fix for issue #102.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-vram-alias-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]),java=process.env.JAVA_HOME?
        path.join(process.env.JAVA_HOME,"bin/java"):"java";
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:60000,encoding:"utf8"}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const addresses=[0x0fffc,0x10000,0x13ffc,0x14000,0x17ffc,0x18000,0x1bffc,0x1c000,0x1fffc,0x20000,0x38000,0x63bffc];
const probe=`
package com.gba2apk.game;
final class VramModeAliasProbe {
    static void op(Game g,int site,int t,int address,int value) {
        g.CPSR=0xa00000df|(t==1?32:0);
        g.R[15]=site;g.R[0]=address;g.R[1]=value;
        if(Program.run(g,site|t)<=0)throw new AssertionError("missing lowered opcode");
    }
    public static void main(String[] args) {
        int p=Integer.parseUnsignedInt(args[0],16),vram=0x06000000;
        int[] addresses={${addresses}};
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE||g.rom.length!=0)throw new AssertionError("expected detached program");
        for(int t=0;t<2;t++)for(int mode=0;mode<6;mode++)for(int a:addresses)
        for(int j=0;j<3;j++)for(int lane=0;lane<4;lane++){
            int alias=a&0x1ffff,phys=vram+(alias>=0x18000?alias-0x8000:alias),
                actual=vram+a+lane,site=p+48*t+8*j;
            g.wh(0x04000000,0x80|mode);
            g.ww(phys,0x624b3219);
            op(g,site,t,actual,0xca7816d5);
            op(g,site+24,t,actual,0);
            System.out.printf("%08x %08x%n",g.R[2],g.rw(phys));
        }
    }
}
`;
const hex=x=>(x>>>0).toString(16).padStart(8,"0");
const ror=(x,s)=>x>>>s|x<<((32-s)&31);
function expected(){
    const rows=[];
    for(let t=0;t<2;t++)for(let mode=0;mode<6;mode++)for(const a of addresses)
    for(let j=0;j<3;j++)for(let lane=0;lane<4;lane++){
        const alias=a&0x1ffff,bitmap=mode>=3,hole=bitmap&&alias>=0x18000&&alias<0x1c000;
        let w=0x624b3219;
        if(!hole){
            if(j===0&&alias<(bitmap?0x14000:0x10000)){
                const s=(lane&2)*8;w=(w&~(0xffff<<s))|0xd5d5<<s;
            }else if(j===1){
                const s=(lane&2)*8;w=(w&~(0xffff<<s))|0x16d5<<s;
            }else if(j===2)w=0xca7816d5;
        }
        const got=hole?0:j===0?(w>>>(8*lane))&255:j===1?ror((w>>>((lane&2)*8))&65535,(lane&1)*8):ror(w,lane*8);
        rows.push(hex(got)+" "+hex(w));
    }
    return rows;
}
function verify(actual,y,label){
    const lines=actual.split("\n");assert.equal(lines.length,y.length);
    for(let j=0;j<y.length;j++)assert.equal(lines[j],y[j],`${label} row=${j}`);
}
try{
    const check=path.join(tmp,"VramModeAliasProbe.java"),answer=expected();fs.writeFileSync(check,probe);
    for(const off of [0x180,0x434]){
        const cart=path.join(tmp,"synth.gba"),profile=path.join(tmp,"profile.json"),gen=path.join(tmp,"gen"+off),
            classes=path.join(tmp,"classes"+off),rom=Buffer.alloc(0x4000,255),seeds=[];
        rom.writeUInt32LE(0xea00002e,0);rom[0xb2]=0x96;rom.writeUInt32LE(0xeafffffe,0xc0);
        [0xe5c01000,0xe1c010b0,0xe5801000,0xe5d02000,0xe1d020b0,0xe5902000].forEach((op,i)=>{
            rom.writeUInt32LE(op,off+i*8);rom.writeUInt32LE(0xeafffffe,off+i*8+4);
            seeds.push(0x08000000+off+i*8);
        });
        [0x7001,0x8001,0x6001,0x7802,0x8802,0x6802].forEach((op,i)=>{
            rom.writeUInt16LE(op,off+48+i*8);rom.writeUInt16LE(0xe7fe,off+50+i*8);
            seeds.push(0x08000000+off+49+i*8);
        });
        const p=off+0x08000000;
        fs.writeFileSync(cart,rom);fs.writeFileSync(profile,JSON.stringify({seeds,relocations:[],observed:[]}));
        if(oracle)verify(run(oracle,[cart,p.toString(16)]),answer,"mGBA "+off);
        run(process.execPath,["tools/recompiler.js",cart,"48","--profile",profile,"--java-dir",gen,"--no-cartridge"]);
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
            "-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),check]);
        verify(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.VramModeAliasProbe",p.toString(16)]),answer,"JVM "+off);
    }
    console.log("3456 detached VRAM mixed-width rows"+(oracle?", 3456 mGBA comparisons":""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
