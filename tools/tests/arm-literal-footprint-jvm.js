"use strict";
// Execute mixed-width original ARMv4T literal loads through the stock Java
// backend. Expected values are fixed by the original test byte pattern, not
// obtained from the footprint diagnostic, the backend, or a cartridge at run time.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),
    os=require("node:os"),{execFileSync}=require("node:child_process");
const root=process.env.GBA_LITERAL_TEST_ROOT||path.resolve(__dirname,"../..");
const cases=[
    ["LDR",0,0xc43d81a7],["LDR",1,0xa7c43d81],["LDR",2,0x81a7c43d],["LDR",3,0x3d81a7c4],
    ["LDRB",0,0x000000a7],["LDRB",3,0x000000c4],
    ["LDRH",0,0x000081a7],["LDRH",1,0xa7000081],["LDRH",2,0x0000c43d],["LDRH",3,0x3d0000c4],
    ["LDRSB",1,0xffffff81],["LDRSB",2,0x0000003d],
    ["LDRSH",0,0xffff81a7],["LDRSH",1,0xffffff81],["LDRSH",2,0xffffc43d],["LDRSH",3,0xffffffc4]
];
const opcodes={LDR:0x051f0000,LDRB:0x055f0000,LDRH:0x015f00b0,LDRSB:0x015f00d0,LDRSH:0x015f00f0};
function build(start,pool,swap){
    const rom=Buffer.alloc(0x480,0xff),w=(at,op)=>rom.writeUInt32LE(op>>>0,at);
    let at=start;
    const emit=op=>{w(at,op);at+=4;};
    const literal=(kind,addr,rd,cond)=>{
        const disp=addr-at-8,m=Math.abs(disp),split=kind!=="LDR"&&kind!=="LDRB";
        assert(m<=(split?0xff:0xfff));
        emit((cond<<28)|opcodes[kind]|(rd<<12)|(disp>=0?0x800000:0)|
            (split?((m&0xf0)<<4)|(m&15):m));
    };
    w(0,0xea000000|((start-8)>>2));rom[0xb2]=0x96;
    rom.set([0xa7,0x81,0x3d,0xc4,0x77,0x9f,0x19,0x24],pool);
    literal("LDR",pool+4,5,14); // independently emitted sentinel loaded once
    emit(0xe3a06402); // MOV r6,#0x02000000
    emit(0xe2866a01); // ADD r6,r6,#0x1000
    emit(0xe3a02005); // MOV r2,#5
    emit(swap?0xe3520004:0xe3520005); // CMP sets opposite Z in the two layouts
    const records=[];
    for(const [n,[kind,lane,result]] of cases.entries()){
        if(n===8){
            // Split live code around the immutable pool; ARM branch skips it.
            assert(at+4<=pool);
            emit(0xea000000|((pool+8-at-8)>>2));
            at=pool+8;
        }
        // Every load family gets one executing condition and a false condition,
        // swapping the polarity between geometries while choosing matching flags.
        for(const enabled of [true,false]){
            emit(0xe1a01005); // MOV r1,r5 seeds a sentinel to distinguish bypass
            literal(kind,pool+lane,1,enabled===!swap?0:1);
            emit(0xe5861000|(4*records.length)); // STR r1,[r6,#offset]
            records.push(enabled?result:0x24199f77);
        }
        assert.equal(records.length,2*(n+1));
    }
    emit(0xe3a07023);emit(0xeafffffe);
    return {rom,records};
}
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
const run=(exe,args)=>execFileSync(exe,args,{cwd:root,encoding:"utf8",stdio:"pipe",maxBuffer:8*1024*1024});
const sources=dir=>fs.readdirSync(dir).filter(n=>n.endsWith(".java")).map(n=>path.join(dir,n));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"arm-literal-jvm-"));
try{
    for(const [i,geometry] of [[0,[0xc0,0x198,false]],[1,[0x224,0x310,true]]]){
        const {rom,records}=build(...geometry);
        const dir=path.join(tmp,String(i)),gen=path.join(dir,"generated"),cls=path.join(dir,"classes"),
            cart=path.join(dir,"synthetic.gba"),probe=path.join(dir,"ArmLiteralProbe.java");
        fs.mkdirSync(cls,{recursive:true});fs.writeFileSync(cart,rom);
        run(process.execPath,["tools/recompiler.js",cart,"256","--profile","tools/profile-empty.json",
            "--java-dir",gen,"--no-cartridge"]);
        fs.unlinkSync(cart);
        fs.writeFileSync(probe,`
package com.gba2apk.game;
final class ArmLiteralProbe {
    public static void main(String[] args) {
        if (!Program.NO_CARTRIDGE) throw new AssertionError("packaging flag");
        Game g=new Game(new byte[0]);
        g.ww(0x02001000-4,0x58b39faf);
        g.ww(0x02001000+${records.length*4},0x2856238b);
        g.stepLogicFrame(700000);
        int[] expected={${records.map(x=>"0x"+x.toString(16)).join(",")}};
        for(int i=0;i<expected.length;i++) {
            int actual=g.rw(0x02001000+i*4);
            if(actual!=expected[i])throw new AssertionError(i+": "+Integer.toHexString(actual));
        }
        if(g.R[7]!=0x23||g.rw(0x02001000-4)!=0x58b39faf||
           g.rw(0x02001000+expected.length*4)!=0x2856238b)
            throw new AssertionError("continuation / guards");
    }
}`);
        run(java,["-Xmx280m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
            "-source","8","-target","8","-d",cls,...sources(gen),
            ...sources(path.join(root,"java/src/com/gba2apk/game")),probe]);
        try{run(java,["-Xmx128m","-cp",cls,"com.gba2apk.game.ArmLiteralProbe"]);}
        catch(e){throw Error(String(e.stderr??e),{cause:e});}
    }
    console.log("ARM literal JVM: 64 detached signed/unsigned active and bypass results across two layouts");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
