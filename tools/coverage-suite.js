"use strict";
const path=require("node:path"),fs=require("node:fs"),{spawnSync}=require("node:child_process");
const root=path.resolve(__dirname,"..");
const matrix=require("./coverage-matrix.json");
const [mode="--quick",out]=process.argv.slice(2);
if(!["--quick","--full","--plan"].includes(mode)||process.argv.length>4||(mode==="--plan"&&out)){
    console.error("Uso: node tools/coverage-suite.js [--quick|--full] [resultado.json] | --plan");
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
for(const [id,test] of Object.entries(matrix.gates)){
    if(!used.has(id)||Object.hasOwn(test,"node")===Object.hasOwn(test,"bash"))throw new Error(`Prueba inválida: ${id}`);
    const file=test.node??test.bash;
    if(path.isAbsolute(file)||file.split("/").some(x=>x===".."||x==="")||!fs.statSync(path.join(root,file)).isFile())
        throw new Error(`Ruta inválida: ${file}`);
}
if(mode==="--plan"){
    process.stdout.write(JSON.stringify(matrix,null,2)+"\n");
    process.exit(0);
}
const gates=Object.fromEntries(Object.entries(matrix.gates).map(([id,test])=>
    [id,{status:mode==="--quick"&&!test.quick?"not-run":"pending"}]));
const start=Date.now(),progress=out?out+".progress.json":null;
function journal(current,create=false){
    if(!progress)return;
    const body=JSON.stringify({version:matrix.version,mode,startedAt:new Date(start).toISOString(),
        elapsedMs:Date.now()-start,complete:false,current,gates},null,2)+"\n";
    if(create){
        if(fs.existsSync(out))throw new Error(`El resultado ya existe: ${out}`);
        fs.writeFileSync(progress,body,{flag:"wx"});
    }else{
        const next=progress+".tmp";
        fs.writeFileSync(next,body,{flag:"wx"});
        fs.renameSync(next,progress);
    }
}
journal(null,true);
for(const [id,test] of Object.entries(matrix.gates)){
    if(gates[id].status==="not-run")continue;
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
const report={version:matrix.version,scope:matrix.scope,mode,elapsedMs:Date.now()-start,gates,
    axes:matrix.axes.map(axis=>{
        const verified=axis.gates.filter(id=>gates[id].status==="pass"),
            failed=axis.gates.filter(id=>gates[id].status==="fail"),notRun=axis.gates.filter(id=>gates[id].status==="not-run");
        return {...axis,verified,failed,notRun};
    }),certifiesAllRoms:false,includesGameRuns:false,includesApkTests:false};
const json=JSON.stringify(report,null,2)+"\n";
if(out){
    const final=progress+".final";
    fs.writeFileSync(final,json,{flag:"wx"});
    try{fs.linkSync(final,out);}
    finally{fs.unlinkSync(final);}
    fs.unlinkSync(progress);
}else process.stdout.write(json);
if(blocked)process.exitCode=1;
