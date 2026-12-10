"use strict";
const a=require("node:assert/strict"),fs=require("node:fs");
const [input,output]=process.argv.slice(2);
let src=fs.readFileSync(input,"utf8");
function insert(mark,code){
    a.equal(src.split(mark).length,2);
    src=src.replace(mark,code+"\n"+mark);
}
insert("// Fase B: sembrado conservador", `
const postObserve=process.argv.includes("--experiment-observe-post-phase");
const postReserve=process.argv.includes("--experiment-reserve-post-phase");
if((postObserve||postReserve)&&(!javaDir||!noCartridge||!auditPath||!profile||
   Object.keys(profile).some(k=>k!=="seeds"&&k!=="relocations")||
   !Array.isArray(profile.seeds)||profile.seeds.length||!Array.isArray(profile.relocations)||profile.relocations.length))
   throw Error("isolated post phase requires blank detached audit");
const postKeys=()=>blocks.map(b=>({key:b.key,body:b.lines,edges:b.succs}));
const phaseAReceipt=postObserve||postReserve?postKeys():null;
let postDecision=null;
if(postReserve){
    const references=require("./retained-preview-plan").references(rom);
    postDecision={references,outcome:blocks.length>=maxBlocks?"phase-a-full":"no-candidate",attempt:null,emitted:[]};
    if(blocks.length<maxBlocks&&references.length===1){
        const key=references[0].target;
        if((key&1)!==0&&!visited.has(key)&&!discarded.has(key)){
            const count=blocks.length,edges=[];
            postDecision.attempt=key;
            buildBlockTop(key&~1,true,edges,"isolated-post-phase");
            postDecision.emitted=blocks.slice(count).map(b=>b.key);
            // One leaf slot only; this fixture never claims newly discovered edges.
            if(edges.length||postDecision.emitted.length!==1||postDecision.emitted[0]!==key)
                throw Error("reservation did not produce exactly the expected leaf");
            postDecision.outcome="reserved";
        }else postDecision.outcome="already-seen-or-wrong-mode";
    }
}
`);
insert("    const aliases=blocks.filter(b=>b.aliasOf!==undefined);", `
    if(phaseAReceipt)summary.postPhaseExperiment={phaseA:phaseAReceipt,decision:postDecision,
       finalKeys:blocks.map(b=>b.key),authority:"none; experiment only"};
`);
fs.writeFileSync(output,src);
