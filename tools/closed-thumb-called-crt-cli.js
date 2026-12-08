"use strict";

// Evidence is supplied by an independent producer. A digest checks the
// pinned bytes, not the identity or authority of whoever supplied the pin.
const fs=require("node:fs"),{createHash}=require("node:crypto");
const option="--closed-thumb-called-crt-copy",pin="--trusted-called-crt-sha256";
const sha=x=>createHash("sha256").update(x).digest("hex");
function parseOptions(args){
    const options=new Map();
    for(let i=2;i<args.length;i++){
        const k=args[i];
        if(options.has(k))throw Error("Opción duplicada en "+option);
        if(k==="--no-cartridge")options.set(k,true);
        else if([option,pin,"--profile","--java-dir"].includes(k)&&args[i+1]&&!args[i+1].startsWith("--"))
            options.set(k,args[++i]);
        else throw Error("Opción incompatible con "+option+": "+k);
    }
    if(!/^[1-9][0-9]{0,2}$/.test(args[1]??"")||Number(args[1])>256||
        options.size!==5||!options.has(option)||!options.has("--no-cartridge")||
        !options.has("--java-dir")||!options.has("--profile")||!/^[0-9a-f]{64}$/.test(options.get(pin)??""))
        throw Error(option+" requiere Java sin cartucho, perfil vacío, presupuesto de 1 a 256 y un SHA-256");
    return options;
}
function prepare(rom,options,profile){
    if(!profile||Object.keys(profile).length!==2||profile.seeds.length||profile.relocations.length)
        throw Error(option+" requiere un perfil vacío");
    const filename=options.get(option),s=fs.statSync(filename);
    if(!s.isFile()||s.size>65536)throw Error("Evidencia de arranque Thumb fuera del límite");
    const raw=fs.readFileSync(filename);
    const fail=reason=>({status:"unchanged",reason,evidence:null});
    if(raw.length>65536||sha(raw)!==options.get(pin))return fail("untrusted-evidence");
    let input;try{input=JSON.parse(raw.toString("utf8"));}catch{return fail("invalid-evidence");}
    if(!input||typeof input!=="object"||Object.keys(input).length!==2||
        typeof input.dataLayout!=="string"||!input.registers||
        !Buffer.isBuffer(rom)||rom.length>4096)return fail("invalid-evidence");
    return {status:"prepared",reason:null,evidence:{registers:input.registers,
        dataLayout:input.dataLayout,expectedLayoutSha256:sha(input.dataLayout)}};
}
// Discard all fenced emissions after a late refusal. Both source inputs
// are the exact ROM already read and the validated empty profile.
function baseline(script,rom,budget,javaDir){
    const path=require("node:path"),os=require("node:os"),{spawnSync}=require("node:child_process");
    const work=fs.mkdtempSync(path.join(os.tmpdir(),"gba-called-crt-baseline-"));
    try{
        const input=path.join(work,"input.gba"),profile=path.join(work,"profile.json");
        fs.writeFileSync(input,rom);
        fs.writeFileSync(profile,'{"seeds":[],"relocations":[]}');
        const child=spawnSync(process.execPath,[script,input,String(budget),"--profile",profile,
            "--java-dir",javaDir,"--no-cartridge"],{stdio:"inherit",timeout:180000});
        if(child.error||child.status!==0)throw Error(child.error?.message||"Falló la salida Java original");
    }finally{fs.rmSync(work,{recursive:true,force:true});}
}
module.exports={parseOptions,prepare,baseline};
