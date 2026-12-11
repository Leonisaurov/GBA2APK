"use strict";

// Empty ARM/Thumb LDMIA (and ARM IB) read one PC word despite writeback
// moving 64 bytes. An optional independent C oracle uses stock mGBA.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-empty-ldm-lanes-")),
    java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java",
    oracle=process.argv[2]&&path.resolve(process.argv[2]);
const run=(bin,args)=>execFileSync(bin,args,{cwd:root,timeout:60000,encoding:"utf8"}).trim();
const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
const probe=`
package com.gba2apk.game;
final class EmptyLdmSourceProbe {
    public static void main(String[] args) {
        int p=Integer.parseUnsignedInt(args[0],16);
        int[] sites={p,p+4,p+8,p+13},buses={0x02001940,0x03002500,0x0e000380,0x0f008d04};
        for(int j=0;j<4;j++)for(int b=0;b<4;b++)for(int lane=0;lane<4;lane++){
            Game g=new Game(new byte[0]);
            if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached program");
            int delta=j==1?4:0,bus=buses[b],source=bus+lane,site=sites[j],state=j==3?0xa00000ff:0xa00000df;
            if(b<2)g.ww(bus+delta,0x020047a7);
            else for(int i=0;i<4;i++)g.wb(bus+delta+i,2+(i&1));
            byte[] before=g.save().clone();
            g.CPSR=state;g.R[3]=source;g.R[15]=site&~1;
            g.R[0]=0x54;g.R[1]=0x75;
            if(Program.run(g,site)<=0)throw new AssertionError("missing lowered transfer");
            if(!java.util.Arrays.equals(before,g.save())||g.R[0]!=0x54||g.R[1]!=0x75)
                throw new AssertionError("transfer unexpectedly mutated data or unrelated registers");
            System.out.printf("%08x %08x %08x%n",g.R[15],g.R[3],g.CPSR);
        }
    }
}
`;
function expected(){
    const buses=[0x02001940,0x03002500,0x0e000380,0x0f008d04],rows=[];
    for(let j=0;j<4;j++)for(const bus of buses)for(let lane=0;lane<4;lane++){
        const word=bus<0x0e000000?0x020047a7:(2+(lane&1))*0x01010101;
        rows.push([word&~(j===3?1:3),bus+lane+(j===2?0:64),j===3?0xa00000ff:0xa00000df]
            .map(x=>(x>>>0).toString(16).padStart(8,"0")).join(" "));
    }
    return rows;
}
function verify(actual,y,label){
    const lines=actual.split("\n");assert.equal(lines.length,y.length);
    for(let j=0;j<y.length;j++)assert.equal(lines[j],y[j],`${label} form=${j>>4} bus=${(j>>>2)&3} lane=${j&3}`);
}
try{
    const check=path.join(tmp,"EmptyLdmSourceProbe.java"),answer=expected();fs.writeFileSync(check,probe);
    for(const off of [0x180,0x434]){
        const cart=path.join(tmp,"synth.gba"),profile=path.join(tmp,"profile.json"),gen=path.join(tmp,"gen"+off),
            classes=path.join(tmp,"classes"+off),rom=Buffer.alloc(0x40100,255);
        rom.writeUInt32LE(0xea00002e,0);rom[0xb2]=0x96;
        rom.writeUInt32LE(0xeafffffe,0xc0);rom.write("SRAM_V113",0x9c0,"ascii");
        [0xe8b30000,0xe9b30000,0xe8930000].forEach((op,i)=>rom.writeUInt32LE(op,off+i*4));
        rom.writeUInt16LE(0xcb00,off+12);
        const p=off+0x08000000;
        fs.writeFileSync(cart,rom);
        fs.writeFileSync(profile,JSON.stringify({seeds:[p,p+4,p+8,p+13],relocations:[],observed:[]}));
        if(oracle)verify(run(oracle,[cart,p.toString(16)]),answer,"native "+off);
        run(process.execPath,["tools/recompiler.js",cart,"24","--profile",profile,"--java-dir",gen,"--no-cartridge"]);
        fs.unlinkSync(cart);
        fs.mkdirSync(classes);
        run(java,["-Xmx300m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
            "-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),check]);
        verify(run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.EmptyLdmSourceProbe",p.toString(16)]),answer,"JVM "+off);
    }
    console.log("128 detached ascending empty LDM results, exact bus lanes, mode and writeback"+(oracle?", 128 mGBA comparisons":""));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
