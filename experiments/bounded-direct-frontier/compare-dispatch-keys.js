"use strict";
const a=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const [beforeDir,beforeAudit,afterDir,afterAudit]=process.argv.slice(2);
function audit(file){return JSON.parse(fs.readFileSync(file,"utf8"));}
function keys(dir){
    const found=new Set();
    for(const name of fs.readdirSync(dir)){
        if(!/^JavaBlock\d+\.java$/.test(name))continue;
        const text=fs.readFileSync(path.join(dir,name),"utf8");
        for(const m of text.matchAll(/^case 0x([0-9a-f]+): f\d+\(g\);/mg))
            found.add(parseInt(m[1],16));
    }
    a.ok(found.size>0,"no emitted dispatcher keys");
    return found;
}
const oldAudit=audit(beforeAudit),newAudit=audit(afterAudit);
a.equal(oldAudit.budget,newAudit.budget);
a.deepEqual(oldAudit.entry,newAudit.entry);
a.ok(!oldAudit.boundedDirectFrontier&&newAudit.boundedDirectFrontier,
    "expected baseline OFF followed by experiment ON");
const old=keys(beforeDir),next=keys(afterDir);
const difference=(a,b)=>[...a].filter(k=>!b.has(k)).sort((x,y)=>x-y)
    .map(k=>({key:"0x"+k.toString(16),isa:k&1?"thumb":"arm"}));
console.log(JSON.stringify({scope:"actual emitted dispatch-key set difference; caller must guarantee same ROM and all other options",
    budget:oldAudit.budget,before:old.size,after:next.size,gained:difference(next,old),
    displaced:difference(old,next)},null,2));
