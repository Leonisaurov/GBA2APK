"use strict";

// Use the unmodified public invocation, not a preload, mock, or emitter hook.
// Keep author layout information independent of the parser and source literal.
const assert=require("node:assert/strict");
const fs=require("node:fs"), os=require("node:os"), path=require("node:path");
const {createHash}=require("node:crypto"),{execFileSync}=require("node:child_process");
const B=0x08000000, cwd=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"crt-cli-jvm-"));
const hash=rom=>createHash("sha256").update(rom).digest("hex");

function image(layout, iterations) {
    const spec=layout?{arm:0x1a0,pred:0x36c,entry:0x242,pool:0x274,data:0x4e8,
        dest:0x03000984,srcReg:6,dstReg:3,countReg:0,mask:0x92}:
        {arm:0xe4,pred:0x178,entry:0x1ba,pool:0x228,data:0x3bc,
            dest:0x02001368,srcReg:2,dstReg:7,countReg:5,mask:0x09};
    const {arm,pred,entry,pool,data,dest,srcReg,dstReg,countReg,mask}=spec;
    const lanes=layout?3:2, stride=lanes*4, bytes=iterations*stride;
    const rom=Buffer.alloc(0x760,0xff);
    const h=(at,v)=>rom.writeUInt16LE(v,at), w=(at,v)=>rom.writeUInt32LE(v>>>0,at);
    const branch=(at,target)=>0xe000|(((target-at-4)/2)&2047);
    const literal=(at,target,reg)=>0x4800|(reg<<8)|((target-((at+4)&~3))/4);
    rom[0xb2]=0x96;
    w(0,0xea000000|((arm-8)/4));
    w(arm,0xe59f8000); w(arm+4,0xe12fff18); w(arm+8,B+pred+1);
    h(pred,branch(pred,entry));
    const assignments=layout?[[dstReg,pool+4],[countReg,pool+8],[srcReg,pool]]:
        [[countReg,pool+8],[srcReg,pool],[dstReg,pool+4]];
    assignments.forEach(([reg,at],i)=>h(entry+2*i,literal(entry+2*i,at,reg)));
    [0xc800|(srcReg<<8)|mask,0xc000|(dstReg<<8)|mask,0x3800|(countReg<<8)|stride,
        0xd1fb,0xe7ff,0xe7fe].forEach((v,i)=>h(entry+6+2*i,v));
    w(pool,B+data); w(pool+4,dest); w(pool+8,bytes);
    // Defined by the fixture's data section, not read by inspecting guest code.
    // First two data words also look like valid ARM to the stock pointer scanner.
    const words=Array.from({length:bytes/4},(_,i)=>i===0?0xe1a00000:i===1?0xe12fff1e:
        (0x62918ca7+Math.imul(i,0x91a25133)+layout*17)>>>0);
    const source=Buffer.alloc(bytes);
    words.forEach((v,i)=>source.writeUInt32LE(v,i*4));
    source.copy(rom,data);
    const evidence={romSha256:hash(rom),ranges:[{id:"fixture-data",kind:"initialized-data",
        start:B+data,bytes,hexBytes:source.toString("hex")}]};
    return {...spec,rom,evidence,words,bytes,lanes,iterations};
}
function compile(f,name,evidence,{existingAudit=false}={}){
    const base=path.join(dir,name), out=path.join(base,"out"), auditFile=path.join(base,"audit.json"),
        romFile=path.join(base,"input.gba");
    fs.mkdirSync(base); fs.writeFileSync(romFile,f.rom);
    const args=["tools/recompiler.js",romFile,"128","--no-cartridge","--profile",
        "tools/profile-empty.json","--java-dir",out,"--audit",auditFile];
    if(evidence!==undefined){
        const map=path.join(base,"layout.json");
        fs.writeFileSync(map,typeof evidence==="string"?evidence:JSON.stringify(evidence));
        args.push("--closed-startup-crt-copy",map);
    }
    if(existingAudit){
        const sentinel=Buffer.from("do not replace this existing audit\n");
        fs.writeFileSync(auditFile,sentinel);
        assert.throws(()=>execFileSync(process.execPath,args,{cwd,stdio:"pipe"}),
            err=>err.status!==0&&/informe experimental debe ser nuevo/.test(String(err.stderr)));
        assert.deepEqual(fs.readFileSync(auditFile),sentinel);
        assert.equal(fs.existsSync(out),false);
        return;
    }
    execFileSync(process.execPath,args,{cwd,stdio:"pipe"});
    fs.unlinkSync(romFile);
    return {base,out,audit:JSON.parse(fs.readFileSync(auditFile,"utf8")),
        output:Object.fromEntries(fs.readdirSync(out).map(n=>[n,fs.readFileSync(path.join(out,n))]))};
}
function jvm(f,built){
    const {base,out}=built, probe=path.join(base,"CrtCliProbe.java"), classes=path.join(base,"classes"),
        java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
    fs.mkdirSync(classes);
    assert.ok(!fs.readdirSync(base).some(p=>p.endsWith(".gba")));
    const sources=d=>fs.readdirSync(d).filter(a=>a.endsWith(".java")).map(a=>path.join(d,a));
    fs.writeFileSync(probe,`
package com.gba2apk.game;
public final class CrtCliProbe {
  static void ok(boolean yes,String what){if(!yes)throw new AssertionError(what);}
  public static void main(String[] args){
    ok(Program.NO_CARTRIDGE,"not detached");
    Game g=new Game(new byte[0]);
    for(int i=-1;i<=${f.bytes};i++)g.wb(${f.dest}+i,0x9c);
    g.stepLogicFrame(700000);
    int[] expected={${f.words.map(w=>"0x"+w.toString(16)).join(",")}};
    for(int i=0;i<expected.length;i++)ok(g.rw(${f.dest}+4*i)==expected[i],"word "+i);
    ok(g.rb(${f.dest}-1)==0x9c&&g.rb(${f.dest+f.bytes})==0x9c,"destination guards");
    ok(g.R[${f.srcReg}]==${B+f.data+f.bytes},"source writeback");
    ok(g.R[${f.dstReg}]==${f.dest+f.bytes},"destination writeback");
    ok(g.R[${f.countReg}]==0,"count");
  }
}
`);
    execFileSync(java,["-Xmx260m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",classes,...sources(out),
        ...sources(path.join(cwd,"java/src/com/gba2apk/game")),probe],{cwd:base,stdio:"pipe"});
    execFileSync(java,["-Xmx128m","-cp",classes,"com.gba2apk.game.CrtCliProbe"],{cwd:base,stdio:"pipe"});
}
try {
    for(const [layout,iterations] of [[0,32],[1,5]]){
        const f=image(layout,iterations), stock=compile(f,layout+"-stock"), run=compile(f,layout+"-option",f.evidence);
        const status=run.audit.closedStartupCrtCopy;
        assert.equal(status?.status,"lowered-one-closed-copy",JSON.stringify(status));
        assert.equal(status.site,B+f.entry+6);
        assert.equal(status.iterations,iterations);
        assert.equal(status.lanes,f.lanes);
        assert.equal(status.admission,false);
        assert.equal(run.audit.reachableEmittedBlocks,stock.audit.reachableEmittedBlocks);
        assert.equal(run.audit.translatedBlocks,stock.audit.translatedBlocks-1);
        jvm(f,run);
        const wrong=compile(f,layout+"-wrong-hash",{...f.evidence,romSha256:"0".repeat(64)});
        assert.equal(wrong.audit.closedStartupCrtCopy?.status,"baseline-retained");
        assert.deepEqual(wrong.output,stock.output);
        if(layout===0){
            const range=f.evidence.ranges[0];
            const partial=compile(f,"partial-data",{...f.evidence,
                ranges:[{...range,bytes:range.bytes-4,hexBytes:range.hexBytes.slice(0,-8)}]});
            assert.equal(partial.audit.closedStartupCrtCopy?.status,"baseline-retained");
            assert.deepEqual(partial.output,stock.output);
            const malformed=compile(f,"invalid-role-json",'{"romSha256":');
            assert.equal(malformed.audit.closedStartupCrtCopy?.status,"baseline-retained");
            assert.equal(malformed.audit.closedStartupCrtCopy?.reason,"invalid-layout-json");
            assert.deepEqual(malformed.output,stock.output);
            compile(f,"existing-audit",f.evidence,{existingAudit:true});
        }
    }
    // This semantically equivalent terminal layout certifies the data fence
    // but is outside the adapter's exact CFG shape. Declining it must undo
    // the already-applied fence, not leave fewer emitted stock blocks.
    const exit=image(0,33);
    const exitLoop=exit.entry+0x20;
    exit.rom.writeUInt16LE(0xe000|(((exitLoop-(exit.entry+14)-4)/2)&2047),exit.entry+14);
    exit.rom.writeUInt16LE(0xffff,exit.entry+16);
    exit.rom.writeUInt16LE(0xe7fe,exitLoop);
    exit.evidence.romSha256=hash(exit.rom);
    assert.ok(require("../closed-startup-data-fence").inspect(exit.rom,exit.evidence));
    const stock=compile(exit,"alternate-exit-stock");
    const refused=compile(exit,"alternate-exit-complete",exit.evidence);
    assert.equal(refused.audit.closedStartupCrtCopy?.status,"baseline-retained");
    assert.equal(refused.audit.closedStartupCrtCopy?.reason,"closed-entry");
    assert.equal(refused.audit.closedStartupDataFence,undefined);
    assert.deepEqual(refused.output,stock.output);
    console.log("Closed CRT public CLI: two full detached JVM copies (32 and 5 iterations), five byte-identical stock rollbacks and one untouched audit sentinel");
} finally {
    fs.rmSync(dir,{recursive:true,force:true});
}
