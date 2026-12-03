"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const [dir,symbolPath]=process.argv.slice(2);
const symbols=Object.fromEntries(fs.readFileSync(symbolPath,"utf8").trim().split(/\n/)
    .map(line=>line.trim().split(/\s+/)).map(([v,_,n])=>[n,parseInt(v,16)|1]));
const keys=["publisher","separator","schedule","worker","finish"];
for(const k of keys)assert.ok(symbols[k]>0,k);
fs.writeFileSync(path.join(dir,"SyntheticSites.java"),"package com.gba2apk.game;\nfinal class SyntheticSites {\n"+
  keys.map(k=>" static final int "+k.toUpperCase()+" = "+symbols[k]+";").join("\n")+"\n}\n");
if(!process.argv.includes("--isolate"))process.exit(0);
assert.deepEqual(fs.readdirSync(dir).filter(n=>/^JavaBlock\d+\.java$/.test(n)),["JavaBlock0.java"]);
const codePath=path.join(dir,"JavaBlock0.java"),programPath=path.join(dir,"Program.java");
let code=fs.readFileSync(codePath,"utf8"),entry=new RegExp("^case 0x"+symbols.worker.toString(16)+": f[0-9]+\\(g\\); return [0-9]+;\\n","gm");
const found=code.match(entry);assert.equal(found?.length,1);
code=code.replace(entry,"").replace(/\nstatic void f0/,
    "\nstatic int runPrivate(Game g,int key){switch(key){\n"+found[0]+"default:return 0;}}\nstatic void f0");
assert.equal(code.match(entry)?.length,1);
fs.writeFileSync(codePath,code);
const p=fs.readFileSync(programPath,"utf8");
assert.equal([...p.matchAll(/return JavaBlock0\.run\(g, k\);/g)].length,1);
const relay=process.argv.includes("--capability")?"RetainedSchedulerGuard":"SchedulerWitness";
fs.writeFileSync(programPath,p.replace(/return JavaBlock0\.run\(g, k\);/,"return "+relay+".run(g,k);"));
