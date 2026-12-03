"use strict";
const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),a=require("node:assert/strict");
const {execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),romAddress=0x08000000;
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-save-port-evidence-"));
function fixture(address,marker){
    const rom=Buffer.alloc(0x200);
    rom.writeUInt32LE(0xea00002e,0); // reset -> 080000c0
    rom[0xb2]=0x96;
    rom.writeUInt32LE(0xe59f0004,0xc0); // LDR r0,[PC,#4] -> cc
    rom.writeUInt32LE(0xe1d010b0,0xc4); // LDRH r1,[r0]
    rom.writeUInt32LE(0xeafffffe,0xc8); // terminate in closed loop
    rom.writeUInt32LE(address,0xcc); // this is c0+8+4
    rom.write("DEBUG: "+(marker?"EEPROM_V_DIAGNOSTIC":"OTHER_V_DIAGNOSTIC"),0x100,"ascii");
    return rom;
}
function one(name,address,marker){
    const bytes=fixture(address,marker),source=path.join(dir,name+".gba"),output=path.join(dir,name),report=output+".json";
    fs.writeFileSync(source,bytes);
    execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),source,"16",
        "--profile",path.join(root,"tools/profile-empty.json"),"--no-cartridge","--java-dir",output,"--audit",report],{stdio:"pipe"});
    const audit=JSON.parse(fs.readFileSync(report,"utf8")).saveMedia;
    const program=fs.readFileSync(path.join(output,"Program.java"),"utf8");
    const block=fs.readdirSync(output).filter(f=>/^JavaBlock\d+\.java$/.test(f))
        .map(f=>fs.readFileSync(path.join(output,f),"utf8")).join("\n");
    a.match(block,/int _b0=R\[0\]; R\[1\] = \(int\)g\.ldrh\(\(_b0 \+ 0\)\)/);
    a.match(block,new RegExp("R\\[0\\] = 0x"+address.toString(16)));
    a.match(program,new RegExp("SAVE_KIND="+(marker?3:0)+";"));
    if(marker){
        a.deepEqual(audit.markers,[{marker:"EEPROM_V",kind:3,offset:0x107}]); // not SDK version record
        a.equal(audit.status,"marker-only");
    }else a.equal(audit.status,"no-marker");
    // Proposed fail-closed admission for only the proved straight-line form:
    // decode actual reachable producer and LDRH, rather than scanning pointer
    // bytes in an unrelated string/pool. This never infers full hardware type.
    const entry=(8+4*((bytes.readUInt32LE(0)<<8)>>8));
    const first=bytes.readUInt32LE(entry),next=bytes.readUInt32LE(entry+4);
    a.equal(first,0xe59f0004);a.equal(next,0xe1d010b0);
    const at=bytes.readUInt32LE(entry+8+(first&4095));
    const port=at>=0x0d000000&&at<0x0e000000&&(bytes.length<=0x1000000||at>=0x0dffff00);
    const reject=port&&audit.detachedSaveKind===3&&audit.status==="marker-only";
    console.log(name, "reachable LDRH at 0x"+(romAddress+entry+4).toString(16),
        "address 0x"+at.toString(16),"current SAVE_KIND="+audit.detachedSaveKind,reject?"REFUSE marker-only port":"not in this refusal scope");
    return reject;
}
try{
    a.equal(one("debug marker + port",0x0d000000,true),true);
    a.equal(one("debug marker + non-port",0x0c000000,true),false);
    a.equal(one("same port + no marker",0x0d000000,false),false);
}finally{fs.rmSync(dir,{recursive:true,force:true});}
