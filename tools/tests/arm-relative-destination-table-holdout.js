"use strict";
// ARM uses signed offsets from a live, guest-initialized table. An optional
// pair of statically encoded but untaken branches lets the same real ADD PC
// run when both target bodies are available. No destination pointer is stored.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=process.env.GBA_ARM_RELATIVE_TABLE_ROOT||path.resolve(__dirname,"../..");
const expectResolved=process.argv.includes("--expect-resolved");
const B=0x08000000, WRAM=0x02000000;
const layouts=[
    {entry:0x1c0,target:[0x148,0x280],pool:0x400},
    {entry:0x2a4,target:[0x21c,0x398],pool:0x530}
];
function fixture(s,anchored){
    const rom=Buffer.alloc(0x700,0xff),w=(at,v)=>rom.writeUInt32LE(v>>>0,at);
    let at=s.entry;
    const emit=v=>{w(at,v);at+=4;};
    const branch=(pc,to,cond)=>((cond<<28)|0x0a000000|(((to-pc-8)>>2)&0xffffff))>>>0;
    const load=(pc,pool)=>{
        const d=pool-pc-8;
        assert(d>=0&&d<=4095);
        return 0xe59f1000|d;
    };
    rom[0xb2]=0x96;w(0,branch(0,s.entry,14));
    emit(0xe3a04402); // MOV r4,#0x02000000
    emit(load(at,s.pool));emit(0xe5841000);
    emit(load(at,s.pool+4));emit(0xe5841004);
    emit(0xe1500000); // CMP r0,r0: both conditional control branches are false.
    for(const dst of s.target)emit(anchored?branch(at,dst,1):0xe1a0a00a);
    emit(0xe7945100); // LDR r5,[r4,r0,LSL #2]
    const add=at;
    emit(0xe08ff005); // ADD pc,pc,r5; ARM PC operand is address + 8.
    const offsets=s.target.map(dst=>dst-add-8);
    assert(offsets[0]<0&&offsets[1]>0);
    offsets.forEach((v,i)=>w(s.pool+4*i,v));
    s.target.forEach((p,i)=>{
        w(p,0xe3a07065+i);w(p+4,0xef030000);w(p+8,0xeafffffe);
    });
    for(let at=0;at+4<=rom.length;at++){
        const v=rom.readUInt32LE(at);
        for(const dst of s.target){
            assert.notEqual(v,B+dst,"unexpected absolute ARM target");
            assert.notEqual(v,B+dst+1,"unexpected tagged target");
        }
    }
    return {rom,offsets};
}
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
function run(exe,args){
    try{return execFileSync(exe,args,{cwd:root,encoding:"utf8",maxBuffer:10*1024*1024,stdio:"pipe"});}
    catch(e){throw Error((e.stdout||"")+(e.stderr||"")||e.message);}
}
function verify(s,anchored,temp){
    const {rom,offsets}=fixture(s,anchored),missing=!anchored&&!expectResolved,
        dir=fs.mkdtempSync(path.join(temp,"case-")),cart=path.join(dir,"fixture.gba"),
        output=path.join(dir,"out"),classes=path.join(dir,"classes"),probe=path.join(dir,"Probe.java");
    fs.writeFileSync(cart,rom);fs.mkdirSync(classes);
    run(process.execPath,["tools/recompiler.js",cart,"64","--profile","tools/profile-empty.json",
        "--java-dir",output,"--no-cartridge"]);
    fs.unlinkSync(cart);
    const java=sources(output),blocks=java.filter(x=>/^JavaBlock.*\.java$/.test(path.basename(x)))
        .map(x=>fs.readFileSync(x,"utf8")).join("\n");
    for(const dst of s.target){
        const dispatch=k=>blocks.includes("case 0x"+k.toString(16)+":");
        assert.equal(dispatch(B+dst),!missing,"ARM target expected outcome");
        assert(!dispatch(B+dst+1),"ADD PC must preserve ARM");
    }
    fs.writeFileSync(probe,`
package com.gba2apk.game;
final class Probe {
    static void eq(int got,int expected,String label) {
        if(got!=expected)throw new AssertionError(label+": "+Integer.toHexString(got));
    }
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("detached policy");
        final int[] targets={${s.target.map(v=>B+v)}},offsets={${offsets}};
        for(int index=0;index<2;index++){
            Game g=new Game(new byte[0]);int selected=index,base=${WRAM};
            g.R[0]=index;
            g.ww(base,0x89aaf026);g.ww(base+4,0xe91b6c24);g.ww(base+8,0xd4713a20);
            final int[] seen={0,0,0};
            g.blockObserver=k->{
                if(k==targets[selected]){seen[0]++;seen[1]=g.CPSR;}
                if(k==targets[1-selected])seen[2]++;
            };
            boolean refused=false;
            try {g.stepLogicFrame(128);}
            catch(IllegalStateException e){
                if(!${missing}||!e.getMessage().startsWith("bloque sin traducir PC="+Integer.toHexString(targets[index])+" modo=ARM"))throw e;
                eq(g.R[15],targets[index],"exact missing PC");refused=true;
            }
            if(refused!=${missing})throw new AssertionError("unexpected refusal");
            eq(seen[0],1,"selected dispatch attempts");eq(seen[2],0,"other entry never used");
            eq(seen[1],0x6000001f,"CPSR at dispatch");
            eq(g.R[7],refused?0:0x65+index,"selected marker");
            eq(g.R[5],offsets[index],"indexed load kept full signed bits");
            eq(g.rw(base),offsets[0],"first initialized entry");
            eq(g.rw(base+4),offsets[1],"second initialized entry");
            eq(g.rw(base+8),0xd4713a20,"table guard");
        }
    }
}`);
    const bin=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
    run(bin,["-Xmx240m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...java,...sources(path.join(root,"java/src/com/gba2apk/game")),probe]);
    run(bin,["-Xmx96m","-cp",classes,"com.gba2apk.game.Probe"]);
}
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"arm-rel-table-"));
try{
    for(const s of layouts)for(const anchored of [true,false])verify(s,anchored,temp);
    console.log(expectResolved?"ARM relative destination table: 8 exact detached JVM paths":
        "ARM relative destination table: four anchored paths pass and four live computed targets are absent");
}finally{fs.rmSync(temp,{recursive:true,force:true});}
