"use strict";
const t=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {spawnSync}=require("node:child_process"),matrix=require("../coverage-matrix.json");
const root=path.join(__dirname,"../.."),suite=path.join(root,"tools/coverage-suite.js");
const call=(...args)=>spawnSync(process.execPath,[suite,...args],{cwd:root,encoding:"utf8"});
const result=call("--availability");
t.equal(result.status,0,result.stderr);
const report=JSON.parse(result.stdout);
t.equal(report.total,Object.keys(matrix.gates).length);
t.equal(report.available+report.missing,report.total);
for(const [id,row] of Object.entries(matrix.gates)){
    const file=row.node??row.bash;
    t.deepEqual(report.gates[id],{file,status:fs.existsSync(path.join(root,file))?
        "available-not-run":"missing-source"});
}
t.equal(call("--availability","extra").status,2);
if(report.missing){
    const incomplete=call("--plan");
    t.equal(incomplete.status,2);
    t.match(incomplete.stderr,new RegExp("Faltan "+report.missing+" fuentes"));
}
console.log("PASS inventory reports missing sources without claiming any gate ran");
