"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),assert=require("node:assert/strict"),
    {execFileSync}=require("node:child_process");
const fixtures=process.argv[2];
const tools=path.resolve(__dirname,".."),d=fs.mkdtempSync(path.join(os.tmpdir(),"gba-save-evidence-"));
try{
    const names=new Map([["FLASH1M_V",2],["FLASH512_V",1],["FLASH_V",1],["EEPROM_V",3],["SRAM_V",0]]);
    for(const [index,kind,status,detached,markers] of [
        [0,0,"no-marker",true,[]],[1,0,"marker-only",true,["SRAM_V"]],
        [2,3,"marker-only",true,["EEPROM_V"]],[3,1,"marker-only",true,["FLASH_V","FLASH512_V"]],
        [4,2,"conflicting-markers",true,["EEPROM_V","FLASH1M_V","FLASH512_V"]],
        [5,1,"conflicting-markers",true,["SRAM_V","FLASH_V"]],[6,0,"marker-only",false,["EEPROM_V"]],
        [7,0,"no-marker",true,["EEPROM_X"]]
    ]){
        const rom=Buffer.alloc(0x400);
        rom.writeUInt32LE(0xea00007e,0);rom[0xb2]=0x96;rom.writeUInt32LE(0xeafffffe,0x200);
        markers.forEach((s,i)=>rom.write(s,0x300+i*16,"ascii"));
        const input=path.join(d,index+".gba"),output=path.join(d,"out"+index),audit=output+".json";
        fs.writeFileSync(input,rom);
        if(fixtures&&detached)fs.writeFileSync(path.join(fixtures,"save-media-evidence-"+index+".gba"),rom);
        execFileSync(process.execPath,[path.join(tools,"recompiler.js"),input,"16","--java-dir",output,
            "--profile",path.join(tools,"profile-empty.json"),"--audit",audit,...(detached?["--no-cartridge"]:[])],
            {stdio:"pipe"});
        const obj=JSON.parse(fs.readFileSync(audit,"utf8")).saveMedia;
        assert.equal(obj.status,status);assert.equal(obj.detachedSaveKind,detached?kind:null);
        assert.deepEqual(obj.markers,[...names].filter(([name])=>markers.includes(name))
            .map(([marker,kind])=>({marker,kind,offset:0x300+16*markers.indexOf(marker)})));
        assert.match(fs.readFileSync(path.join(output,"Program.java"),"utf8"),new RegExp("SAVE_KIND="+kind+";"));
    }
    console.log("PASS eight save-media marker/fallback cases report evidence without changing detached precedence");
}finally{fs.rmSync(d,{recursive:true,force:true});}
