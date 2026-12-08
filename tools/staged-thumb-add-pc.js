"use strict";

// Opt-in CLI transaction for an ADD-to-PC discovery experiment. A trial
// can spend the same finite block budget differently; only a strictly
// additive Java image may escape the staging directory.
const fs=require("node:fs"),path=require("node:path"),{spawnSync}=require("node:child_process");
const {compareAdditiveJavaRetention}=require("./check-additive-java-retention");
const rawFlag="--thumb-add-pc-unpublished-trial";

function requireJavaInventory(dir) {
    if(!fs.lstatSync(dir).isDirectory())
        throw Error("Salida Java temporal no es un directorio real");
    const names=fs.readdirSync(dir);
    if(!names.includes("Program.java")||names.some(name=>
        !/^[A-Za-z_$][A-Za-z0-9_$]*\.java$/.test(name)||
        !fs.lstatSync(path.join(dir,name)).isFile()))
        throw Error("Salida Java temporal contiene archivos no esperados");
}

function run(script,args) {
    const [rom,budget,...options]=args;
    const map=new Map();
    for(let i=0;i<options.length;i++){
        const k=options[i];
        if(map.has(k))throw Error("Opción duplicada en --prove-thumb-add-pc-slice");
        if(k==="--prove-thumb-add-pc-slice"||k==="--no-cartridge")map.set(k,true);
        else if((k==="--java-dir"||k==="--profile")&&options[i+1]&&!options[i+1].startsWith("--"))
            map.set(k,options[++i]);
        else throw Error("Opción incompatible con --prove-thumb-add-pc-slice: "+k);
    }
    if(!rom||!/^[1-9][0-9]{0,4}$/.test(budget??"")||
        map.size!==4||!map.has("--java-dir")||!map.has("--profile")||!map.has("--no-cartridge"))
        throw Error("--prove-thumb-add-pc-slice requiere ROM, presupuesto, --java-dir, --no-cartridge y --profile");
    const profileBytes=fs.readFileSync(map.get("--profile"));
    const p=JSON.parse(profileBytes.toString("utf8"));
    if(!p||typeof p!=="object"||Object.keys(p).length!==2||
        !Array.isArray(p.seeds)||p.seeds.length||!Array.isArray(p.relocations)||p.relocations.length)
        throw Error("--prove-thumb-add-pc-slice requiere un perfil vacío");
    const out=path.resolve(map.get("--java-dir")),parent=path.dirname(out);
    function requireFresh() {
        try { fs.lstatSync(out); }
        catch(e) { if(e.code==="ENOENT")return; throw e; }
        throw Error("--prove-thumb-add-pc-slice requiere una salida nueva: "+out);
    }
    requireFresh();
    const temp=fs.mkdtempSync(path.join(parent,".gba-addpc-stage-"));
    try {
        const base=path.join(temp,"base"),trial=path.join(temp,"trial");
        // Both children consume the same original bytes regardless of later
        // changes to the caller's ROM/profile paths. Cache the already validated
        // profile bytes, including any insignificant formatting.
        const input=path.join(temp,"input.gba"),profile=path.join(temp,"profile.json");
        fs.writeFileSync(input,fs.readFileSync(rom),{flag:"wx",mode:0o400});
        fs.writeFileSync(profile,profileBytes,{flag:"wx",mode:0o400});
        const emit=(dest,extra)=>spawnSync(process.execPath,
            [script,input,budget,"--profile",profile,"--java-dir",dest,"--no-cartridge",...extra],
            {encoding:"utf8",timeout:180000,maxBuffer:4*1024*1024,
                env:{...process.env,GBA2APK_ADD_PC_STAGE:temp}});
        const baseline=emit(base,[]);
        if(baseline.error||baseline.status!==0)throw Error(baseline.stderr||baseline.error?.message||"Falló Java base");
        requireJavaInventory(base);
        const candidate=emit(trial,[rawFlag]);
        let status="trial-failed",choice=base;
        if(!candidate.error&&candidate.status===0){
            try {
                requireJavaInventory(base);
                requireJavaInventory(trial);
                const result=compareAdditiveJavaRetention(base,trial);
                if(result.additive){choice=trial;status="additive";}
                else status=result.retained?"no-addition":"retention-denied";
            } catch {status="unrecognized-emission";}
        }
        requireJavaInventory(choice);
        requireFresh();
        fs.renameSync(choice,out);
        process.stdout.write((choice===trial?candidate:baseline).stdout??"");
        process.stderr.write("[thumb-add-pc] "+status+"\n");
    } finally { fs.rmSync(temp,{recursive:true,force:true}); }
}
module.exports={run,rawFlag};
