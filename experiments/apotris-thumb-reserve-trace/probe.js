"use strict";
const a=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),
    Mod=require("node:module"),crypto=require("node:crypto");
const [base,rom,baselineRoute,baselineJava,out]=process.argv.slice(2).map(s=>path.resolve(s));
const exact="4691845d1b45608f162479b5e7d1eed56088dc7720d2591d74b274d5c103f83b";
a.equal(crypto.createHash("sha256").update(fs.readFileSync(rom)).digest("hex"),exact);
const ref=JSON.parse(fs.readFileSync(baselineRoute,"utf8")),target=134363761;
a.equal(ref.maxBlocks,12000);a.equal(ref.pending[0]?.target,target);
const original=new Set();
for(const f of fs.readdirSync(baselineJava))if(/^JavaBlock\d+\.java$/.test(f))
    for(const m of fs.readFileSync(path.join(baselineJava,f),"utf8").matchAll(/^case 0x([0-9a-f]+): f\d+\(g\);/mg))
        original.add(parseInt(m[1],16));
a.equal(original.size,12000);
const route=[...ref.entryRouteWithHints,{from:ref.source,to:target}];
const id=(f,t)=>f+":"+t;
const tracked=new Set(route.map(e=>id(e.from,e.to))),trace=new Map();
exports.edge=function(t){
    if(!tracked.has(id(t.from,t.to)))return;
    const key=id(t.from,t.to);
    if(!trace.has(key))trace.set(key,[]);
    trace.get(key).push(t);
};
exports.finish=function(q){
    const {blocks,visited,discarded,pendingDirectAtLimit,directFrontierAudit,erasedSlotScan}=q;
    const emitted=new Set(blocks.map(b=>b.key));
    a.equal(emitted.size,12000);
    const receipts=[...pendingDirectAtLimit.values()].filter(x=>x.target===target);
    const diff=(list,against)=>[...list].filter(k=>!against.has(k)).sort((a,b)=>a-b);
    const gained=diff(emitted,original),lost=diff(original,emitted);
    const slots=[...erasedSlotScan.sites.keys()];
    const seenSlots=new Set();
    for(const b of blocks)for(const line of b.lines){
        const m=/^\s*\/\* 0x([\da-f]+):/i.exec(line);
        if(m&&slots.includes(parseInt(m[1],16)))seenSlots.add(parseInt(m[1],16));
    }
    const report={scope:"phase A only; no Java emission, no game execution; comparator is historical e26f062 generated keys",
        referenceTarget:target,recognizedSlotReads:slots,emittedSlotReads:[...seenSlots],
        targetVisited:visited.has(target),targetDiscarded:discarded.has(target),targetEmitted:emitted.has(target),
        receipts,frontier:directFrontierAudit,gained,lost,
        route:route.map(e=>({...e,observed:trace.get(id(e.from,e.to))??[]}))};
    fs.writeFileSync(out,JSON.stringify(report,null,2)+"\n");
    console.log(JSON.stringify({gained:gained.length,lost:lost.length,selected:directFrontierAudit.selected.length,
        targetEmitted:report.targetEmitted,slotReads:seenSlots.size,pending:receipts.length}));
};
const cli=path.resolve(base,"tools/recompiler.js"),frontier=path.resolve(base,"tools/bounded-direct-frontier.js");
const old=Mod._extensions[".js"];
function replaceSingle(s,needle,value){a.equal(s.split(needle).length,2,needle);return s.replace(needle,value);}
Mod._extensions[".js"]=(m,f)=>{
    if(f===cli){
        const before='  drain(top,undefined,"entry-and-proven-roots");';
        const inject=`\n  require(${JSON.stringify(__filename)}).finish({
          blocks,visited,discarded,pendingDirectAtLimit,directFrontierAudit,erasedSlotScan
        });\n  process.exit(0);\n`;
        return m._compile(replaceSingle(fs.readFileSync(f,"utf8"),before,before+inject),f);
    }
    if(f===frontier){
        const before="        const lanes=local.map(e=>next.proved&&admitted?qualify(e,key,blocks[before]):-1);";
        const inject=`\n        if(admitted)for(let i=0;i<local.length;i++){
          const e=local[i],targetKey=keyAt(e.addr,e.thumb);
          if(${JSON.stringify([...tracked])}.includes(key+":"+targetKey)){
            require(${JSON.stringify(__filename)}).edge({from:key,to:targetKey,originTrusted:next.proved,
              lane:lanes[i],withTrustedOrigin:qualify(e,key,blocks[before]),site:e.auditDirect?.site??null,
              label:e.auditRoute?.kind??null,explicitThumbReturn:!!e.directThumbReturn,
              sequentialBlock:blocks[before].continuation?.addr===e.addr});
          }
        }\n`;
        return m._compile(replaceSingle(fs.readFileSync(f,"utf8"),before,before+inject),f);
    }
    return old(m,f);
};
process.argv=[process.execPath,cli,rom,"12000","--profile",path.join(base,"tools/profile-empty.json"),
    "--no-cartridge","--java-dir",path.join(path.dirname(out),"not-emitted-java"),
    "--audit",path.join(path.dirname(out),"not-emitted-audit.json"),
    "--reserve-direct-frontier","--reserve-direct-frontier-thumb"];
require(cli);
