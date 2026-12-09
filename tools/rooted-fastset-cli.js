"use strict";

// Node-only opt-in post-discovery rewrite. A closed original-byte proof
// selects sites; an emitted instruction stamp alone cannot authorize data.
const fs=require("node:fs");
const {translateARM,translateThumb}=require("./arm.js");
const {analyze}=require("./rooted-bios-fastset-copy");
const {prepare}=require("./rooted-fastset-java");
const flag="--typed-rooted-bios-fastset-copy";
const debug=new Set(["--bios-visual","--audit-rooted-rom-cfg"]);
function validate(args,profile,{javaDir,noCartridge,auditPath}){
    const allowed=new Set([flag,"--no-cartridge","--profile","--java-dir","--audit",...debug]);
    const valued=new Set(["--profile","--java-dir","--audit"]),seen=new Set();
    if(args.length<2||!/^\d+$/.test(args[1])||Number(args[1])<1||Number(args[1])>256)
        throw Error(flag+" requiere un presupuesto de 1 a 256 bloques");
    for(let i=2;i<args.length;i++){
        const name=args[i];
        if(!allowed.has(name)||seen.has(name))throw Error(flag+" opción incompatible: "+name);
        seen.add(name);
        if(valued.has(name)&&(!args[++i]||args[i].startsWith("--")))
            throw Error(flag+" falta valor de "+name);
    }
    if(!javaDir||!noCartridge||!auditPath||!profile||
       Object.keys(profile).length!==2||profile.seeds.length||profile.relocations.length||
       fs.existsSync(javaDir)||fs.existsSync(auditPath))
        throw Error(flag+" requiere perfil vacío, Java sin cartucho y rutas nuevas para Java y auditoría");
}
function stage(rom,blocks){
    const proof=analyze(rom),candidate=prepare(rom,proof);
    const report={scope:"closed reset-rooted ordinary BIOS copy, no executable RAM admission",
        status:"indeterminate",reason:proof.reason??(candidate?"no-emitted-copy":"emitter-contract"),sites:[]};
    if(!candidate)return {report,emit(){}};
    const expected=new Map(proof.copies.map(row=>[row.site,row]));
    const placements=new Map(),conflicts=new Set();
    for(const block of blocks){
        if(block.aliasOf!==undefined)continue;
        const thumb=!!(block.key&1),lines=block.lines;
        for(let i=0;i<lines.length;i++){
            const match=/^\s*\/\* 0x([0-9a-f]+):/.exec(lines[i]);
            if(!match)continue;
            const p=Number.parseInt(match[1],16),key=p+Number(thumb),off=p-0x08000000;
            if(!expected.has(key))continue;
            const op=thumb?rom.readUInt16LE(off):rom.readUInt32LE(off);
            if(thumb?op!==0xdf0c:op!==0xef0c0000){conflicts.add(key);continue;}
            const stock=thumb?translateThumb(op,p,null):translateARM(op,p);
            const at=i+(thumb?1:2);
            if(lines[at]!==("  "+stock)){conflicts.add(key);continue;}
            const rows=placements.get(key)??[];
            rows.push({lines,at});placements.set(key,rows);
        }
    }
    for(const [key,rows] of placements){
        if(conflicts.has(key))continue;
        const java=candidate.call(key);
        if(!java)continue;
        for(const {lines,at} of rows)lines[at]="  "+java;
        const {site,source,destination,words}=expected.get(key);
        report.sites.push({site,source,destination,words});
    }
    if(report.sites.length){report.status="lowered";report.reason=null;}
    return {report,emit(javaDir){if(report.sites.length)candidate.emit(javaDir);}};
}
module.exports={validate,stage};
