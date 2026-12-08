"use strict";

// Experimental Node-only transaction. Owner facts come from the independently
// produced, verified role map, never from a candidate copy's source literal.
const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {spawnSync}=require("node:child_process");
const {inspect}=require("./closed-startup-data-fence.js");
const {install}=require("./closed-thumb-crt-copy.js");
const {extract}=require("./elf32-arm-initialized-data.js");

function reason(code){return {status:"baseline-retained",reason:code,admission:false};}
function present(file){try{return fs.lstatSync(file);}catch(e){if(e.code==="ENOENT")return null;throw e;}}
function outputs(javaDir,auditPath){
    const canonical=p=>path.join(fs.realpathSync(path.dirname(path.resolve(p))),path.basename(path.resolve(p)));
    const java=canonical(javaDir),audit=canonical(auditPath),old=present(java);
    if(java===audit||audit.startsWith(java+path.sep)||present(audit)||
        (old&&(!old.isDirectory()||fs.readdirSync(java).length)))
        throw Error("La salida Java debe estar vacía y el informe experimental debe ser nuevo y separado");
}
function prepare(rom,evidenceText){
    let evidence;
    try{evidence=JSON.parse(evidenceText);}catch{return {report:reason("invalid-layout-json")};}
    return prepareLayout(rom,evidence);
}
function prepareElf(rom,elfPath,trustedElfSha256){
    if(typeof trustedElfSha256!=="string"||!/^[a-f0-9]{64}$/.test(trustedElfSha256))
        return {report:reason("elf-identity")};
    let fd,elf;
    try{
        fd=fs.openSync(elfPath,fs.constants.O_RDONLY|fs.constants.O_NONBLOCK);
        const stat=fs.fstatSync(fd);
        if(!stat.isFile()||stat.size<52||stat.size>64*1024*1024)
            return {report:reason("elf-input")};
        elf=Buffer.alloc(stat.size);
        for(let done=0;done<elf.length;){
            const count=fs.readSync(fd,elf,done,elf.length-done,done);
            if(!count)return {report:reason("elf-input")};
            done+=count;
        }
        if(fs.readSync(fd,Buffer.alloc(1),0,1,elf.length))return {report:reason("elf-input")};
    }catch{return {report:reason("elf-input")};}
    finally{if(fd!==undefined)fs.closeSync(fd);}
    // The pin authenticates the ELF, not the whole ROM. Match only the
    // transferred bytes and destination; the startup graph is proved separately.
    const proof=extract(rom,elf,{trustedElfSha256});
    if(proof.status!=="layout-derived")return {report:reason(proof.reason)};
    if(proof.destinations.length!==1||proof.dataLayout.ranges.length!==1)
        return {report:reason("single-independent-owner-required")};
    const [destination]=proof.destinations,[range]=proof.dataLayout.ranges;
    if(destination.id!==range.id||destination.bytes!==range.bytes)
        return {report:reason("elf-destination")};
    return prepareLayout(rom,proof.dataLayout,destination.destination);
}
function prepareLayout(rom,evidence,expectedDestination){
    if(!Array.isArray(evidence?.ranges)||evidence.ranges.length!==1)
        return {report:reason("single-independent-owner-required")};
    const fence=inspect(rom,evidence);
    if(!fence)return {report:reason("unproved-data-fence")};
    const {start,bytes,id,hexBytes}=evidence.ranges[0],data=Buffer.from(hexBytes,"hex");
    const cells=Array.from({length:bytes/4},(_,i)=>({address:start+4*i,width:4,value:data.readUInt32LE(4*i)}));
    return {fence,evidence:{version:1,sha256:evidence.romSha256,
        ...(expectedDestination===undefined?{}:{expectedDestination}),
        claim:{id,owner:id,type:"immutable-copy-source",start,bytes,cells}}};
}
function stage(rom,blocks,evidence){
    const result=install(rom,blocks,evidence);
    return result.status==="lowered-one-closed-copy"?result:reason(result.reason);
}

function baseline({script,rom,limit,profile,javaDir,auditPath,report}){
    // A certified fence may already have influenced discovery. Do not attempt
    // to undo global discovery state: compile stock from the same input snapshot.
    const temp=fs.mkdtempSync(path.join(os.tmpdir(),"gba2apk-crt-fallback-"));
    try{
        const input=path.join(temp,"input.gba"),profilePath=path.join(temp,"profile.json"),
            stockAudit=path.join(temp,"audit.json");
        fs.writeFileSync(input,rom,{flag:"wx"});
        fs.writeFileSync(profilePath,JSON.stringify(profile),{flag:"wx"});
        const run=spawnSync(process.execPath,[script,input,String(limit),"--no-cartridge",
            "--profile",profilePath,"--java-dir",javaDir,"--audit",stockAudit],{stdio:"inherit"});
        if(run.error)throw run.error;
        if(run.status!==0)throw Error("Falló la compilación original tras rechazo experimental");
        const audit=JSON.parse(fs.readFileSync(stockAudit,"utf8"));
        audit.closedStartupCrtCopy=report;
        fs.writeFileSync(auditPath,JSON.stringify(audit,null,2)+"\n",{flag:"wx"});
    }finally{fs.rmSync(temp,{recursive:true,force:true});}
}
module.exports={outputs,prepare,prepareElf,stage,baseline};
