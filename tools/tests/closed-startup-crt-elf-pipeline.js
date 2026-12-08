"use strict";

// Authored minimal ELF32/GBA pair. The ELF load plan is generated from the
// fixture's section layout, neither inferred from nor read through guest code.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {createHash}=require("node:crypto"),{execFileSync}=require("node:child_process");
const {extract}=require("../elf32-arm-initialized-data");
const {inspect}=require("../closed-startup-data-fence");
const B=0x08000000, root=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"crt-elf-pipeline-"));
const hash=x=>createHash("sha256").update(x).digest("hex");

function fixture(shift){
    const arm=0xcc+shift, pred=0x116+shift, entry=0x188+shift, pool=0x1a8+shift,
        load=0x320+shift, dest=shift?0x03002238:0x02002044,
        regs=shift?[7,2,4,0x61]:[5,6,7,0x13], [src,dst,count,mask]=regs,
        words=[0xe1a00000,0xe12fff1e,0x45670123,0x02135769,0x0351abcd,0x1a4e6291,
            0x85230bd5,0xc7be031f,0x98f001bb], len=words.length*4,
        payload=Buffer.alloc(len),rom=Buffer.alloc(0x530+shift,0xff);
    words.forEach((value,i)=>payload.writeUInt32LE(value,i*4));
    payload.copy(rom,load);
    const h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v>>>0,p);
    rom[0xb2]=0x96;
    w(0,0xea000000|((arm-8)/4));
    w(arm,0xe59f9000);w(arm+4,0xe12fff19);w(arm+8,B+pred+1);
    h(pred,0xe000|(((entry-pred-4)/2)&2047));
    [dst,count,src].forEach((r,i)=>{
        const at=entry+2*i;h(at,0x4800|(r<<8)|((pool+4*i-((at+4)&~3))/4));
    });
    w(pool,dest);w(pool+4,len);w(pool+8,B+load);
    [0xc800|(src<<8)|mask,0xc000|(dst<<8)|mask,0x380c|(count<<8),0xd1fb,0xe7ff,0xe7fe]
        .forEach((op,i)=>h(entry+6+2*i,op));
    function linkedImage(vma){
        const codeAt=0x180, dataAt=codeAt+load, elf=Buffer.alloc(dataAt+len);
        const H=(p,v)=>elf.writeUInt16LE(v,p),W=(p,v)=>elf.writeUInt32LE(v>>>0,p);
        elf.set([0x7f,0x45,0x4c,0x46,1,1,1]);
        H(16,2);H(18,40);W(20,1);W(24,B);W(28,52);W(32,128);W(36,0x05000000);
        H(40,52);H(42,32);H(44,2);H(46,40);H(48,4);
        const row=(at,fields)=>fields.forEach((v,i)=>W(at+i*4,v));
        row(52,[1,codeAt,B,B,load,load,5,4]);
        row(84,[1,dataAt,vma,B+load,len,len+4,6,4]);
        row(168,[0,1,6,B,codeAt,load,0,0,4,0]);
        row(208,[0,1,3,vma,dataAt,len,0,0,4,0]);
        row(248,[0,8,3,vma+len,dataAt+len,4,0,0,4,0]);
        rom.copy(elf,codeAt,0,load);payload.copy(elf,dataAt);
        return elf;
    }
    return {rom,linkedImage,load,dest,regs,words,len,entry};
}

