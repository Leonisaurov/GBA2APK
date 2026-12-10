"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {execFileSync}=require("node:child_process");
const tools=path.resolve(__dirname,".."),dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-ram-swi-"));
const run=(...args)=>execFileSync(process.execPath,args,{stdio:"pipe"});
try{
    run(path.join(__dirname,"crt-executable-banks.js"),dir);
    const file=path.join(dir,"crt-ram-0.gba"),clean=fs.readFileSync(file);
    for(const mode of ["baseline","swi","nv"]){
        const rom=Buffer.from(clean);
        if(mode==="swi"){
            rom.writeUInt32LE(0x1f080000,0x800); // ARM SWINE Sqrt
            rom.writeUInt16LE(0xdf06,0x852); // Thumb SWI Div
        }else if(mode==="nv"){
            rom.writeUInt32LE(0xff080000,0x800); // never executes as SWI on ARMv4T
        }
        fs.writeFileSync(file,rom);
        const audit=path.join(dir,mode+".json");
        run(path.join(tools,"recompiler.js"),file,"200","--java-dir",path.join(dir,mode),
            "--profile",path.join(tools,"profile-empty.json"),"--no-cartridge","--typed-crt","--audit",audit);
        const report=JSON.parse(fs.readFileSync(audit,"utf8"));
        assert.equal(report.coverage.typedModels.startupAndMemory.tableDrivenCodeBanks,2);
        const ram=report.coverage.biosCalls.installedRam;
        const sites=mode==="swi"?[
            {site:0x02003400,source:0x08000800,bankSource:0x08000800,bankDestination:0x02003400,
                isa:"arm",service:8,condition:1},
            {site:0x03004502,source:0x08000852,bankSource:0x08000850,bankDestination:0x03004500,
                isa:"thumb",service:6}
        ]:[];
        assert.equal(ram.emittedSites,sites.length);
        assert.deepEqual(ram.examples,sites);
        assert.deepEqual(ram.byService,mode==="swi"?{6:{armSites:0,thumbSites:1},8:{armSites:1,thumbSites:0}}:{});
    }
    console.log("PASS installed ARM/Thumb BIOS origins with exact copied addresses; no SWI for NV or ordinary code");
}finally{fs.rmSync(dir,{recursive:true,force:true});}
