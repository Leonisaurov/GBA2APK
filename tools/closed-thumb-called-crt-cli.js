"use strict";

// Evidence is supplied by an independent producer. A digest checks the
// pinned bytes, not the identity or authority of whoever supplied the pin.
const fs=require("node:fs"),{createHash}=require("node:crypto");
const option="--closed-thumb-called-crt-copy",pin="--trusted-called-crt-sha256";
const elfOption="--closed-thumb-called-crt-elf",elfPin="--trusted-called-crt-elf-sha256",regsOption="--called-crt-registers";
const sha=x=>createHash("sha256").update(x).digest("hex");
function parseOptions(args){
    const options=new Map();
    for(let i=2;i<args.length;i++){
        const k=args[i];
        if(options.has(k))throw Error("Opción duplicada en "+option);
        if(k==="--no-cartridge")options.set(k,true);
        else if([option,pin,elfOption,elfPin,regsOption,"--profile","--java-dir"].includes(k)&&args[i+1]&&!args[i+1].startsWith("--"))
            options.set(k,args[++i]);
        else throw Error("Opción incompatible con "+option+": "+k);
    }
    const elf=options.has(elfOption);
    const identity=options.get(elf?elfPin:pin)??"";
    const common=["--no-cartridge","--java-dir","--profile"].every(k=>options.has(k));
    const scoped=elf?options.size===6&&options.has(regsOption)&&options.has(elfPin):
        options.size===5&&options.has(option)&&options.has(pin);
    if(!/^[1-9][0-9]{0,2}$/.test(args[1]??"")||Number(args[1])>256||
        !common||!scoped||!/^[0-9a-f]{64}$/.test(identity))
        throw Error((elf?elfOption:option)+" requiere Java sin cartucho, perfil vacío, presupuesto de 1 a 256 y un SHA-256");
    if(elf)registersFrom(options.get(regsOption));
    return options;
}
function registersFrom(csv){
    if(typeof csv!=="string"||!/^[0-7](,[0-7]){4}$/.test(csv)||new Set(csv.split(",")).size!==5)
        throw Error(regsOption+" requiere cinco registros Thumb distintos: source,destination,end,remaining,lane");
    const [source,destination,end,remaining,lane]=csv.split(",").map(Number);
    return {source,destination,end,remaining,lane};
}
function fail(reason){return {status:"unchanged",reason,evidence:null};}
function prepareElf(rom,options){
    if(!Buffer.isBuffer(rom)||rom.length>4096)return fail("invalid-evidence");
    const registers=registersFrom(options.get(regsOption));
    let fd,raw;
    try{
        fd=fs.openSync(options.get(elfOption),fs.constants.O_RDONLY|fs.constants.O_NONBLOCK);
        const stat=fs.fstatSync(fd);
        if(!stat.isFile()||stat.size<52||stat.size>64*1024*1024)return fail("elf-input");
        raw=Buffer.alloc(stat.size);
        for(let done=0;done<raw.length;){
            const n=fs.readSync(fd,raw,done,raw.length-done,done);
            if(!n)return fail("elf-input");
            done+=n;
        }
        if(fs.readSync(fd,Buffer.alloc(1),0,1,raw.length))return fail("elf-input");
    }catch{return fail("elf-input");}
    finally{if(fd!==undefined)fs.closeSync(fd);}
    const {extract}=require("./elf32-arm-initialized-data");
    const elf=extract(rom,raw,{trustedElfSha256:options.get(elfPin)});
    if(elf.status!=="layout-derived")return fail(elf.reason);
    const {inspectResetCorridor}=require("./thumb-called-crt-root");
    const {ranges}=elf.dataLayout;
    const find=({start,bytes,kind})=>ranges.find(x=>x.start===start&&x.bytes===bytes&&x.kind===kind);
    const rooted=inspectResetCorridor(rom,{registers,owns:q=>!!find(q)});
    if(!rooted)return fail("closed-root");
    const destinations=new Map(elf.destinations.map(x=>[x.id,x]));
    if(destinations.size!==elf.destinations.length||destinations.size!==ranges.length)
        return fail("elf-destination");
    // LMA alone says which bytes belong to a section, not which WRAM
    // interval may receive them. Match each nonempty root-proved BL row.
    for(const {source:start,destination,bytes} of rooted.shape.rows){
        if(!bytes)continue;
        const owner=find({start,bytes,kind:"initialized-data"});
        const dest=destinations.get(owner?.id);
        if(!dest||dest.destination!==destination||dest.bytes!==bytes)return fail("elf-destination");
    }
    const dataLayout=JSON.stringify(elf.dataLayout);
    return {status:"prepared",reason:null,evidence:{registers,dataLayout,expectedLayoutSha256:sha(dataLayout)}};
}
function prepare(rom,options,profile){
    if(!profile||Object.keys(profile).length!==2||profile.seeds.length||profile.relocations.length)
        throw Error(option+" requiere un perfil vacío");
    if(options.has(elfOption))return prepareElf(rom,options);
    const filename=options.get(option),s=fs.statSync(filename);
    if(!s.isFile()||s.size>65536)throw Error("Evidencia de arranque Thumb fuera del límite");
    const raw=fs.readFileSync(filename);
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
