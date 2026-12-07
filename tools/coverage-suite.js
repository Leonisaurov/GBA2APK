"use strict";
const path=require("node:path"),fs=require("node:fs"),{spawnSync}=require("node:child_process");
const {randomUUID}=require("node:crypto");
const {fingerprint}=require("./coverage-fingerprint");
const root=path.resolve(__dirname,"..");
const matrix=require("./coverage-matrix.json");
const [mode="--quick",out,option]=process.argv.slice(2),resume=option==="--resume";
if(!["--quick","--full","--plan","--availability"].includes(mode)||process.argv.length>5||
    (option!==undefined&&(!resume||!out))||(["--plan","--availability"].includes(mode)&&out)){
    console.error("Uso: node tools/coverage-suite.js [--quick|--full] [resultado.json [--resume]] | --plan | --availability");
    process.exit(2);
}
const axes=new Set(),used=new Set();
for(const axis of matrix.axes){
    if(axes.has(axis.id)||!axis.open.length||!axis.gates.length)throw new Error(`Eje inválido: ${axis.id}`);
    axes.add(axis.id);
    for(const gate of axis.gates){
        if(!Object.hasOwn(matrix.gates,gate))throw new Error(`Falta prueba declarada: ${gate}`);
        used.add(gate);
    }
}
const unavailable=new Map();
for(const [id,test] of Object.entries(matrix.gates)){
    if(!used.has(id)||Object.hasOwn(test,"node")===Object.hasOwn(test,"bash"))throw new Error(`Prueba inválida: ${id}`);
    const file=test.node??test.bash;
    if(path.isAbsolute(file)||file.split("/").some(x=>x===".."||x===""))
        throw new Error(`Ruta inválida: ${file}`);
    const stat=fs.statSync(path.join(root,file),{throwIfNoEntry:false});
    if(stat&&!stat.isFile())throw new Error(`Ruta inválida: ${file}`);
    if(!stat)unavailable.set(id,file);
}
if(mode==="--availability"){
    const gates=Object.fromEntries(Object.entries(matrix.gates).map(([id,v])=>
        [id,{file:v.node??v.bash,status:unavailable.has(id)?"missing-source":"available-not-run"}]));
    const total=Object.keys(gates).length;
    process.stdout.write(JSON.stringify({version:matrix.version,total,available:total-unavailable.size,
        missing:unavailable.size,gates},null,2)+"\n");
    process.exit(0);
}
if(unavailable.size){
    const [first,file]=unavailable.entries().next().value;
    console.error(`Faltan ${unavailable.size} fuentes de prueba, empezando por ${first}: ${file}. Usa --availability para inventariarlas.`);
    process.exit(2);
}
if(mode==="--plan"){
    process.stdout.write(JSON.stringify(matrix,null,2)+"\n");
    process.exit(0);
}
const gates=Object.fromEntries(Object.entries(matrix.gates).map(([id,test])=>
    [id,{status:mode==="--quick"&&!test.quick?"not-run":"pending"}]));
const start=Date.now(),progress=out?out+".progress.json":null;
let priorElapsed=0,startedAt=new Date(start).toISOString();
const sourceFingerprint=progress?fingerprint(root,matrix):null;
function journal(current,create=false){
    if(!progress)return;
    const body=JSON.stringify({version:matrix.version,mode,sourceFingerprint,startedAt,
        elapsedMs:priorElapsed+Date.now()-start,complete:false,current,gates},null,2)+"\n";
    if(create){
        if(fs.existsSync(out))throw new Error(`El resultado ya existe: ${out}`);
        fs.writeFileSync(progress,body,{flag:"wx"});
    }else{
        const next=progress+"."+randomUUID()+".tmp";
        try{fs.writeFileSync(next,body,{flag:"wx"});fs.renameSync(next,progress);}
        finally{fs.rmSync(next,{force:true});}
    }
}
if(resume){
    if(fs.existsSync(out))throw new Error(`El resultado ya existe: ${out}`);
    const saved=JSON.parse(fs.readFileSync(progress,"utf8"));
    if(saved.complete!==false||saved.version!==matrix.version||saved.mode!==mode||
        saved.sourceFingerprint!==sourceFingerprint||
        JSON.stringify(Object.keys(saved.gates))!==JSON.stringify(Object.keys(gates))||
        typeof saved.startedAt!=="string"||!Number.isSafeInteger(saved.elapsedMs)||saved.elapsedMs<0)
        throw new Error("El diario no corresponde a este árbol, herramientas y modo");
    priorElapsed=saved.elapsedMs;startedAt=saved.startedAt;
    for(const [id,row] of Object.entries(saved.gates)){
        const expected=gates[id].status;
        if(expected==="not-run"?row.status!=="not-run":!["pending","running","pass","fail"].includes(row.status))
            throw new Error("Estado inválido en el diario: "+id);
        if(row.status==="pass"||row.status==="fail"){
            if(!Number.isSafeInteger(row.ms)||row.ms<0||!Array.isArray(row.evidence)||!row.evidence.every(s=>typeof s==="string"))
                throw new Error("Evidencia inválida en el diario: "+id);
            gates[id]=row;
        }
    }
    journal(null);
}else journal(null,true);
for(const [id,test] of Object.entries(matrix.gates)){
    if(gates[id].status!=="pending")continue;
    gates[id]={status:"running"};
    journal(id);
    process.stderr.write(`[coverage] ${id}\n`);
    const begin=Date.now();
    const proc=spawnSync(test.node?process.execPath:"bash",[test.node??test.bash],
        {cwd:root,encoding:"utf8",timeout:420000,maxBuffer:4*1024*1024});
    const output=proc.stdout??"",errors=proc.stderr??"",status=proc.status===0&&!proc.error?"pass":"fail";
    const excerpts=output.split(/\r?\n/).filter(x=>/^PASS\b|^Thumb:/.test(x));
    gates[id]={status,ms:Date.now()-begin,evidence:excerpts};
    if(status==="fail"){
        gates[id].failure=[proc.error?.message,proc.signal,errors.slice(-4000),output.slice(-2000)].filter(Boolean).join("\n");
        process.stderr.write(gates[id].failure+"\n");
    }
    journal(null);
    process.stderr.write(`  ${status} (${gates[id].ms} ms)\n`);
}
const blocked=Object.values(gates).filter(t=>t.status==="fail").length;
const report={version:matrix.version,scope:matrix.scope,mode,sourceFingerprint,elapsedMs:priorElapsed+Date.now()-start,gates,
    axes:matrix.axes.map(axis=>{
        const verified=axis.gates.filter(id=>gates[id].status==="pass"),
            failed=axis.gates.filter(id=>gates[id].status==="fail"),notRun=axis.gates.filter(id=>gates[id].status==="not-run");
        return {...axis,verified,failed,notRun};
    }),certifiesAllRoms:false,includesGameRuns:false,includesApkTests:false};
const json=JSON.stringify(report,null,2)+"\n";
if(out){
    if(fingerprint(root,matrix)!==sourceFingerprint)throw new Error("El árbol o las herramientas cambiaron durante la ejecución");
    const final=progress+"."+randomUUID()+".final";
    fs.writeFileSync(final,json,{flag:"wx"});
    try{fs.linkSync(final,out);}
    finally{fs.unlinkSync(final);}
    fs.unlinkSync(progress);
}else process.stdout.write(json);
if(blocked)process.exitCode=1;
