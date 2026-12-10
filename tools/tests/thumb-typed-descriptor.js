"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const {translateThumb}=require("../arm.js");
const {inspect}=require("../thumb-typed-descriptor");
const project=path.resolve(__dirname,"../.."), B=0x08000000;
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
const files=d=>fs.readdirSync(d).filter(f=>f.endsWith(".java")).map(f=>path.join(d,f));
function fixture(phase,adr,reg){
    const rom=Buffer.alloc(0x600),p=phase?0x232:0x170,boot=phase?0xf0:0xc0;
    const pool=boot+24,anchor=adr?(phase?0x348:0x2b0):(phase?0x2e0:0x240);
    const data=adr?anchor:(phase?0x450:0x398),width=reg?2:4,offset=reg?6:8;
    const [a,b,i,d]=phase?[5,7,0,4]:[3,0,2,1];
    const w=(p,v)=>rom.writeUInt32LE(v>>>0,p),h=(p,v)=>rom.writeUInt16LE(v,p);
    rom[0xb2]=0x96;w(0,0xea000000|((boot-8)>>2));
    w(boot,0xe59f0000|(a<<12)|(pool-boot-8));w(boot+4,0xe1a0e00f);
    w(boot+8,0xe12fff10|a);w(boot+12,0xeafffffe);w(pool,B+p+1);
    h(p,(adr?0xa000:0x4800)|(b<<8)|((anchor-((p+4)&~3))>>2));
    if(!adr)w(anchor,B+data);
    const at=p+(reg?4:2),op=(reg?0x5a00|(i<<6):0x6800|((offset/4)<<6))|(b<<3)|d;
    if(reg)h(p+2,0x2000|(i<<8)|offset);
    h(at,op);h(at+2,0x4770);
    for(let j=0;j<16;j++)rom[data+j]=((j+1)*27+phase*11+Number(adr)*16)&255;
    const owner={owner:"fixture-descriptor",type:"immutable-resource-descriptor",start:B+data,bytes:16};
    return {rom,p,at,op,data,width,offset,d,b,owner,state:reg};
}
function probe(f,claims=[f.owner],protectedRanges=[]){
    return inspect(f.rom,B+f.p+1,{claims,protectedRanges});
}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-typed-descriptor-"));
function live(f,plan){
    const dir=fs.mkdtempSync(path.join(tmp,"case-")), cart=path.join(dir,"test.gba"), classes=path.join(dir,"classes");
    fs.writeFileSync(cart,f.rom);
    execFileSync(process.execPath,[path.join(project,"tools/recompiler.js"),cart,"64","--java-dir",dir,
        "--profile",path.join(project,"tools/profile-empty.json"),"--no-cartridge"],{cwd:dir,stdio:"pipe"});
    fs.unlinkSync(cart);
    let edits=0;
    for(const filename of files(dir).filter(x=>/JavaBlock\d+\.java$/.test(x))){
        const ls=fs.readFileSync(filename,"utf8").split("\n");
        const original=translateThumb(f.op,plan.key-1,null).replace(/gba_/g,"g.");
        const compact=s=>s.replace(/\s+/g,"");
        const read=compact(original);
        for(let n=1;n<ls.length;n++){
            const emitted=compact(ls[n]);
            if(emitted!==read&&!(emitted.startsWith("if(")&&emitted.endsWith("else{"+read+"}")))continue;
            ls[n]=plan.lower(original,plan.key);
            edits++;
        }
        fs.writeFileSync(filename,ls.join("\n"));
    }
    assert.equal(edits,1,"unique generated test reader");
    fs.writeFileSync(path.join(dir,"Check.java"),`
package com.gba2apk.game;
final class Check {
    public static void main(String[] args){
        Game g=new Game(new byte[0]);
        if(!Program.NO_CARTRIDGE)throw new AssertionError("expected detached");
        g.stepFrame(500000);
        if(g.R[${f.d}]!=(int)${plan.backing}L)throw new AssertionError("descriptor field");
        // Test the constructed guard with the original aligned read's
        // alternate live RAM address, independently of how the leaf was entered.
        g.R[${f.b}]=0x03000400;
        ${plan.site.index===undefined?"":"g.R["+plan.site.index+"]="+f.offset+";"}
        g.ww(0x03000408,0xfecd7654);
        g.wh(0x03000406,0x29ac);
        int[] R=g.R;
        ${plan.lower(translateThumb(f.op,plan.key-1,null).replace(/gba_/g,"g."),plan.key)}
        if(R[${f.d}]!=${f.width===2?"0x29ac":"0xfecd7654"})throw new AssertionError("original live read");
        int previous=R[${f.d}];
        g.R[${f.b}]=${B+f.data+f.width};
        try{
            ${plan.lower(translateThumb(f.op,plan.key-1,null).replace(/gba_/g,"g."),plan.key)}
            throw new AssertionError("neighboring cartridge field became available");
        }catch(IllegalStateException wanted){
            if(!wanted.getMessage().startsWith("lectura de cartucho no traducida:"))throw wanted;
        }
        if(R[${f.d}]!=previous)throw new AssertionError("rejected read changed destination");

    }
}
`);
    execFileSync(java,["-Xmx360m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...files(dir),...files(path.join(project,"java/src/com/gba2apk/game"))],{stdio:"pipe"});
    execFileSync(java,["-Xmx96m","-cp",classes,"com.gba2apk.game.Check"],{stdio:"pipe"});
}
try{
    for(const phase of [0,1])for(const adr of [false,true])for(const reg of [false,true]){
        const f=fixture(phase,adr,reg),plan=probe(f),orig=translateThumb(f.op,plan.key-1,null);
        assert.equal(plan.status,"guarded-descriptor-cell");
        assert.equal(plan.address,B+f.data+f.offset);assert.equal(plan.width??plan.site.width,f.width);
        assert.equal(plan.backing,f.rom.readUIntLE(f.data+f.offset,f.width));
        assert.notEqual(plan.lower(orig,plan.key),orig);
        assert.equal(plan.lower(orig,plan.key+2),orig);
        assert.equal(plan.lower(orig.replace("gba_","garbled_"),plan.key),orig.replace("gba_","garbled_"));
        assert.equal(probe(f,[]).reason,"descriptor-owner");
        assert.equal(probe(f,[{...f.owner,bytes:f.offset}]).reason,"descriptor-owner");
        assert.equal(probe(f,[f.owner,{...f.owner,start:f.owner.start+1,bytes:1}]).reason,"descriptor-overlap");
        assert.equal(probe(f,[f.owner],[{start:f.owner.start,bytes:1}]).reason,"descriptor-overlap");
        const malformed={...f,rom:Buffer.from(f.rom)};
        malformed.rom.writeUInt32LE(0xe1a00000,0);
        assert.equal(probe(malformed).reason,"reset-root");
        malformed.rom.writeUInt32LE(f.rom.readUInt32LE(0),0);
        malformed.rom.writeUInt16LE(0x4778,f.at+2);
        assert.equal(probe(malformed).reason,"load-or-return");
        if(process.argv.includes("--jvm"))live(f,plan);
    }
    console.log("PASS eight relocated Thumb descriptor readers with exact ownership and root refusals");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
