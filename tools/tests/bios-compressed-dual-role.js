"use strict";
// Original-byte holdout: a literal packet is also the live body of a reached
// subroutine. Local resource decoding is not exclusive ROM ownership.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),
    path=require("node:path"),{execFileSync}=require("node:child_process");
const root=process.env.GBA_ROLE_TEST_ROOT||path.resolve(__dirname,"../..");
const {inspect}=require(path.join(root,"tools/bios-visual-lowering.js"));
const {buildLedger}=require(path.join(root,"tools/typed-immutable-rom-ledger.js"));
const B=0x08000000,M=0x02000000;
function fixture(thumb,shared){
    const rom=Buffer.alloc(0x700,0xff),entry=thumb?0x242:0x178,source=thumb?0x310:0x290,
        outside=thumb?0x2ee:0x254,inside=source+(thumb?8:16),target=shared?inside:outside,
        dest=thumb?0x060013b0:0x06000826,size=thumb?7:20,codeWidth=thumb?4:8,
        code=Buffer.from(thumb?[0x2a,0x24,0x70,0x47]:[0x2a,0x40,0xa0,0xe3,0x1e,0xff,0x2f,0xe1]);
    const h=(a,v)=>rom.writeUInt16LE(v,a),w=(a,v)=>rom.writeUInt32LE(v>>>0,a),pool=entry+(thumb?0x36:0x30);
    rom[0xb2]=0x96;
    w(source,(size<<8)|0x10);
    // ARM needs 8 contiguous instruction bytes after the second packet's flag.
    // Two backrefs in the first packet place the second literal span on a word.
    const input=thumb?[0,0x91,0x7e,0xcb,...code]:
        [0x30,0x91,0x7e,0,1,0,1,0xcb,0x96,0x33,0x14,0,...code];
    const data=thumb?[0x91,0x7e,0xcb,...code]:
        [0x91,0x7e,0x91,0x7e,0x91,0x7e,0x91,0x7e,0xcb,0x96,0x33,0x14,...code];
    rom.set(input,source+4);
    code.copy(rom,outside);
    w(pool,B+source);w(pool+4,dest);
    const br=(a,to,base)=>w(a,base|((to-a-8)>>2)&0xffffff);
    let swi;
    if(thumb){
        br(0,0xc0,0xea000000);w(0xc0,0xe59f3000);w(0xc4,0xe12fff13);w(0xc8,B+entry+1);
        const load=(a,r,l)=>h(a,0x4800|(r<<8)|((l-((a+4)&~3))>>>2));
        load(entry,0,pool);load(entry+2,1,pool+4);
        swi=entry+4;h(swi,0xdf12);
        const call=swi+2,d=target-call-4;
        h(call,0xf000|((d>>12)&2047));h(call+2,0xf800|((d>>1)&2047));
        h(call+4,0x275b);h(call+6,0xdf03);h(call+8,0xe7fe);
        const disp=((rom.readUInt16LE(call)&2047)<<21)>>9;
        assert.equal(call+4+disp+((rom.readUInt16LE(call+2)&2047)<<1),target);
    }else{
        br(0,entry,0xea000000);
        const load=(a,r,l)=>w(a,0xe59f0000|(r<<12)|(l-a-8));
        load(entry,0,pool);load(entry+4,1,pool+4);
        swi=entry+8;w(swi,0xef120000);
        const call=swi+4;
        br(call,target,0xeb000000);w(call+4,0xe3a0705b);w(call+8,0xef030000);w(call+12,0xeafffffe);
        assert.equal(call+8+(rom.readUInt32LE(call)<<8>>6),target);
    }
    return {rom,thumb,swi,source,target,inside,codeWidth,dest,size,sourceEnd:source+4+input.length,expected:data.slice(0,size&~1)};
}
function classify(f,shared){
    const {rom,thumb,swi,source,target,inside,codeWidth,size,sourceEnd,expected}=f, plan=inspect(rom,swi,thumb);
    assert.ok(plan,"valid local BIOS plan "+thumb+" "+shared+" "+rom.subarray(swi-8,swi+4).toString("hex")+" "+rom.subarray(source,source+16).toString("hex"));assert.equal(plan.source,B+source);
    assert.equal(plan.sourceEnd,B+sourceEnd);assert.deepEqual(plan.data,expected);
    assert.equal(plan.destEnd,f.dest+size);
    const claim={id:"stream",owner:"compressed-stream",type:"immutable-copy-source",start:plan.source,
        bytes:plan.sourceEnd-plan.source,aliases:[1],cells:Array.from({length:plan.sourceEnd-plan.source},
            (_,i)=>({address:B+source+i,width:1,value:rom[source+i]}))};
    // A source-only ledger has no way to infer the live subroutine.
    const resourceOnly=buildLedger(rom,{claims:[claim]});
    assert.equal(resourceOnly.conflictedBytes,0);
    assert.equal(resourceOnly.inspect("stream",B+M+inside,4).status,"consistent");
    // This footprint follows the encoded BL and BX LR above, not scanned pointers.
    // A lifted code interval is valid and independent data evidence, so the bytes
    // are dual-role. Exclusive ownership must refuse for exactly the overlap.
    const rootedCode={start:B+M+target,bytes:codeWidth};
    const ledger=buildLedger(rom,{claims:[claim],protectedSpans:[rootedCode]});
    assert.equal(ledger.admission,false);
    assert.equal(ledger.conflictedBytes,shared?codeWidth:0);
    for(let i=0;i<claim.bytes;i++)assert.equal(ledger.inspect("stream",B+source+i,1).status,
        shared&&source+i>=inside?"physical-conflict":"consistent");
    assert.equal(ledger.inspect("stream",B+M+inside-2,4).status,"read-shape");
    assert.equal(ledger.inspect("stream",B+M+inside,4).status,shared?"physical-conflict":"consistent");
    assert.equal(ledger.inspect("stream",B+M+source+4,4).status,"consistent");
    assert.equal(ledger.inspect("stream",B+2*M+inside,1).status,"unattested-mirror");
    return plan;
}
const java=process.env.JAVA_HOME?path.join(process.env.JAVA_HOME,"bin/java"):"java";
const sources=dir=>fs.readdirSync(dir).filter(n=>n.endsWith(".java")).map(n=>path.join(dir,n));
function launch(bin,args){
    try{return execFileSync(bin,args,{cwd:root,encoding:"utf8",maxBuffer:4*1024*1024,stdio:"pipe"});}
    catch(e){throw Error((e.stdout||"")+(e.stderr||"")||e.message);}
}
function run(f,tmp){
    const sub=fs.mkdtempSync(path.join(tmp,"run-")),cart=path.join(sub,"fixture.gba"),out=path.join(sub,"out"),
        cls=path.join(sub,"classes"),probe=path.join(sub,"DualUseProbe.java");
    fs.writeFileSync(cart,f.rom);fs.mkdirSync(cls);
    launch(process.execPath,["tools/recompiler.js",cart,"64","--profile","tools/profile-empty.json","--java-dir",out,
        "--no-cartridge","--bios-visual"]);fs.unlinkSync(cart);
    assert.ok(fs.existsSync(path.join(out,"NativeBiosVisual.java")),"actual BIOS plan emitted");
    fs.writeFileSync(probe,`
package com.gba2apk.game;
final class DualUseProbe {
    public static void main(String[] args) {
        if(!Program.NO_CARTRIDGE)throw new AssertionError("not detached");
        Game g=new Game(new byte[0]);
        int d=${f.dest};
        for(int i=-2;i<=${f.expected.length};i+=2)g.wh(d+i,0xe74c);
        final int[] hit={0};
        g.blockObserver=k->{if(k==${(B+f.target+Number(f.thumb))>>>0})hit[0]++;};
        g.stepLogicFrame(512);
        int[] expected={${f.expected.join(",")}};
        for(int i=0;i<expected.length;i++)if(g.rb(d+i)!=expected[i])throw new AssertionError("asset byte "+i);
        if(g.rh(d-2)!=0xe74c||g.rh(d+expected.length)!=0xe74c||g.R[4]!=42||g.R[7]!=0x5b||hit[0]!=1)
            throw new AssertionError("guards, original subroutine, return: "+g.R[4]+"/"+g.R[7]+"/"+hit[0]);
    }
}`);
    launch(java,["-Xmx240m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
        "-d",cls,...sources(out),...sources(path.join(root,"java/src/com/gba2apk/game")),probe]);
    launch(java,["-Xmx96m","-cp",cls,"com.gba2apk.game.DualUseProbe"]);
}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"bios-dual-role-"));
try{
    for(const thumb of [false,true]){
        const a=fixture(thumb,true),b=fixture(thumb,false);
        assert.deepEqual(classify(a,true),classify(b,false),"relocating encoded edge alone cannot change local plan");
        for(const f of [a,b])run(f,tmp);
    }
    console.log("Compressed ROM dual role: ARM/Thumb, 4 detached executions, exact physical conflict only for encoded overlapping BL");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