function translate(f,name,elf,expected=elf&&hash(elf)){
    const cwd=path.join(dir,name), gba=path.join(cwd,"input.gba"), linkerFile=path.join(cwd,"input.elf"),
        output=path.join(cwd,"java"), audit=path.join(cwd,"audit.json");
    fs.mkdirSync(cwd);fs.writeFileSync(gba,f.rom);
    const args=["tools/recompiler.js",gba,"96","--no-cartridge","--profile","tools/profile-empty.json",
        "--java-dir",output,"--audit",audit];
    if(elf){fs.writeFileSync(linkerFile,elf);args.push("--closed-startup-crt-elf",linkerFile,"--trusted-elf-sha256",expected);}
    execFileSync(process.execPath,args,{cwd:root,stdio:"pipe"});
    fs.unlinkSync(gba);if(elf)fs.unlinkSync(linkerFile);
    return {cwd,output,audit:JSON.parse(fs.readFileSync(audit)),
        sources:Object.fromEntries(fs.readdirSync(output).map(x=>[x,fs.readFileSync(path.join(output,x))]))};
}
function probe(f,p){
    const [s,d,c]=f.regs;
    assert(fs.readdirSync(p.cwd).every(fn=>!fn.endsWith(".gba")&&!fn.endsWith(".elf")));
    const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
    const src=d=>fs.readdirSync(d).filter(n=>n.endsWith(".java")).map(n=>path.join(d,n));
    const file=path.join(p.cwd,"ElfStartupProbe.java"),out=path.join(p.cwd,"classes");
    fs.mkdirSync(out);
    fs.writeFileSync(file,`package com.gba2apk.game;
public class ElfStartupProbe {
  public static void main(String[] args){
    if(!Program.NO_CARTRIDGE)throw new AssertionError("requires detached");
    Game g=new Game(new byte[0]);
    int dst=${f.dest};
    for(int i=-1;i<=${f.len};i++)g.wb(dst+i,0xaf);
    g.stepLogicFrame(700000);
    int[] words={${f.words.map(n=>"0x"+n.toString(16)).join(",")}};
    for(int i=0;i<words.length;i++)if(g.rw(dst+i*4)!=words[i])throw new AssertionError("word "+i);
    if(g.rb(dst-1)!=0xaf||g.rb(dst+${f.len})!=0xaf)throw new AssertionError("guards");
    if(g.R[${s}]!=${B+f.load+f.len}||g.R[${d}]!=dst+${f.len}||g.R[${c}]!=0)
      throw new AssertionError("register effects");
  }
}`);
    execFileSync(java,["-Xmx260m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",out,...src(p.output),...src(path.join(root,"java/src/com/gba2apk/game")),file],
        {cwd:p.cwd,stdio:"pipe"});
    execFileSync(java,["-Xmx128m","-cp",out,"com.gba2apk.game.ElfStartupProbe"],{cwd:p.cwd,stdio:"pipe"});
}

try{
    for(const shift of [0,0x40]){
        const f=fixture(shift), valid=f.linkedImage(f.dest), mismatched=f.linkedImage(f.dest+0x100);
        // A rebuilt, separately hashed ELF claims identical physical bytes but
        // a different WRAM VMA; the extractor must accept the claim itself.
        const a=extract(f.rom,valid,{trustedElfSha256:hash(valid)}), b=extract(f.rom,mismatched,{trustedElfSha256:hash(mismatched)});
        assert.equal(a.status,"layout-derived",JSON.stringify(a));
        assert.equal(b.status,"layout-derived",JSON.stringify(b));
        assert.deepEqual(a.dataLayout,b.dataLayout);
        assert(inspect(f.rom,a.dataLayout)?.intersects(B+f.load,f.len), "proof must fence physical source");
        assert.equal(b.destinations[0].destination,a.destinations[0].destination+0x100);
        const baseline=translate(f,shift+"-stock"), built=translate(f,shift+"-valid",valid);
        const report=built.audit.closedStartupCrtCopy;
        assert.equal(report?.status,"lowered-one-closed-copy",JSON.stringify(report));
        assert.equal(report.site,B+f.entry+6);
        assert.equal(report.iterations,3);
        assert.equal(report.admission,false);
        probe(f,built);
        const denied=translate(f,shift+"-bad-vma",mismatched);
        assert.equal(denied.audit.closedStartupCrtCopy?.status,"baseline-retained");
        assert.equal(denied.audit.closedStartupCrtCopy?.reason,"elf-destination");
        assert.deepEqual(denied.sources,baseline.sources);
        const unpinned=translate(f,shift+"-bad-pin",valid,hash(mismatched));
        assert.equal(unpinned.audit.closedStartupCrtCopy?.status,"baseline-retained");
        assert.equal(unpinned.audit.closedStartupCrtCopy?.reason,"elf-identity");
        assert.deepEqual(unpinned.sources,baseline.sources);
    }
    console.log("Closed CRT ELF CLI: two complete detached JVM copies, same-LMA wrong-VMA and wrong-pin stock rollbacks");
} finally{fs.rmSync(dir,{recursive:true,force:true});}
