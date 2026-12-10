"use strict";

// Node-only, explicitly staged output. Never edit the ordinary compilation.
const fs=require("node:fs"),path=require("node:path");
const {derive}=require("./closed-thumb-startup-authority.js");
const {verify}=require("./late-thumb-leaf-candidate.js");
const flag="--closed-thumb-startup-recovery";

function present(filename){
    try{return fs.lstatSync(filename);}catch(e){if(e.code==="ENOENT")return null;throw e;}
}

function validate(args,profile){
    if(!profile||Object.keys(profile).length!==2||profile.seeds.length||profile.relocations.length)
        throw Error(flag+" requiere --profile vacío");
    if(!/^[1-9][0-9]{0,3}$/.test(args[1])||Number(args[1])>256)
        throw Error(flag+" requiere límite de bloques entre 1 y 256");
    const options=new Map();
    for(let i=2;i<args.length;i++){
        const k=args[i];
        if(options.has(k))throw Error("Opción duplicada en "+flag);
        if(k==="--no-cartridge")options.set(k,true);
        else if([flag,"--java-dir","--profile","--audit"].includes(k)&&args[i+1]&&!args[i+1].startsWith("--"))
            options.set(k,args[++i]);
        else throw Error("Opción incompatible con "+flag+": "+k);
    }
    if(options.size!==5)throw Error(flag+" requiere --java-dir, --no-cartridge, --profile y --audit");
    const abs=input=>path.join(fs.realpathSync(path.dirname(path.resolve(input))),path.basename(path.resolve(input)));
    const baseline=abs(options.get("--java-dir")),candidate=abs(options.get(flag)),audit=abs(options.get("--audit"));
    if(new Set([baseline,candidate,audit]).size!==3||
       path.dirname(candidate)!==path.dirname(baseline)||
       [baseline,candidate].some(dir=>audit.startsWith(dir+path.sep)))throw Error("Salidas experimentales separadas requeridas");
    const base=present(baseline);
    if((base&&(!base.isDirectory()||fs.readdirSync(baseline).length))||present(candidate)||present(audit))
        throw Error("La salida original debe estar vacía; destino experimental e informe deben ser nuevos");
    return {baseline,candidate};
}

function stage(dirs,{rom,blocks,erasedTail,limit,pending,discarded,emit}){
    const refuse=reason=>({status:"baseline-retained",reason,added:0});
    if(blocks.length!==limit)return refuse("ordinary-budget-not-reached");
    const proof=derive(rom,blocks,erasedTail);
    if(proof.status!=="prepared-closed-startup")return refuse(proof.reason);
    const {plan,site}=proof, to=plan.key;
    const receipt=[...pending.values()].filter(r=>r.site===site&&r.target===to&&r.phase==="entry-and-proven-roots"&&r.limit===limit&&r.isa==="thumb"&&blocks.some(b=>
        b.key===r.from&&b.succs.some(e=>e.auditDirect?.site===site&&e.auditDirect?.from===r.from&&e.addr===to-1&&e.thumb)));
    if(receipt.length!==1||discarded.has(to))return refuse("not-an-exact-budget-deferral");
    let tmp,reserved=false;
    try{
        tmp=fs.mkdtempSync(path.join(path.dirname(dirs.candidate),".gba2apk-closed-thumb-"));
        // Copy actual finalized ancillary files; never synthesize their equivalence.
        for(const name of fs.readdirSync(dirs.baseline)){
            const file=path.join(dirs.baseline,name);
            if(!fs.lstatSync(file).isFile())return refuse("unsupported-baseline-entry");
            if(name!=="Program.java"&&!/^JavaBlock\d+\.java$/.test(name))
                fs.copyFileSync(file,path.join(tmp,name),fs.constants.COPYFILE_EXCL);
        }
        emit(tmp,[...blocks,plan.block]);
        const result=verify(plan,dirs.baseline,tmp);
        if(result.status!=="verified-exact-addition")return refuse(result.reason);
        // Reserve the previously nonexistent name; rename the complete directory
        // on the same filesystem. A nonempty concurrent target is not replaced.
        fs.mkdirSync(dirs.candidate);reserved=true;
        fs.renameSync(tmp,dirs.candidate);tmp=null;reserved=false;
        return {status:"verified-exact-addition",reason:null,added:1,key:to,source:receipt[0].from,site};
    }catch{return refuse("staging-or-publication-failed");}
    finally{
        if(tmp)fs.rmSync(tmp,{recursive:true,force:true});
        if(reserved)try{fs.rmdirSync(dirs.candidate);}catch{/* preserve any concurrent content */}
    }
}
module.exports={validate,stage};
