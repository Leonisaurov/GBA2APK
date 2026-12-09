"use strict";

// Private two-pass, host-Node transaction for the closed reset/WRAM shape.
// Both children consume one read-only input snapshot. No externally supplied
// role, graph, block list, expected digest, or startup adapter is accepted.
const fs=require("node:fs"),path=require("node:path"),{spawnSync}=require("node:child_process"),
    {createHash}=require("node:crypto");
const {stage}=require("./wram-rooted-java-plan");
const {compareAdditiveJavaRetention}=require("./check-additive-java-retention");
const {lower}=require("./java_backend");
const flag="--prove-rooted-fragmented-wram",
    rawFlag="--rooted-fragmented-wram-unpublished-trial",
    rawBaseFlag="--rooted-fragmented-wram-unpublished-base",stageEnv="GBA2APK_ROOTED_WRAM_STAGE",
    prefix=".gba-rooted-wram-stage-", regFile="FragmentedThumbCodeRegistration.java";
const sha=x=>createHash("sha256").update(x).digest("hex");
const max=256, captureLimit=4*1024*1024;

function requireStageOutput(out,phase){
    if(typeof out!=="string"||!out||!process.env[stageEnv]||(phase!=="base"&&phase!=="trial"))
        throw Error("La prueba WRAM requiere una salida temporal privada");
    const resolved=path.resolve(out),temp=path.dirname(resolved);
    if(path.resolve(process.env[stageEnv])!==temp||path.basename(resolved)!==phase||
       !path.basename(temp).startsWith(prefix)||!fs.lstatSync(temp).isDirectory())
        throw Error("La prueba WRAM requiere una salida temporal privada");
    return temp;
}
function trial(rom,stock,out,budget){
    requireStageOutput(out,"trial");
    if(!Number.isSafeInteger(budget)||budget<1||budget>max)throw Error("Presupuesto WRAM fuera del límite");
    const r=stage(rom,stock);
    if(r.status==="candidate-rooted-fragmented-java-plan"&&r.blocks.length>budget)
        return Object.freeze({status:"indeterminate",reason:"block-budget",admission:false,blocks:stock});
    return r;
}
function captureStock(rom,stock,out){
    const temp=requireStageOutput(out,"base");
    const bytes=JSON.stringify({rom:sha(rom),blocks:stock.map(b=>({
        key:b.key,ninstr:b.ninstr,lines:b.lines,aliasOf:b.aliasOf
    }))});
    if(Buffer.byteLength(bytes)>captureLimit)return false;
    fs.writeFileSync(path.join(temp,"stock.json"),bytes,{flag:"wx",mode:0o400});
    return true;
}
function emitRegistration(out,r){
    requireStageOutput(out,"trial");
    if(r?.status!=="candidate-rooted-fragmented-java-plan")return false;
    if(r.registration?.file!==regFile||typeof r.registration.source!=="string")
        throw Error("Registro WRAM inválido");
    fs.writeFileSync(path.join(out,regFile),r.registration.source,{flag:"wx"});
    return true;
}
function files(dir){
    if(!fs.lstatSync(dir).isDirectory())throw Error("Salida Java no es un directorio real");
    const list=fs.readdirSync(dir);
    if(!list.includes("Program.java")||list.some(x=>! /^[A-Za-z_$][A-Za-z0-9_$]*\.java$/.test(x)||
        !fs.lstatSync(path.join(dir,x)).isFile()))throw Error("Inventario Java inesperado");
    return list;
}
// Only read fixed-cost emitted Java after the complete stock grammar has
// been validated. Here enumeration is an independent view for expected
// descriptor/body comparison; the candidate compiler still proves its own
// actual pre-emission block inventory in trial().
function emitted(dir){
    const rows=[];
    for(const name of files(dir).filter(n=>/^JavaBlock\d+\.java$/.test(n))){
        const lines=fs.readFileSync(path.join(dir,name),"utf8").split("\n");
        const records=[],methods=[];
        for(let i=0;i<lines.length;i++){
            const m=/^case (0x[0-9a-f]+): f(\d+)\(g\); return ([1-9]\d*);$/.exec(lines[i]),
                h=/^static void f(\d+)\(Game g\) \{ int\[\] R = g\.R;$/.exec(lines[i]);
            if(m)records.push({key:Number(m[1]),method:Number(m[2]),cycles:Number(m[3])});
            if(h)methods.push({method:Number(h[1]),start:i+2});
        }
        if(!records.length||records.length!==methods.length)throw Error("Inventario Java incompleto");
        for(const [i,r] of records.entries()){
            const m=methods[i],end=methods[i+1] ? methods[i+1].start-3 : lines.length-2;
            if(m.method!==r.method||lines[m.start-1]!==""||lines[end]!=="}"||end<m.start)
                throw Error("Cuerpo Java no reconocido");
            rows.push({...r,ninstr:Math.max(1,Math.round(r.cycles/(r.key&1?1.2:1.3))),
                lines:lines.slice(m.start,end)});
        }
    }
    return rows;
}
function verify(base,attempt,original,budget,inventory){
    // The established parser validates brace/scaffold structure and exact
    // original code, even when adding keys changes Java shard numbering.
    if(!compareAdditiveJavaRetention(base,base).retained)throw Error("Inventario base incoherente");
    const st=fs.lstatSync(inventory);
    if(!st.isFile()||st.size>captureLimit)throw Error("Inventario primario fuera del límite");
    const raw=JSON.parse(fs.readFileSync(inventory,"utf8")),java=emitted(base);
    if(raw.rom!==sha(original)||!Array.isArray(raw.blocks)||raw.blocks.length!==java.length)
        throw Error("Inventario primario incoherente");
    const byKey=new Map(java.map(x=>[x.key,x]));
    for(const b of raw.blocks){
        const x=byKey.get(b.key);
        if(!x||!Number.isSafeInteger(b.ninstr)||b.ninstr<1||!Array.isArray(b.lines)||
           x.cycles!==Math.max(1,Math.round(b.ninstr*(b.key&1?1.2:1.3)))||
           x.lines.join("\n")!==b.lines.map(line=>lower(line,b.key)).join("\n"))
            throw Error("Emisión original no coincide con inventario primario");
        byKey.delete(b.key);
    }
    const expected=stage(original,raw.blocks);
    if(expected.status!=="candidate-rooted-fragmented-java-plan")return expected.reason;
    if(expected.blocks.length>budget)return "block-budget";
    const delta=compareAdditiveJavaRetention(base,attempt,
        {fragmentedThumbRegistrationSha256:sha(expected.registration.source),fragmentedThumbEntryHook:true});
    if(!delta.additive)return "retention-denied";
    const keys=expected.additions.map(x=>"0x"+x.key.toString(16).padStart(8,"0")).sort((a,b)=>Number(a)-Number(b));
    if(delta.added.length!==keys.length||delta.added.some((k,i)=>k!==keys[i]))return "candidate-keys";
    const newRows=new Map(emitted(attempt).map(x=>[x.key,x]));
    for(const b of expected.additions){
        const x=newRows.get(b.key), body=b.lines.map(line=>lower(line,b.key)).join("\n");
        if(!x||x.cycles!==Math.max(1,Math.round(b.ninstr*1.2))||x.lines.join("\n")!==body)
            return "candidate-body";
    }
    return "additive";
}
function run(script,args){
    if(typeof process.versions?.node!=="string")throw Error(flag+" requiere Node");
    const [rom,budget,...rest]=args,opts=new Map();
    for(let i=0;i<rest.length;i++){
        const k=rest[i];
        if(opts.has(k))throw Error("Opción duplicada en "+flag+": "+k);
        if(k===flag||k==="--no-cartridge")opts.set(k,true);
        else if((k==="--java-dir"||k==="--profile")&&rest[i+1]&&!rest[i+1].startsWith("--"))
            opts.set(k,rest[++i]);
        else throw Error("Opción incompatible con "+flag+": "+k);
    }
    if(!rom||rom.startsWith("--")||!/^[1-9][0-9]{0,2}$/.test(budget??"")||Number(budget)>max||
       opts.size!==4||![flag,"--profile","--no-cartridge","--java-dir"].every(x=>opts.has(x)))
        throw Error(flag+" requiere ROM, presupuesto de 1 a 256, perfil, Java sin cartucho y salida");
    const profileBytes=fs.readFileSync(opts.get("--profile"));
    const p=JSON.parse(profileBytes.toString("utf8"));
    if(!p||Object.keys(p).length!==2||!Array.isArray(p.seeds)||p.seeds.length||
       !Array.isArray(p.relocations)||p.relocations.length)throw Error(flag+" requiere un perfil vacío");
    const out=path.resolve(opts.get("--java-dir")), parent=path.dirname(out);
    function fresh(){
        try{fs.lstatSync(out);}catch(e){if(e.code==="ENOENT")return;throw e;}
        throw Error(flag+" requiere una salida nueva: "+out);
    }
    fresh();
    const temp=fs.mkdtempSync(path.join(parent,prefix));
    try{
        const input=path.join(temp,"input.gba"),profile=path.join(temp,"profile.json"),
            base=path.join(temp,"base"),attempt=path.join(temp,"trial");
        const original=fs.readFileSync(rom);
        fs.writeFileSync(input,original,{flag:"wx",mode:0o400});
        fs.writeFileSync(profile,profileBytes,{flag:"wx",mode:0o400});
        const emit=(out,extra)=>spawnSync(process.execPath,[script,input,budget,"--profile",profile,
            "--java-dir",out,"--no-cartridge",...extra],{encoding:"utf8",timeout:180000,maxBuffer:4*1024*1024,
            env:{...process.env,[stageEnv]:temp}});
        const baseline=emit(base,[rawBaseFlag]);
        if(baseline.error||baseline.status!==0)throw Error(baseline.stderr||baseline.error?.message||"Falló Java original");
        files(base);
        const candidate=emit(attempt,[rawFlag]);
        let status="trial-failed",publish=base;
        if(!candidate.error&&candidate.status===0){
            try{
                status=verify(base,attempt,original,Number(budget),path.join(temp,"stock.json"));
                if(status==="additive")publish=attempt;
            }catch{status="unrecognized-emission";}
        }
        files(publish);fresh();
        fs.renameSync(publish,out);
        process.stdout.write((publish===base?baseline:candidate).stdout??"");
        process.stderr.write("[rooted-wram] "+status+"\n");
        return status;
    }finally{fs.rmSync(temp,{recursive:true,force:true});}
}
module.exports={flag,rawFlag,rawBaseFlag,run,requireStageOutput,captureStock,trial,emitRegistration};
