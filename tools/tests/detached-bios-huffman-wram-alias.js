"use strict";
// A detached comparison of real guest SWI 0x13 with aliased input words.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),java=process.env.JAVA_HOME?
    path.join(process.env.JAVA_HOME,"bin/java"):"java";
const oracle=process.argv[2]&&path.resolve(process.argv[2]),baseline=process.env.HUFFMAN_EXPECT_STAGED==="1";
function run(cmd,args){
    const flags=cmd===java?["-XX:-UsePerfData",...args]:args;
    const r=spawnSync(cmd,flags,{cwd:root,timeout:45000,encoding:"utf8"});
    if(r.error)throw r.error;
    assert.equal(r.status,0,r.stdout+r.stderr);return r.stdout.trim();
}
const sources=dir=>fs.readdirSync(dir).filter(n=>n.endsWith(".java")).map(n=>path.join(dir,n));
const fixture=Buffer.alloc(0x300,255),armKey=0x080000c0,thumbKey=0x08000201;
fixture[0xb2]=0x96;fixture.writeUInt32LE(0xea00002e,0);
[0xef130000,0xe3a07079,0xef030000,0xeafffffe].forEach((w,i)=>fixture.writeUInt32LE(w,0xc0+4*i));
[0xdf13,0x2779,0xdf03,0xe7fe].forEach((w,i)=>fixture.writeUInt16LE(w,0x200+2*i));
const probe=`
package com.gba2apk.game;
import java.util.Arrays;
final class HuffAlias {
    static final int ARM=${armKey}, THUMB=${thumbKey};
    static final int[] OFFSETS={-64,8,12,16,28,96}, START={0x02007400,0x03002400};
    static void check(boolean ok,String why){if(!ok)throw new AssertionError(why);}
    static Game newGuest(int src,int dst,int bits,boolean thumb,boolean broken){
        Game g=new Game(new byte[0]);
        for(int j=-68;j<148;j+=4)g.ww(src+j,0xb2acf63a^(j*31));
        g.ww(src,(48<<8)|0x20|bits);
        g.ww(src+4,bits==4?0x0906c001:0xe137c001);
        for(int j=0;j<16;j++)g.ww(src+8+j*4,0xd3429a80^(0x10204081*j));
        if(broken){g.ww(src+4,0xf306c001);g.ww(src+8,0x00800000);}
        g.R[0]=src;g.R[1]=dst;g.R[2]=0x516e;g.R[15]=(thumb?THUMB:ARM)&~1;
        g.CPSR=0xdf|(thumb?32:0);
        return g;
    }
    static void compare(boolean thumb,int src,int bits,int off){
        Game g=newGuest(src,src+off,bits,thumb,false);
        g.stepLogicFrame(128);
        check(g.R[0]==src+8+4*((48*(8/bits)+31)/32)&&g.R[1]==src+off+48&&g.R[2]==0x516e&&g.R[7]==0x79,
            "pointers, canary and continuation");
        System.out.printf("%08x %08x",g.R[0],g.R[1]);
        for(int j=-68;j<148;j+=4)System.out.printf(" %08x",g.rw(src+j));
        System.out.println();
    }
    static void reject(boolean thumb,int src,int bits,int off,boolean broken,String diagnostic){
        Game g=newGuest(src,src+off,bits,thumb,broken);
        byte[] before=(src>>>24==2?g.ewram:g.iwram).clone();
        try{
            g.stepLogicFrame(128);
            throw new AssertionError("accepted "+diagnostic);
        }catch(IllegalStateException ex){check(ex.getMessage().contains(diagnostic),ex.getMessage());}
        check(Arrays.equals(before,src>>>24==2?g.ewram:g.iwram),"changed memory on refusal");
        check(g.R[0]==src&&g.R[1]==src+off&&g.R[2]==0x516e&&g.R[7]==0,"non-atomic refusal");
    }
    public static void main(String[] args){
        check(Program.NO_CARTRIDGE,"expected detached Java");
        for(boolean thumb:new boolean[]{false,true})for(int src:START)for(int bits:new int[]{4,8}){
            for(int off:OFFSETS)compare(thumb,src,bits,off);
            if(bits==4)reject(thumb,src,bits,12,true,"símbolo Huffman");
            if(args.length==0)reject(thumb,src,bits,4,false,"árbol Huffman solapado");
        }
        System.out.println("PASS refusals keep WRAM, registers and continuation atomic");
    }
}
`;
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"bios-huffman-alias-"));
try{
    const cart=path.join(tmp,"guest.gba"),gen=path.join(tmp,"gen"),classes=path.join(tmp,"classes"),
        profile=path.join(tmp,"profile.json"),file=path.join(tmp,"HuffAlias.java");
    fs.writeFileSync(cart,fixture);fs.writeFileSync(file,probe);
    fs.writeFileSync(profile,JSON.stringify({seeds:[thumbKey],relocations:[]}));
    run(process.execPath,["tools/recompiler.js",cart,"48","--profile",profile,"--java-dir",gen,"--no-cartridge"]);
    const expected=oracle?run(oracle,[cart]).split("\n"):null;
    fs.unlinkSync(cart);
    run(java,["-Xmx300m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),file]);
    const lines=run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.HuffAlias",...(baseline?["baseline"]:[])]).split("\n");
    assert.equal(lines.pop(),"PASS refusals keep WRAM, registers and continuation atomic");
    if(expected){
        assert.equal(lines.length,48);assert.equal(expected.length,48);
        let equal=0;
        for(let i=0;i<48;i++){
            const pass=lines[i]===expected[i];
            if(pass)equal++;
            else if(!baseline)assert.equal(lines[i],expected[i],`native case ${i}, offset index ${i%6}`);
            if(baseline&&(i%6===0||i%6===5))assert.ok(pass,"disjoint negative control");
        }
        console.log(`48 Huffman comparisons: ${equal} matching; ${48-equal} divergent`);
        if(baseline)assert.ok(equal<48,"must reproduce staged-only divergence");
    }
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
