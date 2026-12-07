"use strict";
// Independently laid out ARM post-index and Thumb block-transfer CRT loops.
// Exercise the real translator and detached Java, without editing emitted code.
const assert = require("node:assert/strict"), fs = require("node:fs"),
    path = require("node:path"), os = require("node:os"), {spawnSync} = require("node:child_process");
const root = path.resolve(__dirname, "../.."), temp = fs.mkdtempSync(path.join(os.tmpdir(), "crt-copy-family-"));
const base = 0x08000000;
const specs = [
    {name:"arm-post-index", p:0x150, data:0x458, src:4, dst:7, count:2, lanes:[3], dest:0x02001340},
    {name:"thumb-block-transfer", p:0x1b2, data:0x520, src:6, dst:5, count:1, lanes:[0,4], dest:0x03001298},
];
function fixture(spec, fromWram) {
    const {p,data,src,dst,count,lanes,dest,name} = spec, thumb = name.startsWith("thumb");
    const rom = Buffer.alloc(0x700), w = (p,v) => rom.writeUInt32LE(v>>>0,p),
        h = (p,v) => rom.writeUInt16LE(v,p);
    const n = 3, stride = 4*lanes.length;
    const source = fromWram ? 0x02002418 : base+data;
    const bytes = Array.from({length:n*stride}, (_,i) => (117 + 43*i + lanes.length*9)&255);
    rom.set(bytes,data);
    rom[0xb2] = 0x96;
    if (thumb) {
        w(0,0xea00002e); w(0xc0,0xe59f7000); w(0xc4,0xe12fff17); w(0xc8,base+p+1);
        const pool = (p+24)&~3, literal = (at,slot,r) => 0x4800+(r<<8)+((slot-((at+4)&~3))>>2);
        const list = lanes.reduce((mask,r) => mask | 1<<r, 0);
        [
            literal(p,pool,src), literal(p+2,pool+4,dst), 0x2000+(count<<8)+n*stride,
            0xc800+(src<<8)+list, 0xc000+(dst<<8)+list,
            0x3800+(count<<8)+stride, 0xd1fb, 0xe7fe,
        ].forEach((v,i) => h(p+2*i,v));
        w(pool,source); w(pool+4,dest);
    } else {
        w(0,0xea000000+((p-8)>>2));
        [
            0xe59f0020+(src<<12), 0xe59f0020+(dst<<12), 0xe3a00000+(count<<12)+n*stride,
            0xe4900004+(src<<16)+(lanes[0]<<12), 0xe4800004+(dst<<16)+(lanes[0]<<12),
            0xe2500000+(count<<16)+(count<<12)+stride, 0x1afffffb, 0xeafffffe,
        ].forEach((v,i) => w(p+4*i,v));
        w(p+40,source); w(p+44,dest);
    }
    return {rom, source, bytes};
}
function run(bin,args) {
    const r=spawnSync(bin,args,{cwd:root,encoding:"utf8",maxBuffer:4*1024*1024});
    if(r.error) throw r.error;
    assert.equal(r.status,0,r.stdout+r.stderr);
    return r.stdout;
}
function javaSources(dir) {
    return fs.readdirSync(dir).filter(f=>f.endsWith(".java")).map(f=>path.join(dir,f));
}
function live(spec, mode) {
    const fromWram=mode==="detached-wram", denied=mode==="detached-cart", detached=mode!=="attached";
    const {rom,source,bytes}=fixture(spec,fromWram);
    const dir=path.join(temp,spec.name+"-"+mode), build=path.join(dir,"classes"), gen=path.join(dir,"gen");
    fs.mkdirSync(build,{recursive:true});
    const cart=path.join(dir,"input.gba"), probe=path.join(dir,"CopyFamilyProbe.java");
    fs.writeFileSync(cart,rom);
    run(process.execPath,["tools/recompiler.js",cart,"256","--profile","tools/profile-empty.json","--java-dir",gen,
        ...(detached?["--no-cartridge","--typed-crt"]:[])]);
    if(detached)fs.unlinkSync(cart);
    fs.writeFileSync(probe,`
package com.gba2apk.game;
import java.nio.file.*;
final class CopyFamilyProbe {
    static void eq(int found,int expected,String label) {
        if(found!=expected)throw new AssertionError(label+": "+Integer.toHexString(found)
            +" != "+Integer.toHexString(expected));
    }
    public static void main(String[] args)throws Exception {
        if(Program.NO_CARTRIDGE!=${detached})throw new AssertionError("Wrong cartridge policy");
        byte[] cart=${detached?"new byte[0]":"Files.readAllBytes(Paths.get(args[0]))"};
        Game g=new Game(cart);
        final int source=${source}, dest=${spec.dest};
        int[] bytes={${bytes.join(",")}};
        if(${fromWram})for(int i=0;i<bytes.length;i++)g.wb(source+i,bytes[i]);
        for(int i=-1;i<=bytes.length;i++)g.wb(dest+i,0x6d);
        boolean refused=false;
        try {g.stepLogicFrame(700000);}
        catch(IllegalStateException e) {
            if(!${denied} || !e.getMessage().startsWith("lectura de cartucho no traducida: 0x"
                + Integer.toHexString(source)+" "))throw e;
            refused=true;
        }
        if(refused!=${denied})throw new AssertionError("Unexpected cartridge refusal: "+refused);
        for(int i=0;i<bytes.length;i++)eq(g.rb(dest+i),refused?0x6d:bytes[i],"payload "+i);
        eq(g.rb(dest-1),0x6d,"left guard");eq(g.rb(dest+bytes.length),0x6d,"right guard");
        if(!refused){
            eq(g.R[${spec.src}],source+bytes.length,"source writeback");
            eq(g.R[${spec.dst}],dest+bytes.length,"destination writeback");
            eq(g.R[${spec.count}],0,"loop counter");
        }
    }
}`);
    const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
    run(java,["-Xmx260m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",build,...javaSources(gen),...javaSources("java/src/com/gba2apk/game"),probe]);
    run(java,["-Xmx128m","-cp",build,"com.gba2apk.game.CopyFamilyProbe",cart]);
}
try{
    for(const spec of specs)for(const mode of ["attached","detached-wram","detached-cart"])live(spec,mode);
    console.log("CRT copy boundary: ARM scalar and Thumb block transfer; four exact copy controls, two stock typed-CRT cartridge refusals without destination writes");
} finally {fs.rmSync(temp,{recursive:true,force:true});}
