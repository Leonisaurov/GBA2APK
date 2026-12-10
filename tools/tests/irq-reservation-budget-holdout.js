"use strict";

// Stock host CLI proof that default IRQ reservation preserves ordinary code.
// Caps refuse a new handler, while roomy builds add only an intact leaf.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {spawnSync}=require("node:child_process");
const {readDetachedDispatch,compareDetachedDispatch}=require("../check-detached-dispatch-delta");
const base=0x08000000, compiler=path.join(__dirname,"..","recompiler.js");
function fixture(offset,publishing=true,lateIngress=false){
    const rom=Buffer.alloc(0x900+offset,0xff);
    const h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v>>>0,p);
    const reset=0xc0+offset, thumb=0x100+offset, irq=0x200+offset, pointers=0x300+offset;
    const [vector,handler]=offset?[1,5]:[3,6], [io,ptr,mask,old]=offset?[3,2,1,0]:[0,1,2,3];
    const literal=(at,reg,pool)=>h(at,0x4800|(reg<<8)|((pool-((at+4)&~3))>>2));
    const half=(opcode,rn,rd,disp=0)=>opcode|(rn<<16)|(rd<<12)|disp;
    w(0,0xea000000|((reset-8)>>2));rom.fill(0,4,0xc0);
    w(reset,0xe59f7000);w(reset+4,0xe12fff17);w(reset+8,base+thumb+1);
    // Switch the order of the producers and spelling of scratch registers
    // on the relocated holdout, keeping the published vector's meaning.
    literal(thumb,offset?handler:vector,thumb+(offset?20:24));
    literal(thumb+2,offset?vector:handler,thumb+(offset?24:20));
    h(thumb+4,(publishing?0x6000:0x8000)|(vector<<3)|handler);
    h(thumb+6,0xe7fe);
    w(thumb+20,base+irq+1);w(thumb+24,0x03007ffc);
    const pool=irq+40;
    [
        0xe3a00301|(io<<12),0xe59f0000|(ptr<<12)|(pool-irq-12),
        0xe2800c02|(io<<16)|(io<<12),
        half(0xe1d000b0,io,mask,2),half(0xe1c000b0,io,mask,2),
        half(0xe1d000b0,ptr,old),0xe1800000|(old<<16)|(old<<12)|mask,
        half(0xe1c000b0,ptr,old),0xe12fff1e
    ].forEach((v,i)=>w(irq+4*i,v));
    w(pool,0x03007ff8);
    // Unrelated, valid Thumb entries. Odd pointer words are separate from
    // the BIOS handler's odd publication (the BIOS enters aligned ARM).
    for(let i=0;i<10;i++){
        const key=pointers+0x40+i*0x40;
        w(pointers+i*4,base+key+1);
        const lateTarget=offset?irq+4:irq;
        h(key,lateIngress&&i===0?0xe000|(((lateTarget-key-4)>>1)&0x7ff):0xe7fe);
    }
    return {rom,irq:base+irq};
}
const keyString=n=>"0x"+n.toString(16).padStart(8,"0");
const root=fs.mkdtempSync(path.join(os.tmpdir(),"irq-reservation-retention-"));
try{
    const profile=path.join(root,"empty.json");fs.writeFileSync(profile,'{"seeds":[],"relocations":[]}');
    function test(f,budget,name,expected){
        const input=path.join(root,name+".gba");fs.writeFileSync(input,f.rom);
        const outputs=[];
        for(const mode of ["disabled","default","explicit"]){
            const dir=path.join(root,name+"-"+mode);
            const result=spawnSync(process.execPath,[compiler,input,String(budget),"--profile",profile,
                "--no-cartridge","--java-dir",dir,"--audit",dir+".audit",
                ...(mode==="disabled"?["--no-reserve-rom-arm-irq"]:mode==="explicit"?["--reserve-rom-arm-irq"]:[])],{encoding:"utf8"});
            assert.equal(result.status,0,result.stderr);
            outputs.push(readDetachedDispatch(dir,false,true));
            const report=JSON.parse(fs.readFileSync(dir+".audit","utf8"));
            if(mode!=="disabled"){
                assert.equal(report.romArmIrqReservation.status,expected,result.stderr);
                assert.equal(report.romArmIrqReservation.added,Number(expected==="added"));
            }else assert.equal(report.romArmIrqReservation,undefined);
        }
        for(const current of outputs.slice(1)){
            const delta=compareDetachedDispatch(outputs[0],current);
            assert.deepEqual(delta.removed,[]);
            assert.deepEqual(delta.added,expected==="added"?[keyString(f.irq)]:[]);
            assert.deepEqual(delta.changedBlockBodies,[]);
            assert.deepEqual(delta.changedCycleCosts,[]);
            if(expected!=="added")assert.equal(delta.baselineCount,delta.candidateCount);
        }
        const explicitParity=compareDetachedDispatch(outputs[1],outputs[2]);
        assert.deepEqual(explicitParity.added,[]);
        assert.deepEqual(explicitParity.removed,[]);
        assert.deepEqual(explicitParity.changedBlockBodies,[]);
        assert.deepEqual(explicitParity.changedCycleCosts,[]);
    }
    for(const offset of [0,0x120]){
        const good=fixture(offset);
        test(good,10,"budget-"+offset,"budget");
        test(good,96,"room-"+offset,"added");
        test(fixture(offset,false),10,"non-publisher-"+offset,"unproved");
        test(fixture(offset,true,true),96,"late-ingress-"+offset,"late-conflict");
    }
    const input=path.join(root,"room-0.gba");
    const annotated=path.join(root,"annotated.json");
    fs.writeFileSync(annotated,'{"seeds":[],"relocations":[],"observed":[]}');
    const noHostMarker=path.join(root,"no-host-marker.js");
    fs.writeFileSync(noHostMarker,`
        const Module=require("node:module"),fs=require("node:fs");
        const original=Module._extensions[".js"];
        Module._extensions[".js"]=(module,file)=>{
            if(file!==${JSON.stringify(compiler)})return original(module,file);
            const shadow='const process=Object.create(require("node:process"),{versions:{value:undefined}});';
            module._compile(shadow+"\\n"+fs.readFileSync(file,"utf8").replace(/^#![^\\n]*\\n/,""),file);
        };
    `);
    const baseline=readDetachedDispatch(path.join(root,"room-0-disabled"),false,true,true);
    for(const [name,p,prefix] of [["annotated",annotated,[]],
        ["no-host-marker",profile,["--require",noHostMarker]]]){
        const dir=path.join(root,name);
        const result=spawnSync(process.execPath,[...prefix,compiler,input,"96",...(p?["--profile",p]:[]),
            "--no-cartridge","--java-dir",dir,"--audit",dir+".audit"],{encoding:"utf8"});
        assert.equal(result.status,0,result.stderr);
        const report=JSON.parse(fs.readFileSync(dir+".audit","utf8"));
        assert.equal(report.romArmIrqReservation,undefined);
        const delta=compareDetachedDispatch(baseline,readDetachedDispatch(dir,false,true,true));
        for(const k of ["added","removed","changedBlockBodies","changedCycleCosts",
            "addedAncillaryJava","removedAncillaryJava","changedAncillaryJava"])
            assert.deepEqual(delta[k],[],k);
    }
    const conflict=spawnSync(process.execPath,[compiler,input,"96","--no-cartridge","--java-dir",
        path.join(root,"conflict"),"--reserve-rom-arm-irq","--no-reserve-rom-arm-irq"],{encoding:"utf8"});
    assert.notEqual(conflict.status,0);
    assert.match(conflict.stderr,/Opciones de reserva IRQ ROM incompatibles/);
}finally{fs.rmSync(root,{recursive:true,force:true});}
console.log("IRQ retention: 2 relocated budget refusals with exact block retention, 2 additive controls, 2 rejected non-publishers, 2 late ingress conflicts; 26 stock no-ROM AOT builds including host/profile scope and opt-out");
