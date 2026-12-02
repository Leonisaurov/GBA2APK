"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),assert=require("node:assert/strict"),
    {execFileSync}=require("node:child_process");
const tools=path.resolve(__dirname,".."),dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-literal-entry-"));
try{
    for(const test of ["pointer","encoded","separate"]){
        const rom=Buffer.alloc(0x800),w=(at,v)=>rom.writeUInt32LE(v>>>0,at);
        w(0,0xea00007e);rom[0xb2]=0x96;
        w(0x200,0xe59f00f8);w(0x204,0xe59f10fc);w(0x208,test==="encoded"?0xea00003c:0xeafffffe);
        w(0x300,test==="encoded"?0xe3a02007:0x47702007);
        if(test==="encoded")w(0x304,0xeafffffe);
        w(0x308,test==="encoded"?0x08000300:test==="separate"?0x08000321:0x08000301);
        if(test==="separate")rom.writeUInt16LE(0x4770,0x320);
        const input=path.join(dir,test+".gba"),out=path.join(dir,test),report=out+".json";
        fs.writeFileSync(input,rom);
        execFileSync(process.execPath,[path.join(tools,"recompiler.js"),input,"32","--java-dir",out,
            "--profile",path.join(tools,"profile-empty.json"),"--no-cartridge","--audit",report],{stdio:"pipe"});
        const audit=JSON.parse(fs.readFileSync(report,"utf8")),r=audit.coverage.literalEntryOverlaps;
        assert.equal(r.emittedEntries,test==="separate"?0:1,test);
        assert.equal(r.pointerRootsOutsideEntryGraphWithoutEncodedIncoming,test==="pointer"?1:0,test);
        if(test!=="separate")assert.deepEqual(r.examples,[{key:test==="pointer"?0x08000301:0x08000300,
            word:0x08000300,root:test==="pointer"?"pointer-scan":null,
            entryGraph:test==="encoded",encodedIncoming:test==="encoded"}]);
        assert.equal(audit.completeGameProven,false);
    }
    console.log("PASS audit distinguishes speculative, directly encoded and separate word-literal entries");
}finally{fs.rmSync(dir,{recursive:true,force:true});}
