"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const {inspect}=require("../arm-typed-block-descriptor");
const root=path.resolve(__dirname,"../.."),scratch=fs.mkdtempSync(path.join(os.tmpdir(),"gba-arm-desc-"));
const B=0x08000000,java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin","java"):"java";
const files=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
function fixture(layout){
    const rom=Buffer.alloc(0xd00),boot=layout?0x318:0x1c0,pool=layout?0x280:boot+0x20,
        src=layout?0x9b0:0x920,rn=layout?7:4,regs=layout?[1,5,10]:[0,2],wb=Boolean(layout);
    const words=layout?[0x81235256,0xd5e7f9ab,0x56780823]:[0xa1421b44,0xe9874443];
    const list=regs.reduce((m,r)=>m|(1<<r),0), flags=wb?11:9;
    const w=(p,v)=>rom.writeUInt32LE(v>>>0,p);
    const delta=pool-(boot+8);
    w(0,0xea000000|((boot-8)>>2));
    rom[0xb2]=0x96;
    w(boot,(delta<0?0xe51f0000:0xe59f0000)|(rn<<12)|Math.abs(delta));
    w(boot+4,0xe8000000|(flags<<20)|(rn<<16)|list);
    w(boot+8,0xeafffffe);w(pool,B+src);
    words.forEach((v,i)=>w(src+4*i,v));
    const owner={owner:"independent-synthetic-shape",start:B+src,bytes:4*regs.length,type:"immutable-resource-descriptor"};
    return {rom,boot,pool,src,rn,regs,wb,words,list,flags,owner};
}
function jvm(f,proof){
    const dir=fs.mkdtempSync(path.join(scratch,"case-")),cart=path.join(dir,"test.gba"),classes=path.join(dir,"classes");
    fs.writeFileSync(cart,f.rom);
    execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),cart,"40","--java-dir",dir,
        "--no-cartridge","--profile",path.join(root,"tools/profile-empty.json")],{stdio:"pipe"});
    fs.unlinkSync(cart);
    let edited=0,lowered;
    for(const name of files(dir).filter(p=>/JavaBlock\d+\.java$/.test(p))){
        const lines=fs.readFileSync(name,"utf8").split("\n");
        for(let i=0;i<lines.length-1;i++)if(lines[i].trim()==="R[15] = 0x"+(proof.site+8).toString(16)+";"){
            const candidate=proof.lower(lines[i+1],proof.site);
            if(candidate!==lines[i+1]){edited++;lowered=candidate;lines[i+1]=candidate;}
        }
        fs.writeFileSync(name,lines.join("\n"));
    }
    assert.equal(edited,1,"must lower the exact stock emitted instruction");
    fs.writeFileSync(path.join(dir,"CheckDescriptor.java"),`
package com.gba2apk.game;
final class CheckDescriptor {
    static final int[] REGS={${f.regs.join(",")}}, WORDS={${f.words.map(v=>"0x"+v.toString(16)).join(",")}};
    static final int KEY=${B+f.boot}, SRC=${B+f.src}, RB=${f.rn}, N=4*REGS.length;
    static void require(boolean b,String msg){if(!b)throw new AssertionError(msg);}
    static void check(Game g,int base,boolean fromRam){
        for(int i=0;i<REGS.length;i++)require(g.R[REGS[i]]==(fromRam?~WORDS[i]:WORDS[i]),"loaded lane "+i);
        require(g.R[RB]==base+${f.wb?"N":"0"},"writeback");
    }
    static void alternate(Game g){
        int[] R=g.R;
        ${lowered}
    }
    public static void main(String[] args){
        Game g=new Game(new byte[0]);
        g.R[15]=KEY;
        require(Program.NO_CARTRIDGE&&Program.run(g,KEY)>0,"stock reset dispatch");
        check(g,SRC,false);
        Game alt=new Game(new byte[0]);int ram=0x03000234;
        for(int i=0;i<WORDS.length;i++)alt.ww(ram+i*4,~WORDS[i]);
        alt.R[RB]=ram;alternate(alt);check(alt,ram,true);
        alt.R[RB]=SRC+4;alt.R[REGS[0]]=0x55;
        try{alternate(alt);throw new AssertionError("neighboring data accepted");}
        catch(IllegalStateException refusal){require(refusal.getMessage().startsWith("lectura de cartucho no traducida"),"expected original bus refusal");}
        require(alt.R[REGS[0]]==0x55&&alt.R[RB]==SRC+4,"fault side effects");
    }
}
`);
    execFileSync(java,["-Xmx360m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...files(dir),...files(path.join(root,"java/src/com/gba2apk/game"))],{stdio:"pipe"});
    execFileSync(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.CheckDescriptor"],{stdio:"inherit"});
}
try{
    for(const layout of [0,1]){
        const f=fixture(layout), options={claims:[f.owner],protectedRanges:[]};
        const p=inspect(f.rom,options);
        assert.equal(p.status,"guarded-arm-ldmia");assert.equal(p.admission,false);
        const original=`if (g.cond(0xe)) { g.jblock(${f.flags}, ${f.rn}, ${f.list}); }`;
        assert.equal(p.lower(original,p.site+4),original);
        assert.equal(inspect(f.rom,{...options,claims:[]}).reason,"exact-descriptor-owner");
        assert.equal(inspect(f.rom,{...options,claims:[{...f.owner,bytes:f.owner.bytes+4}]}).reason,"exact-descriptor-owner");
        assert.equal(inspect(f.rom,{...options,protectedRanges:[{start:f.owner.start+4,bytes:4}]}).reason,"protected-overlap");
        const wrong=Buffer.from(f.rom);wrong.writeUInt32LE((f.rom.readUInt32LE(f.boot+4)|(1<<f.rn))>>>0,f.boot+4);
        assert.equal(inspect(wrong,options).reason,"bounded-arm-ldmia");
        if(process.argv.includes("--jvm"))jvm(f,p);
    }
    console.log("PASS two independently laid out ARM LDMIA descriptors and guarded-fallback controls");
}finally{fs.rmSync(scratch,{recursive:true,force:true});}
