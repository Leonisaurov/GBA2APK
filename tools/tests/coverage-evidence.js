"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync,spawnSync}=require("node:child_process");
const {summarize}=require("../coverage-evidence.js");
const matrix=require("../coverage-matrix.json");
const root=fs.mkdtempSync(path.join(os.tmpdir(),"gba-evidence-"));
try{
    const ids=Object.keys(matrix.gates);
    const file=id=>matrix.gates[id].node??matrix.gates[id].bash;
    const present=ids.filter(id=>matrix.gates[id].quick).slice(0,4);
    present.push(ids.find(id=>!matrix.gates[id].quick));
    for(const id of present){
        const target=path.join(root,file(id));
        fs.mkdirSync(path.dirname(target),{recursive:true});
        fs.writeFileSync(target,"fixture availability placeholder");
    }
    const inventory=summarize(null,root);
    assert.equal(inventory["not-run"],5);
    assert.equal(inventory["missing-source"],ids.length-5);
    assert.equal(inventory.pass,0);
    const report={version:matrix.version,mode:"--quick",complete:false,gates:
        Object.fromEntries(ids.map(id=>[id,{status:matrix.gates[id].quick?"pending":"not-run"}]))};
    const [passed,failed,running,pending,skip]=present;
    const missing=ids.find(id=>matrix.gates[id].quick&&!present.includes(id));
    for(const [id,status] of [[passed,"pass"],[failed,"fail"],[running,"running"],[missing,"pass"]])
        report.gates[id]={status,ms:1,evidence:[]};
    const summary=summarize(report,root);
    for(const id of present)assert.equal(summary.gates[id].status,
        {[passed]:"pass",[failed]:"fail",[running]:"running",[pending]:"pending",[skip]:"not-run"}[id]);
    assert.equal(summary.gates[missing].status,"missing-source");
    assert.equal(summary.gates[missing].reportedStatus,"pass");
    assert.equal(summary.pass,1);
    assert.equal(summary.fingerprintVerifiedAgainstCurrentTree,false);
    assert(summary.axes.every(a=>!a.certified&&a.open.length));
    assert.equal(summary.axes.length,matrix.axes.length);
    assert.throws(()=>summarize({...report,version:-1},root),/version/);
    assert.throws(()=>summarize({...report,gates:{[passed]:{status:"pass"}}},root),/inventory/);
    const fault=(id,row)=>({...report,gates:{...report.gates,[id]:row}});
    assert.throws(()=>summarize(fault(skip,{status:"pass",ms:1,evidence:[]}),root),/status/);
    assert.throws(()=>summarize(fault(passed,{status:"pass",ms:-1,evidence:[]}),root),/timing/);
    const final={...report,complete:true,certifiesAllRoms:false,includesGameRuns:false,includesApkTests:false};
    assert.throws(()=>summarize(final,root),/status/);
    for(const id of ids)if(matrix.gates[id].quick)final.gates[id]={status:"pass",ms:1,evidence:[]};
    assert.equal(summarize(final,root).reportKind,"final");
    assert.equal(summarize(final,root).pass,4);
    assert.throws(()=>summarize({...final,includesApkTests:true},root),/final/);
    const invoke=(script,args)=>execFileSync(process.execPath,[path.resolve(__dirname,"..",script),...args],{encoding:"utf8"});
    for(const [script,flag,kind] of [["coverage-suite.js","--availability","availability"],
        ["check-isa-inventory.js","--plan","isa"]]){
        const reportPath=path.join(root,kind+".json");
        fs.writeFileSync(reportPath,invoke(script,[flag]));
        const actual=JSON.parse(invoke("coverage-evidence.js",[reportPath]));
        assert.equal(actual.reportKind,kind);
        assert.equal(actual.pass,0);
        assert.equal(actual.fail,0);
        assert.equal(actual["missing-source"]+actual["not-run"],ids.length);
    }
    const reader=path.resolve(__dirname,"../coverage-evidence.js");
    const suiteDir=path.join(root,"sandbox"),toolsDir=path.join(suiteDir,"tools");
    fs.mkdirSync(toolsDir,{recursive:true});
    for(const basename of ["coverage-suite.js","coverage-evidence.js","coverage-fingerprint.js"])
        fs.copyFileSync(path.resolve(__dirname,"..",basename),path.join(toolsDir,basename));
    const tiny={version:1,scope:"test",axes:[{id:"generic",domain:"test",open:["not universal"],gates:["verified"]}],
        gates:{verified:{node:"tools/synthetic-check.js",quick:true}}};
    fs.writeFileSync(path.join(toolsDir,"coverage-matrix.json"),JSON.stringify(tiny));
    const source=path.join(toolsDir,"synthetic-check.js");
    const passedSource='console.log("PASS synthetic")';
    fs.writeFileSync(source,passedSource);
    const isolated=(script,args,options={})=>spawnSync(process.execPath,[path.join(toolsDir,script),...args],
        {encoding:"utf8",...options});
    const out=path.join(root,"genuine-final.json");
    assert.equal(isolated("coverage-suite.js",["--quick",out]).status,0);
    const read=()=>isolated("coverage-evidence.js",[out,"--verify-current"]);
    const first=read();
    assert.equal(first.status,0,first.stderr);
    assert.equal(JSON.parse(first.stdout).fingerprintVerifiedAgainstCurrentTree,true);
    fs.writeFileSync(source,passedSource.replace("PASS","SKIP"));
    assert.match(read().stderr,/source\/tool fingerprint differs/);
    fs.writeFileSync(source,passedSource);
    const drift=isolated("coverage-evidence.js",[out,"--verify-current"],
        {env:{...process.env,GBA2APK_VERIFIER_ENV_TEST:"changed"}});
    assert.match(drift.stderr,/source\/tool fingerprint differs/);
    assert.equal(isolated("coverage-evidence.js",["--verify-current"]).status,2);
    const noHash=spawnSync(process.execPath,[reader,path.join(root,"isa.json"),"--verify-current"],{encoding:"utf8"});
    assert.equal(noHash.status,2);
    assert.match(noHash.stderr,/does not contain a source fingerprint/);
    fs.unlinkSync(source);
    assert.equal(read().status,2);
    const bad=spawnSync(process.execPath,[path.resolve(__dirname,"../coverage-evidence.js"),root]);
    assert.equal(bad.status,2);
    console.log("PASS host evidence reader: 6 honest states, inventory and ISA stock CLI inputs, stale sources and malformed claims rejected");
}finally{fs.rmSync(root,{recursive:true,force:true});}
