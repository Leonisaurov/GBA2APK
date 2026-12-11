"use strict";
// Empty descending transfers distinguish actual cart test expectations from
// the mGBA 0.10.5 oracle. Do not force mGBA equality on these rows.
// jsmolka/gba-tests arm/block_transfer.asm t530/t531 (a7113b67) expects
// ARM STMDA/STMDB to write at base-60/base-64 and move base back by 64.
// mGBA GBALoadMultiple/GBAStoreMultiple instead use popcount(mask)==0
// to choose the descending starting slot, then add 64 for the PC lane.
// The Java LDM and Thumb PUSH rows record the current lowering, not a
// claim about physical hardware; in particular POP's prefetch is not tested.
// Usage: node tools/tests/detached-empty-descending-oracle-gap.js /path/to/oracle
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-empty-descending-")),
    oracle=path.resolve(process.argv[2]??""),java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
assert.ok(process.argv[2],"pass the compiled empty-descending-mgba-oracle");
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:60000,encoding:"utf8"}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const offsets=[-64,-60,0,4],banks=[0x02001940,0x03002500,0x0e000380,0x0f008d04];
const probe=`
package com.gba2apk.game;
final class EmptyDescendingProbe {
    public static void main(String[] args) {
        int p=Integer.parseUnsignedInt(args[0],16);
        int[] banks={${banks}},offsets={${offsets}};
        for(int j=0;j<7;j++)for(int b=0;b<(j==0||j==1||j==5?4:2);b++)for(int lane=0;lane<4;lane++){
            Game g=new Game(new byte[0]);
            if(!Program.NO_CARTRIDGE||g.rom.length!=0)throw new AssertionError("expected detached program");
            int base=banks[b],r=j==6?13:3,pc=p+j*8;
            for(int i=0;i<4;i++){
                if(b<2)g.ww(base+offsets[i],0x02003000+i*0x200);
                else for(int k=0;k<4;k++)g.wb(base+offsets[i]+k,2+i*8+k);
            }
            g.CPSR=j==6?0xa00000ff:0xa00000df;
            g.R[r]=base+lane;g.R[15]=pc;
            if(Program.run(g,pc|(j==6?1:0))<=0)throw new AssertionError("missing detached transfer");
            int a=0,d=0;
            if(b<2)for(int i=0;i<4;i++){
                int w=g.rw(base+offsets[i]);
                if(w!=0x02003000+i*0x200){if(a!=0)throw new AssertionError("multiple writes");a=base+offsets[i];d=w;}
            }
            System.out.printf("%08x %08x %08x %08x %08x%n",g.R[r],(j==0||j==1||j==5)?g.R[15]:0,g.CPSR,a,d);
        }
    }
}
`;
const hex=v=>(v>>>0).toString(16).padStart(8,"0");
function expected(p,native){
    const rows=[];
    for(let j=0;j<7;j++)for(let b=0;b<([0,1,5].includes(j)?4:2);b++)for(let lane=0;lane<4;lane++){
        const load=[0,1,5].includes(j),thumb=j===6,up=j===4||j===5;
        const idx=j===4||j===5?2:(native?2:0)+(j===0||j===2?1:0);
        const base=banks[b],wb=base+lane+(native||up?64:-64),cpsr=thumb?0xa00000ff:0xa00000df;
        const read=b<2?0x02003000+idx*0x200:((2+idx*8+(native||up?lane:0))*0x01010101)&~3;
        rows.push([wb,load?read:0,cpsr,load?0:base+offsets[idx],load?0:p+j*8+(thumb?6:12)].map(hex).join(" "));
    }
    return rows;
}
function verify(actual,y,label){
    const lines=actual.split("\n");assert.equal(lines.length,y.length);
    for(let j=0;j<y.length;j++)assert.equal(lines[j],y[j],`${label} row=${j}`);
}
try{
    const check=path.join(tmp,"EmptyDescendingProbe.java");fs.writeFileSync(check,probe);
    let matching=0,split=0;
    for(const off of [0x180,0x434]){
        const cart=path.join(tmp,"synth.gba"),profile=path.join(tmp,"profile.json"),gen=path.join(tmp,"gen"+off),
            classes=path.join(tmp,"classes"+off),rom=Buffer.alloc(0x40100,255);
        rom.writeUInt32LE(0xea00002e,0);rom[0xb2]=0x96;
        rom.writeUInt32LE(0xeafffffe,0xc0);rom.write("SRAM_V113",0x9c0,"ascii");
        [0xe8330000,0xe9330000,0xe8230000,0xe9230000,0xe8a30000,0xe8b30000].forEach((op,i)=>{
            rom.writeUInt32LE(op,off+i*8);rom.writeUInt32LE(0xeafffffe,off+i*8+4);
        });
        rom.writeUInt16LE(0xb400,off+48);rom.writeUInt16LE(0xe7fe,off+50);
        const p=off+0x08000000;
        fs.writeFileSync(cart,rom);
        fs.writeFileSync(profile,JSON.stringify({seeds:[p,p+8,p+16,p+24,p+32,p+40,p+49],relocations:[],observed:[]}));
        const m=expected(p,true),j=expected(p,false);
        verify(run(oracle,[cart,p.toString(16)]),m,"mGBA 0.10.5 "+off);
        run(process.execPath,["tools/recompiler.js",cart,"36","--profile",profile,"--java-dir",gen,"--no-cartridge"]);
        fs.unlinkSync(cart);fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
            "-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),check]);
        verify(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.EmptyDescendingProbe",p.toString(16)]),j,"detached JVM "+off);
        for(let k=0;k<m.length;k++)if(m[k]===j[k])matching++;else split++;
    }
    assert.equal(matching,48);assert.equal(split,112);
    console.log("48 ascending controls agree; 112 descending empty ARM/Thumb cases reproduce the mGBA 0.10.5 split");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
