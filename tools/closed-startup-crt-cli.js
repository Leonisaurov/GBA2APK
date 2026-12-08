"use strict";

// Experimental Node-only transaction. Owner facts come from the independently
// produced, verified role map, never from a candidate copy's source literal.
const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {spawnSync}=require("node:child_process");
const {inspect}=require("./closed-startup-data-fence.js");
const {install}=require("./closed-thumb-crt-copy.js");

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
    if(!Array.isArray(evidence?.ranges)||evidence.ranges.length!==1)
        return {report:reason("single-independent-owner-required")};
    const fence=inspect(rom,evidence);
    if(!fence)return {report:reason("unproved-data-fence")};
    const {start,bytes,id,hexBytes}=evidence.ranges[0],data=Buffer.from(hexBytes,"hex");
    const cells=Array.from({length:bytes/4},(_,i)=>({address:start+4*i,width:4,value:data.readUInt32LE(4*i)}));
    return {fence,evidence:{version:1,sha256:evidence.romSha256,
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
module.exports={outputs,prepare,stage,baseline};
