"use strict";

// Real ARM/Thumb static BIOS resource outputs, never dynamic ROM reads.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../..");
const {inspect}=require(path.join(root,"tools/bios-visual-lowering.js"));
const ROM=0x08000000;
const services=[
    {service:0x11, packet:[0x10,5,0,0,0x40,0xad,0x10,0], output:Array(5).fill(0xad), offset:0},
    {service:0x14, packet:[0x30,5,0,0,0x82,0xa5], output:[165,165,165,165,165,0,0,0], offset:3},
    {service:0x18, packet:[0x82,8,0,0,1,2,2,2,3,2,4,2], output:[1,2,3,4,6,6,10,8], offset:0}
];
const venues=[
    {thumb:false,entry:0x178,pool:0x1a8,resource:0x290,base:0x03002000},
    {thumb:true,entry:0x242,pool:0x278,resource:0x310,base:0x03002600}
];
function fixture(v,packet,service,offset){
    const rom=Buffer.alloc(0x580,0xff),{entry,pool,resource,thumb,base}=v,
        src=ROM+resource,dst=base+offset;
    const w=(a,x)=>rom.writeUInt32LE(x>>>0,a),h=(a,x)=>rom.writeUInt16LE(x,a);
    const br=(a,to)=>w(a,0xea000000|(((to-a-8)>>2)&0xffffff));
    rom[0xb2]=0x96;
    w(pool,src);w(pool+4,dst);
    rom.set(packet,resource);
    let swi;
    if(thumb){
        br(0,0xc0);w(0xc0,0xe59f5000);w(0xc4,0xe12fff15);w(0xc8,ROM+entry+1);
        const load=(a,r,slot)=>h(a,0x4800|(r<<8)|((slot-((a+4)&~3))>>>2));
        h(entry,0x2255);load(entry+2,0,pool);load(entry+4,1,pool+4);swi=entry+6;
        h(swi,0xdf00|service);h(swi+2,0x275b);h(swi+4,0xdf03);h(swi+6,0xe7fe);
    }else{
        br(0,entry);
        const load=(a,r,slot)=>w(a,0xe59f0000|(r<<12)|(slot-a-8));
        w(entry,0xe3a02055);load(entry+4,0,pool);load(entry+8,1,pool+4);swi=entry+12;
        w(swi,0xef000000|(service<<16));w(swi+4,0xe3a0705b);w(swi+8,0xef030000);w(swi+12,0xeafffffe);
    }
    return {rom,src,dst,swi};
}
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
function run(exe,args){
    const r=spawnSync(exe,args,{cwd:root,encoding:"utf8",maxBuffer:4*1024*1024});
    if(r.error)throw r.error;
    assert.equal(r.status,0,r.stdout+r.stderr);
}
function test(v,{service,packet,output,offset},tmp){
    const {rom,src,dst,swi}=fixture(v,packet,service,offset), plan=inspect(rom,swi,v.thumb);
    assert.ok(plan,"static input must be actually translated");
    assert.equal(plan.source,src);assert.equal(plan.sourceEnd,src+packet.length);
    assert.equal(plan.dest,dst);assert.equal(plan.destEnd,dst+output.length);
    assert.deepEqual(plan.data,service===0x14?output.slice(0,5):output);
    const dir=fs.mkdtempSync(path.join(tmp,"case-")),cart=path.join(dir,"input.gba"),gen=path.join(dir,"gen"),
        cls=path.join(dir,"classes"),probe=path.join(dir,"Lz11StaticLock.java");
    fs.mkdirSync(cls);fs.writeFileSync(cart,rom);
    run(process.execPath,["tools/recompiler.js",cart,"96","--profile","tools/profile-empty.json",
        "--java-dir",gen,"--no-cartridge","--bios-visual"]);
    fs.unlinkSync(cart);
    assert.match(fs.readFileSync(path.join(gen,"NativeBiosVisual.java"),"utf8"),service===0x18?/g\.installBiosDiff16Wram\(/:/g\.installBiosDecoded\(/);
    fs.writeFileSync(probe,`
package com.gba2apk.game;
import java.util.Arrays;
final class Lz11StaticLock {
    static void check(boolean ok,String why){if(!ok)throw new AssertionError(why);}
    static void test(int offset) {
        Game g=new Game(new byte[0]);
        final int source=${src}, dest=${dst}, base=${v.base}, lock=base+offset;
        final int[] output={${output.join(",")}};
        boolean conflict=lock<dest+output.length&&lock+16>dest;
        for(int i=-20;i<36;i+=4)g.ww(base+i,0x6f4d39a5+i);
        g.R[0]=0x080004c0;g.R[1]=lock;g.R[2]=0x84000004;
        g.installTypedCrtForwarders(g.R[0],g.R[1],g.R[2],new int[]{0x08000243});
        byte[] expected=g.iwram.clone();
        if(!conflict)for(int i=0;i<output.length;i++)expected[(dest&0x7fff)+i]=(byte)output[i];
        boolean rejected=false;
        try {g.stepLogicFrame(256);}
        catch(IllegalStateException ex){
            if(!conflict||!ex.getMessage().startsWith("reescritura de puente CRT traducido"))throw ex;
            rejected=true;
        }
        String label="${v.thumb?"Thumb":"ARM"} static SWI ${service.toString(16)} offset="+offset;
        check(rejected==conflict,label+" lock result");
        check(Arrays.equals(expected,g.iwram),label+" unexpected IWRAM change");
        check(g.R[0]==source+(conflict?0:${packet.length})&&g.R[1]==dest+(conflict?0:output.length)&&g.R[2]==0x55&&
            g.R[7]==(conflict?0:0x5b),label+" pointers or continuation");
        g.requireTypedCrtCode(lock,12);
    }
    public static void main(String[] args) {
        check(Program.NO_CARTRIDGE,"must be detached");
        for(int offset:new int[]{-16,-4,0,4,8,12,16})test(offset);
    }
}`);
    run(java,["-Xmx256m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",cls,...sources(gen),
        ...sources(path.join(root,"java/src/com/gba2apk/game")),probe]);
    run(java,["-Xmx96m","-cp",cls,"com.gba2apk.game.Lz11StaticLock"]);
}
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bios-static-lz-lock-"));
try{
    for(const v of venues)for(const spec of services)test(v,spec,temp);
    console.log("PASS 22 exact static BIOS outcomes and 20 atomic ARM/Thumb locked-destination refusals");
}finally{fs.rmSync(temp,{recursive:true,force:true});}
