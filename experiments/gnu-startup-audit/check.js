"use strict";
const a=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),p=require("node:path"),
    {execFileSync}=require("node:child_process");
const root=p.resolve(__dirname,"../.."),[base]=process.argv.slice(2);
const d=fs.mkdtempSync(p.join(os.tmpdir(),"gnu-startup-audit-"));
function node(file,args){return execFileSync(process.execPath,["--max-old-space-size=512",file,...args],{timeout:45000});}
function run(tree,name,rom,cap,audit){
    const dir=p.join(d,name),report=dir+".json";
    node(p.join(tree,"tools/recompiler.js"),[rom,cap,"--profile",p.join(tree,"tools/profile-empty.json"),
        "--typed-crt","--no-cartridge","--java-dir",dir,...(audit?["--audit",report]:[])]);
    const java=fs.readdirSync(dir).sort().map(f=>[f,fs.readFileSync(p.join(dir,f))]);
    const refs=java.filter(([f])=>/^JavaBlock\d+\.java$/.test(f)).flatMap(([,b])=>b.toString().match(/NativeGnuCrtWords\.word\d+\(/g)||[]);
    const reportRows=audit?JSON.parse(fs.readFileSync(report)).gnuStartupWordCopies?.rows:null;
    return {java,refs,reportRows};
}
function rows(report,args){
    a.deepEqual(report.reportRows.map(r=>[r.section,r.bytes,r.plannedBytes,r.representedBytes,r.unrepresentedBytes]),args);
}
try{
    const stub=p.join(d,"stub.gba");
    node(p.join(root,"tools/tests/thumb-gnu-startup-copy.js"),[stub]);
    const yes=run(root,"audit",stub,"128",true), plain=run(root,"plain",stub,"128",false),
        cap=run(root,"cap",stub,"1",true);
    rows(yes,[["data",16,16,16,0],["iwram",16,16,16,0],["ewram",0,0,0,0]]);
    rows(cap,[["data",16,16,0,16],["iwram",16,16,0,16],["ewram",0,0,0,0]]);
    a.deepEqual([...new Set(yes.refs)].sort(),["NativeGnuCrtWords.word0(","NativeGnuCrtWords.word1("]);
    a.deepEqual(cap.refs,[]);
    a.deepEqual(plain.java,yes.java);
    if(base)a.deepEqual(run(p.resolve(base),"base",stub,"128",true).java,yes.java);
    console.log("PASS synthetic CRT audit: realized vs planned, Java unchanged");
}finally{fs.rmSync(d,{recursive:true,force:true});}
