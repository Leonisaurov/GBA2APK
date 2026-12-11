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
    static Game newGuest(int src,int dst,int bits,boolean thumb,boolean broken,int depth){
        Game g=new Game(new byte[0]);
        for(int j=-68;j<148;j+=4)g.ww(src+j,0xb2acf63a^(j*31));
        g.ww(src,(48<<8)|0x20|bits);
        int stream=src+8;
        if(depth==1)g.ww(src+4,bits==4?0x0906c001:0xe137c001);
        else{
            // The four leaves have codes 0, 10, 110 and 111. Node 7 and
            // node 9 are deliberately odd and require word-pair alignment.
            g.ww(src+4,bits==4?0x80068003:0x80378003);
            g.ww(src+8,bits==4?0x0b03c009:0xabe3c0e1);
            stream=src+12;
        }
        for(int j=0;j<16;j++)g.ww(stream+j*4,0xd3429a80^(0x10204081*j));
        if(broken){g.ww(src+4,0xf306c001);g.ww(src+8,0x00800000);}
        g.R[0]=src;g.R[1]=dst;g.R[2]=0x516e;g.R[15]=(thumb?THUMB:ARM)&~1;
        g.CPSR=0xdf|(thumb?32:0);
        return g;
    }
    static void compare(boolean thumb,int src,int bits,int off,int depth,int mirror){
        int stride=src>>>24==2?0x40000:0x8000;
        int from=src+((mirror&1)!=0?stride:0),to=src+off+((mirror&2)!=0?2*stride:0);
        Game g=newGuest(from,to,bits,thumb,false,depth);
        g.stepLogicFrame(128);
        int stream=from+(depth==1?8:12), words=(48*(8/bits)+31)/32;
        check(g.R[0]>=stream+4*words&&g.R[0]<=stream+4*words*depth&&
            (g.R[0]&3)==0&&g.R[1]==to+48&&g.R[2]==0x516e&&g.R[7]==0x79,
            "pointers, canary and continuation");
        System.out.printf("%08x %08x",g.R[0],g.R[1]);
        for(int j=-68;j<148;j+=4)System.out.printf(" %08x",g.rw(src+j));
        System.out.println();
    }
    static void reject(boolean thumb,int src,int bits,int off,boolean broken,int depth,int mirror,String diagnostic){
        int stride=src>>>24==2?0x40000:0x8000;
        int from=src+((mirror&1)!=0?stride:0),to=src+off+((mirror&2)!=0?2*stride:0);
        Game g=newGuest(from,to,bits,thumb,broken,depth);
        byte[] before=(src>>>24==2?g.ewram:g.iwram).clone();
        try{
            g.stepLogicFrame(128);
            throw new AssertionError("accepted "+diagnostic);
        }catch(IllegalStateException ex){check(ex.getMessage().contains(diagnostic),ex.getMessage());}
        check(Arrays.equals(before,src>>>24==2?g.ewram:g.iwram),"changed memory on refusal");
        check(g.R[0]==from&&g.R[1]==to&&g.R[2]==0x516e&&g.R[7]==0,"non-atomic refusal");
    }
    static void regionRefusal(boolean thumb,int source,int target,String diagnostic){
        Game g=newGuest(source,target,8,thumb,false,1);
        byte[] e=g.ewram.clone(),i=g.iwram.clone();
        try{
            g.stepLogicFrame(128);
            throw new AssertionError("accepted mirrored boundary");
        }catch(IllegalStateException ex){check(ex.getMessage().contains(diagnostic),ex.getMessage());}
        check(Arrays.equals(e,g.ewram)&&Arrays.equals(i,g.iwram),"mirrored refusal changed WRAM");
        check(g.R[0]==source&&g.R[1]==target&&g.R[7]==0,"mirrored refusal advanced guest");
    }
    public static void main(String[] args){
        check(Program.NO_CARTRIDGE,"expected detached Java");
        int mirrors=args.length==0?4:1;
        for(int mirror=0;mirror<mirrors;mirror++)
        for(boolean thumb:new boolean[]{false,true})for(int src:START)for(int bits:new int[]{4,8}){
            for(int off:OFFSETS)compare(thumb,src,bits,off,1,mirror);
            // +8 overlaps the deeper tree and is tested as a refusal instead.
            for(int off:OFFSETS)if(off!=8)compare(thumb,src,bits,off,3,mirror);
            if(bits==4)reject(thumb,src,bits,12,true,1,mirror,"símbolo Huffman");
            if(args.length==0){
                reject(thumb,src,bits,4,false,1,mirror,"árbol Huffman solapado");
                reject(thumb,src,bits,8,false,3,mirror,"árbol Huffman solapado");
            }
        }
        if(args.length==0)for(boolean thumb:new boolean[]{false,true}){
            regionRefusal(thumb,0x02047400,0x020bfff0,"cabecera o tamaño");
            regionRefusal(thumb,0x0300fdf8,0x03012400,"árbol Huffman BIOS fuera");
            regionRefusal(thumb,0x0300fe00,0x03012400,"búfer BIOS fuera");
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
    const audit=path.join(tmp,"audit.json");
    fs.writeFileSync(profile,JSON.stringify({seeds:[thumbKey],relocations:[]}));
    run(process.execPath,["tools/recompiler.js",cart,"48","--profile",profile,"--java-dir",gen,"--no-cartridge","--audit",audit]);
    assert.equal(JSON.parse(fs.readFileSync(audit)).completeGameProven,false);
    const expected=oracle?run(oracle,[cart]).split("\n"):null;
    fs.unlinkSync(cart);
    run(java,["-Xmx300m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...sources(gen),...sources(path.join(root,"java/src/com/gba2apk/game")),file]);
    const lines=run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.HuffAlias",...(baseline?["baseline"]:[])]).split("\n");
    assert.equal(lines.pop(),"PASS refusals keep WRAM, registers and continuation atomic");
    if(expected){
        assert.equal(lines.length,baseline?88:352);assert.equal(expected.length,352);
        let equal=0,deep=0,mirrored=0;
        for(let i=0;i<lines.length;i++){
            const pass=lines[i]===expected[i];
            if(pass){equal++;if(i%11>=6)deep++;if(i>=88)mirrored++;}
            else if(!baseline)assert.equal(lines[i],expected[i],`native case ${i}, local case ${i%11}`);
            if(baseline&&[0,5,6,10].includes(i%11))assert.ok(pass,"disjoint negative control");
        }
        console.log(`${lines.length} Huffman comparisons: ${equal} matching, ${deep} deeper, ${mirrored} mirrored; ${lines.length-equal} divergent`);
        if(baseline)assert.ok(equal<88,"must reproduce staged-only divergence");
    }
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
