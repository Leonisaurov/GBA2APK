"use strict";

// Real ARM/Thumb static BitUnPack partial and CpuFastSet fill outputs, never dynamic ROM reads.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"../..");
const {inspect}=require(path.join(root,"tools/bios-visual-lowering.js"));
const ROM=0x08000000;
const FILL=0x9e72ca46, CTRL=0x01000008;
const services=[
    {service:0x10, packet:[0x9a,0xbc,0xe1], output:[]},
    {service:0x10, packet:[7,3,28,44,51,98,78,22,0xff,0xae,0x56], output:[7,3,28,44,51,98,78,22]},
    {service:0x0c, packet:[0x46,0xca,0x72,0x9e], output:Array(8).fill([0x46,0xca,0x72,0x9e]).flat()}
];
const venues=[
    {thumb:false,entry:0x178,pool:0x1a8,resource:0x290,base:0x03002000},
    {thumb:true,entry:0x242,pool:0x278,resource:0x310,base:0x03002600}
];
function fixture(v,packet,service){
    const rom=Buffer.alloc(0x580,0xff),{entry,pool,resource,thumb,base}=v,
        src=ROM+resource,dst=base, arg=service===0x10?ROM+resource+0x20:CTRL;
    const w=(a,x)=>rom.writeUInt32LE(x>>>0,a),h=(a,x)=>rom.writeUInt16LE(x,a);
    const br=(a,to)=>w(a,0xea000000|(((to-a-8)>>2)&0xffffff));
    rom[0xb2]=0x96;
    w(pool,src);w(pool+4,dst);w(pool+8,arg);
    rom.set(packet,resource);
    if(service===0x10){
        h(resource+0x20,packet.length);h(resource+0x22,0x0808);w(resource+0x24,0);
    }
    let swi;
    if(thumb){
        br(0,0xc0);w(0xc0,0xe59f5000);w(0xc4,0xe12fff15);w(0xc8,ROM+entry+1);
        const load=(a,r,slot)=>h(a,0x4800|(r<<8)|((slot-((a+4)&~3))>>>2));
        load(entry,0,pool);load(entry+2,1,pool+4);load(entry+4,2,pool+8);swi=entry+6;
        h(swi,0xdf00|service);h(swi+2,0x275b);h(swi+4,0xdf03);h(swi+6,0xe7fe);
    }else{
        br(0,entry);
        const load=(a,r,slot)=>w(a,0xe59f0000|(r<<12)|(slot-a-8));
        load(entry,0,pool);load(entry+4,1,pool+4);load(entry+8,2,pool+8);swi=entry+12;
        w(swi,0xef000000|(service<<16));w(swi+4,0xe3a0705b);w(swi+8,0xef030000);w(swi+12,0xeafffffe);
    }
    return {rom,src,dst,swi,arg};
}
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const sources=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
function run(exe,args){
    const r=spawnSync(exe,args,{cwd:root,encoding:"utf8",maxBuffer:4*1024*1024});
    if(r.error)throw r.error;
    assert.equal(r.status,0,r.stdout+r.stderr);
}
function test(v,{service,packet,output},tmp){
    const {rom,src,dst,swi,arg}=fixture(v,packet,service), plan=inspect(rom,swi,v.thumb);
    assert.ok(plan,"static input must be actually translated");
    assert.equal(plan.source,src);assert.equal(plan.sourceEnd,src+packet.length);
    assert.equal(plan.dest,dst);assert.equal(plan.destEnd,dst+output.length);
    if(service===0x10){
        assert.ok(plan.bitPackPartial);
        assert.deepEqual(plan.data,output);
    }else{
        assert.ok(plan.fast);
        assert.equal(plan.fill,FILL);
    }
    const dir=fs.mkdtempSync(path.join(tmp,"case-")),cart=path.join(dir,"input.gba"),gen=path.join(dir,"gen"),
        cls=path.join(dir,"classes"),probe=path.join(dir,"TypedStoreLock.java");
    fs.mkdirSync(cls);fs.writeFileSync(cart,rom);
    run(process.execPath,["tools/recompiler.js",cart,"96","--profile","tools/profile-empty.json",
        "--java-dir",gen,"--no-cartridge","--bios-visual"]);
    fs.unlinkSync(cart);
    assert.match(fs.readFileSync(path.join(gen,"NativeBiosVisual.java"),"utf8"),service===0x10?/installBitPackPartial\(g,/:/g\.installFastFill\(/);
    fs.writeFileSync(probe,`
package com.gba2apk.game;
import java.util.Arrays;
final class TypedStoreLock {
    static void check(boolean ok,String why){if(!ok)throw new AssertionError(why);}
    static void test(int offset) {
        Game g=new Game(new byte[0]);
        final int source=${src}, dest=${dst}, base=${v.base}, lock=base+offset;
        final int[] output={${output.join(",")}};
        boolean conflict=output.length!=0&&lock<dest+output.length&&lock+16>dest;
        for(int i=-20;i<56;i+=4)g.ww(base+i,0x6f4d39a5+i);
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
        check(g.R[0]==source+(conflict?0:${service===0x10?packet.length:0})&&g.R[1]==dest+(conflict?0:output.length)&&g.R[2]==${arg}&&
            g.R[7]==(conflict?0:0x5b)&&g.R[3]==(conflict||${service!==0x0c}?0:(int)${FILL}L),label+" pointers or continuation");
        g.requireTypedCrtCode(lock,12);
    }
    public static void main(String[] args) {
        check(Program.NO_CARTRIDGE,"must be detached");
        for(int offset:new int[]{-16,-4,0,4,8,28,32})test(offset);
    }
}`);
    run(java,["-Xmx256m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",cls,...sources(gen),
        ...sources(path.join(root,"java/src/com/gba2apk/game")),probe]);
    run(java,["-Xmx96m","-cp",cls,"com.gba2apk.game.TypedStoreLock"]);
}
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"bios-static-typed-store-"));
try{
    for(const v of venues)for(const spec of services)test(v,spec,temp);
    console.log("PASS 26 exact BitUnPack/FastFill outputs (including no stores) and 16 atomic ARM/Thumb locked-destination refusals");
}finally{fs.rmSync(temp,{recursive:true,force:true});}
