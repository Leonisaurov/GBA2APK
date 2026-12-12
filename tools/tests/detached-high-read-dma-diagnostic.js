"use strict";
// Keep the CPU pipeline live across the guest DMA trigger and load interval.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-high-read-dma-")),
    oracle=process.argv[2]&&path.resolve(process.argv[2]);
assert(oracle,"pass compiled high-read-dma-mgba.c");
const strict=process.env.HIGH_READ_STRICT==="1";
const run=(bin,args)=>execFileSync(bin,args,{encoding:"utf8",cwd:root,timeout:90000}).trim();
const src=d=>fs.readdirSync(d).filter(x=>x.endsWith(".java")).map(x=>path.join(d,x));
const hex=x=>(x>>>0).toString(16).padStart(8,"0");
try{
    const rom=Buffer.alloc(0x2000,255),base=0x08000000,keys=[],rows=[],model=[];
    rom[0xb2]=0x96;rom.writeUInt32LE(0xea00002e,0);rom.writeUInt32LE(0xeafffffe,0xc0);
    for(const [id,layout] of [0x200,0xc00].entries())for(const thumb of [false,true])
    for(let gap=0;gap<8;gap++){
        const at=layout+(thumb?0x300:0)+gap*0x40,key=base+at+Number(thumb),
            step=thumb?2:4, load=at+(gap+1)*step;
        const put=(p,word,half)=>thumb?rom.writeUInt16LE(half,p):rom.writeUInt32LE(word,p);
        keys.push(key);
        for(let i=1;i<=gap;i++)put(at+i*step,0xe1a0c00c,0x46c0);
        put(at,0xe5812000,0x600a); // STR r2,[r1], immediate DMA3 CNT
        put(load,0xe5930000,0x6818); // LDR r0,[r3], outside the mapped address window
        put(load+step,0xe1a0c00c,0x46c0);
        put(load+step*2,0xe3a07049,0x2749); // Nonzero later prefetch; mark completion
        put(load+step*3,0xeafffffe,0xe7fe);
        for(const enabled of [false,true])for(const width of [2,4]){
            const source=(id?0x03000000:0x02000000)+0x620,dst=(id?0x02000000:0x03000000)+0xc10,
                target=0x12000500,control=1|(enabled?0xc0000000:0x40000000)|(width===4?0x04000000:0),
                data=id?0x63d814b7:0x59ac7e16,irq=enabled?0x0800:0,
                latched=width===4?data:(data&65535)*65537,
                payload=!enabled?0x9afb4328:width===4?data:0x9afb0000|(data&65535),
                prefetch=thumb?0x27492749:0xe3a07049;
            rows.push([key,source,dst,target,control,data].map(hex).join(" "));
            model.push({id,thumb,gap,enabled,width,irq,payload,latched,prefetch,load:base+load,step});
        }
    }
    const cart=path.join(tmp,"fixture.gba"),matrix=path.join(tmp,"matrix"),profile=path.join(tmp,"profile.json"),
        gen=path.join(tmp,"java"),check=path.join(tmp,"DmaOpenBusCorridor.java"),classes=path.join(tmp,"classes");
    fs.writeFileSync(cart,rom);fs.writeFileSync(matrix,rows.join("\n")+"\n");
    fs.writeFileSync(profile,JSON.stringify({seeds:keys,relocations:[]}));
    const stock=run(oracle,[cart,matrix]).split("\n").map(line=>line.split(" "));
    assert.equal(stock.length,model.length);
    let copied=0,fetch=0;
    for(const [i,m] of model.entries()){
        const [actual,dest,irq,dmaPc]=stock[i],resume=parseInt(dmaPc,16);
        assert.equal(dest,hex(m.payload),"native DMA payload");
        assert.equal(irq,hex(m.irq),"native DMA IRQ while CPU IRQ masked");
        if(actual===hex(m.latched)){
            assert(m.enabled&&m.gap===0,"only a completed adjacent DMA feeds the bus in this fixture");
            // The LDR's architectural PC is its address+2 instructions.
            // A one-instruction difference from observed dmaPC is the
            // core's last-DMA branch; the values are distinct by design.
            assert.equal(m.load+2*m.step-resume,m.step);
            copied++;
        }else{
            assert.equal(actual,hex(m.prefetch),"unexpected native bus path "+JSON.stringify(m));
            fetch++;
        }
    }
    assert.equal(copied,8);assert.equal(fetch,120);
    run(process.execPath,["tools/recompiler.js",cart,"200","--profile",profile,"--java-dir",gen,
        "--no-cartridge","--audit",path.join(tmp,"audit.json"),...(strict?["--strict-high-cpu-reads"]:[])]);fs.unlinkSync(cart);
    fs.writeFileSync(check,`
package com.gba2apk.game;
import java.nio.file.*;
final class DmaOpenBusCorridor {
    public static void main(String[] args)throws Exception{
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        for(String line:Files.readAllLines(Paths.get(args[0]))){
            String[] s=line.split(" ");int[] v=new int[s.length];
            for(int i=0;i<s.length;i++)v[i]=Integer.parseUnsignedInt(s[i],16);
            Game g=new Game(new byte[0]);
            g.ww(v[1],v[5]);g.ww(v[2],0x9afb4328);g.ww(v[3]&0x0fffffff,0xc4a13e57);
            g.ww(0x040000d4,v[1]);g.ww(0x040000d8,v[2]);
            g.CPSR=0xdf|((v[0]&1)<<5);g.R[15]=v[0]&~1;
            g.R[1]=0x040000dc;g.R[2]=v[4];g.R[3]=v[3];
            String result=null;
            try{
                for(int i=0;i<16&&g.R[7]!=0x49;i++)
                    if(Program.run(g,g.R[15]|((g.CPSR>>>5)&1))<=0)throw new AssertionError("missing lowered block");
                if(g.R[7]!=0x49)throw new AssertionError("did not execute");
                result=String.format("%08x",g.R[0]);
            }catch(IllegalStateException e){
                if(args.length!=2||!e.getMessage().startsWith("lectura CPU alta sin procedencia")||
                    !e.getMessage().contains("dirección=0x12000500 ancho=4")||g.R[7]!=0||g.R[0]!=0)throw e;
                result="refused";
            }
            System.out.printf("%s %08x %08x%n",result,g.rw(v[2]),g.rh(0x04000202));
        }
    }
}`);
    const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
    run(java,["-Xmx260m","-XX:ActiveProcessorCount=2","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...src(gen),...src(path.join(root,"java/src/com/gba2apk/game")),check]);
    const got=run(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.DmaOpenBusCorridor",matrix,...(strict?["strict"]:[])]).split("\n").map(e=>e.split(" "));
    assert.equal(got.length,model.length);
    for(const [i,m] of model.entries()){
        assert.equal(got[i][0],strict?"refused":"c4a13e57","high CPU read policy");
        assert.deepEqual(got[i].slice(1),stock[i].slice(1,3),"DMA/IRQ controls "+JSON.stringify(m));
    }
    const examples=model.map((m,i)=>({m,i})).filter(({m,i})=>stock[i][0]===hex(m.latched));
    for(const {m,i} of examples.filter(({m})=>m.id===0))
        console.log("retired DMA",m.thumb?"Thumb":"ARM","gap="+m.gap,"width="+m.width,"value="+stock[i][0]);
    console.log("HIGH_READ_DMA "+model.length+" paired cases; stock deferred DMA="+copied+
        ", stock instruction prefetch="+fetch+(strict?"; Java refuses high reads without changing DMA/IF":"; Java still aliases every high read"));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
