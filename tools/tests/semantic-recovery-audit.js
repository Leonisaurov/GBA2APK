"use strict";

const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),work=fs.mkdtempSync(path.join(os.tmpdir(),"gba-semantic-"));
try{
    for(const variant of ["typed","reserved-bit"]){
        const dir=path.join(work,variant);fs.mkdirSync(dir);
        const rom=Buffer.alloc(0x380);
        const w=(a,v)=>rom.writeUInt32LE(v,a);
        w(0,0xea00007e);rom[0xb2]=0x96;
        w(0x200,0xe59f0018);w(0x204,0xe59f1018);w(0x208,0xe59f2018);
        w(0x20c,0xef0b0000);w(0x210,0xeafffffe);
        w(0x220,0x08000340);w(0x224,0x05000004);w(0x228,4);
        [0x001f,0x03e0,0x7c00,variant==="typed"?0x7fff:0xffff]
            .forEach((color,i)=>rom.writeUInt16LE(color,0x340+2*i));
        const src=path.join(dir,"palette.gba"),java=path.join(dir,"java"),audit=path.join(dir,"audit.json");
        fs.writeFileSync(src,rom);
        execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),src,"32",
            "--java-dir",java,"--profile",path.join(root,"tools/profile-empty.json"),"--no-cartridge",
            "--audit",audit],{stdio:"pipe"});
        const report=JSON.parse(fs.readFileSync(audit,"utf8")).semanticRecovery;
        assert.ok(report.instructionLevel.entryGraphSites.arm>=5);
        assert.equal(report.wholeGameLogicRecovered,false);
        const code=fs.readdirSync(java).filter(name=>/^JavaBlock.*\.java$/.test(name))
            .map(name=>fs.readFileSync(path.join(java,name),"utf8")).join("\n");
        if(variant==="typed"){
            assert.equal(report.typedOperations.rgbPaletteTransfers.emissionSites,1);
            assert.match(code,/installRgbPalette\(0x4,new int\[\]\{0xff0000,0xff00,0xff,0xffffff\}\)/);
        }else{
            assert.equal(report.typedOperations.rgbPaletteTransfers.emissionSites,0);
            assert.doesNotMatch(code,/installRgbPalette\(/);
        }
    }
    console.log("PASS distingue ARM emitido de una operación RGB probada; rechaza convertir una paleta que perdería bits");
}finally{fs.rmSync(work,{recursive:true,force:true});}
