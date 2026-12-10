"use strict";

// A filtered runner for the maintained ISA gates, not another independent
// copy of coverage-matrix.json. Never equate a passed gate with all opcodes.
const {spawnSync}=require("node:child_process");
const path=require("node:path");
const matrix=require("./coverage-matrix.json");
const ROOT=path.resolve(__dirname,"..");
const args=process.argv.slice(2);
if(args.length!==1||!["--plan","--verify"].includes(args[0])){
    console.error("Uso: node tools/check-isa-inventory.js --plan|--verify");process.exit(2);
}
const groups=["instruction-encoding","instruction-execution"];
const rows=matrix.axes.filter(a=>groups.includes(a.id));
if(rows.length!==groups.length)throw new Error("Faltan ejes de ISA");
const selected=[...new Set(rows.flatMap(a=>a.gates))];
const external="java/check-fuzzarm-terminal.sh";
const scope={
    meaning:"ISA gate results at this source tree; a pass is not complete ISA or ROM coverage",
    separateCModelGates:["alu-oracle","multiply-oracle","bus-oracle","block-oracle"],
    noPhysicalTimingClaims:true,
    externalComparatorNotRun:external,
    excludedAxes:matrix.axes.filter(a=>!groups.includes(a.id)).map(a=>a.id)
};
const result={version:1,scope,axes:rows,gates:{}};
let fails=0;
for(const id of selected){
    const test=matrix.gates[id];
    if(!test||Number(!!test.node)+Number(!!test.bash)!==1)throw new Error("Prueba inválida: "+id);
    const file=test.node??test.bash;
    if(args[0]==="--plan"){result.gates[id]={file,status:"not-run"};continue;}
    const params=test.node&&id==="instruction-inventory"?[file,"--json"]:[file];
    const start=Date.now();
    const run=spawnSync(test.node?process.execPath:"bash",params,
        {cwd:ROOT,encoding:"utf8",timeout:180000,maxBuffer:4*1024*1024});
    const passed=run.status===0&&!run.error,lines=(run.stdout??"").split(/\r?\n/);
    const evidence=lines.filter(l=>/^PASS\b|^Thumb:/.test(l));
    result.gates[id]={file,status:passed?"pass":"fail",ms:Date.now()-start,evidence};
    if(!passed){
        result.gates[id].failure=[run.error?.message,run.signal,(run.stderr??"").slice(-4000),
            (run.stdout??"").slice(-2500)].filter(Boolean).join("\n");
        fails++;
    }else if(id==="instruction-inventory"){
        const measured=JSON.parse(run.stdout);
        const arm=Object.values(measured.arm.representativeForms);
        result.gates[id].admission={
            thumbSpace:measured.thumb.space,
            thumbClassified:measured.thumb.classified,
            thumbMissing:measured.thumb.missing.length,
            thumbOutside:measured.thumb.admittedOutsideInventory.count,
            armRepresentativeForms:arm.length,
            armPairs:arm.reduce((total,row)=>total+row.checked,0),
            armMissing:arm.reduce((total,row)=>total+row.missing.length,0)
        };
    }
}
console.log(JSON.stringify(result,null,2));
if(fails)process.exitCode=1;
