"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const {translateThumb}=require("../arm");
const {lower}=require("../thumb-compact-interval-load");
const emit=require("../java_backend");
const B=0x08000000;
const word=i=>(Math.imul(i,0xd942f371)^0xe3f6b75b)>>>0;

function fixture(n,base,regs,off,pcOff){
    const stride=4*regs.length,bytes=n*stride,start=B+off,pc=B+pcOff,rom=Buffer.alloc(off+bytes+32,0xff);
    rom[0xb2]=0x96;
    const op=0xc800|(base<<8)|regs.reduce((m,r)=>m|1<<r,0);
    rom.writeUInt16LE(op,pcOff);rom.writeUInt16LE(0x4770,pcOff+2);
    const cells=Array.from({length:bytes/4},(_,i)=>({address:start+4*i,width:4,value:word(i)}));
    for(const c of cells)rom.writeUInt32LE(c.value,c.address-B);
    const owner={id:"source",owner:"fixture initialized section",type:"immutable-copy-source",start,bytes,cells};
    const original=translateThumb(op,pc,null),params={key:pc+1,original,start,bytes,id:owner.id,claims:[owner]};
    const q=lower(rom,params);
    assert.equal(q.status,"guarded-compact-thumb-interval-load");assert.equal(q.iterations,n);
    assert.deepEqual(q.registers,regs);assert.equal(q.words*4,bytes);assert.equal(q.admission,false);
    assert.equal((q.code.match(/readProvedCartWord/g)||[]).length,regs.length);
    assert.ok(!q.code.includes("switch("));assert.ok(q.code.includes("else { "+original+" }"));
    const last=owner.cells.at(-1), conflicts={
        id:"conflict",owner:"other",type:"immutable-copy-source",start:last.address,bytes:4,cells:[last]
    };
    const denials=[
        {claims:[{...owner,cells:cells.slice(0,-1)}]},
        {claims:[{...owner,cells:[...cells.slice(0,-1),{...last,value:last.value^1}]}]},
        {claims:[{...owner,aliases:[1]}]},
        {protectedSpans:[{start:start+bytes-1,bytes:1}]},
        {protectedSpans:[{start:start+bytes-1+0x02000000,bytes:1}]},
        {claims:[owner,conflicts]},
        {start:start+4},{bytes:bytes-2},{original:original+" R[0]=1;"},{key:pc}
    ];
    for(const change of denials){
        const denied=lower(rom,{...params,...change});
        assert.equal(denied.status,"unchanged",JSON.stringify(change));
        assert.equal(denied.code,change.original??original);
    }
    return {rom,pc,base,regs,start,bytes,stride,n,code:q.code};
}

function runJvm(f){
    const d=fs.mkdtempSync(path.join(os.tmpdir(),"compact-ldm-"));
    try{
        const pc=f.pc, key=pc+1, rows=f.regs.join(",");
        emit(d,f.rom,key,[{key,ninstr:2,lines:[f.code,translateThumb(0x4770,pc+2,null).replace(/goto gba_dispatch;/g,"return;")]}],true,false);
        fs.writeFileSync(path.join(d,"Probe.java"),[
            "package com.gba2apk.game;",
            "final class Probe {",
            "  static final int KEY="+key+", START="+f.start+", N="+f.n+", STRIDE="+f.stride+", BASE="+f.base+";",
            "  static final int[] LANES={"+rows+"};",
            "  static int word(int i){return (i*0xd942f371)^0xe3f6b75b;}",
            "  static void ck(boolean ok){if(!ok)throw new AssertionError();}",
            "  static void reset(Game g,int addr){",
            "    for(int r=0;r<8;r++)g.R[r]=0x77889900+r;",
            "    g.R[BASE]=addr;g.R[14]=0x080000c1;g.R[15]=KEY-1;g.CPSR=0xa000003f;",
            "  }",
            "  public static void main(String[] args){",
            "    ck(Program.NO_CARTRIDGE);Game g=new Game(new byte[0]);",
            "    for(int i=0;i<N;i++){",
            "      int addr=START+i*STRIDE, raw=addr+(i&3), offset=i*LANES.length;",
            "      reset(g,raw);int[] seen={0};",
            "      g.wordObserver=(read,a,w)->{if(read){",
            "        int j=seen[0]++;if(a!=addr+j*4||w!=word(offset+j))throw new AssertionError(a+\" actual word \"+w+\" vs \"+word(offset+j)+\" offset \"+(offset+j));",
            "        if(j!=0)ck(g.R[LANES[j-1]]==word(offset+j-1));",
            "      }};",
            "      ck(Program.run(g,KEY)!=0&&seen[0]==LANES.length);",
            "      for(int j=0;j<LANES.length;j++)ck(g.R[LANES[j]]==word(offset+j));",
            "      ck(g.R[BASE]=="+(f.regs.includes(f.base)?"word(offset+"+f.regs.indexOf(f.base)+")":"raw+STRIDE")+
                "&&g.CPSR==0xa000003f&&g.R[15]==0x080000c0);",
            "    }",
            "    g.wordObserver=null;",
            "    int ram=0x03000120;",
            "    for(int j=0;j<LANES.length;j++)g.ww(ram+j*4,0x43215678+j);",
            "    reset(g,ram+1);ck(Program.run(g,KEY)!=0);",
            "    for(int j=0;j<LANES.length;j++)ck(g.R[LANES[j]]==0x43215678+j);",
            "    int[] rejects={START-4,START+N*STRIDE,START+0x02000000"+(f.stride>4?",START+4":"")+"};",
            "    for(int a:rejects){",
            "      reset(g,a);try{Program.run(g,KEY);throw new AssertionError();}",
            "      catch(IllegalStateException e){ck(e.getMessage().contains(\"lectura de cartucho no traducida\"));}",
            "      ck(g.R[BASE]==a);",
            "    }",
            "  }",
            "}"
        ].join("\n")+"\n");
        const runtime=path.resolve(__dirname,"../../java/src/com/gba2apk/game");
        const src=p=>fs.readdirSync(p).filter(n=>n.endsWith(".java")).map(n=>path.join(p,n));
        const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java", out=path.join(d,"classes");
        execFileSync(java,["-Xmx360m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
            "--release","8","-d",out,...src(d),...src(runtime)],{stdio:"pipe"});
        execFileSync(java,["-Xmx96m","-cp",out,"com.gba2apk.game.Probe"],{stdio:"inherit"});
    }finally{fs.rmSync(d,{recursive:true,force:true});}
}

const f1=fixture(33,3,[0,2,6],0x804,0x1aa);
const f2=fixture(8192,5,[5],0x1000,0x236);
assert(f2.code.length<50500,"single bounded literal with constant executable shape");
if(process.argv.includes("--jvm"))for(const f of [f1,f2])runJvm(f);
console.log("Compact Thumb LDM interval: 33 and 8192 iterations, exact per-word proof, 20 static refusals"+
    (process.argv.includes("--jvm")?"; full detached JVM reads, bus order and original fallback passed":""));
