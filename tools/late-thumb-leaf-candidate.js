"use strict";

// Opt-in pre-emission preparation only. Authority must be independently
// produced by an analysis with complete relevant negative evidence; this
// helper never derives a root or makes the candidate executable by itself.
const {createHash}=require("node:crypto");
const {inspect}=require("./thumb-bl-continuation-witness.js");
const {disasmThumb,translateThumb}=require("./arm.js");
const {lower}=require("./java_backend.js");
const {compareAdditiveJavaRetention}=require("./check-additive-java-retention.js");
const {readDetachedDispatch}=require("./check-detached-dispatch-delta.js");
const B=0x08000000, HEADER=B+0xc0, END=B+0x02000000, LIMIT=65536, SPANS=262144, EVENTS=1048576;
const stamp=/^\s*\/\* 0x([0-9a-f]+):/i;
const digest=x=>createHash("sha256").update(x).digest("hex");
const issued=new WeakSet();
const refuse=reason=>({status:"indeterminate",reason,admission:false});
const hashBlock=block=>digest("\n"+block.lines.map(line=>lower(line,block.key)).join("\n"));

function prepare(rom,{blocks,source,successor,site,authority,erasedTail=rom?.length,allowance}={}){
    if(!Array.isArray(blocks)||!blocks.length||blocks.length>LIMIT||allowance!==1||
        !authority||authority.blocks!==blocks||authority.source!==source||
        authority.rootWitness!=="independent-complete"||authority.protectedEvidence!=="independent-complete"||
        !Array.isArray(authority.protectedSpans)||!authority.protectedSpans.length||
        authority.protectedSpans.length>SPANS)return refuse("authority");
    const inv=new Map();
    for(const b of blocks){
        if(!b||!Number.isSafeInteger(b.key)||b.key<0||b.key>0xffffffff||inv.has(b.key)||
            !Array.isArray(b.lines)||!Array.isArray(b.succs))return refuse("inventory");
        inv.set(b.key,b);
    }
    const proof=inspect(rom,{source,successor,site,inventory:inv,erasedTail});
    if(proof.status!=="potential"||proof.reason!=="callee-not-admitted"||inv.has(proof.target))
        return refuse("not-missing-exact-bl-target");
    const target=proof.target&~1, resume=inv.get(proof.resume);
    if(!resume||resume.aliasOf!==undefined||resume.auditRoot==="pointer-scan"||
        resume.auditUnsupported===(proof.resume&~1)||
        !resume.lines.some(line=>typeof line==="string"&&parseInt(stamp.exec(line)?.[1],16)===(proof.resume&~1)))
        return refuse("not-retained-continuation");
    const op=rom.readUInt16LE(target-B);
    if(op!==0x4770)return refuse("not-singleton-bx-lr");
    const intersects=(start,end)=>start<target+2&&end>target;
    for(const span of authority.protectedSpans){
        if(!span||!Number.isSafeInteger(span.start)||!Number.isSafeInteger(span.end)||
            span.start<B||span.end>END||span.start>=span.end)return refuse("protected-span");
        if(intersects(span.start,span.end))return refuse("protected-overlap");
    }
    const candidateEdges=source.succs.filter(e=>e.auditDirect?.site===site);
    if(candidateEdges.length!==1)return refuse("not-missing-exact-bl-target");
    let observed=0;
    for(const b of blocks){
        const width=b.key&1?2:4;
        // Both ends of a stock alias can own competing physical bytes;
        // the modes (and therefore widths) need not be the same.
        for(const key of [b.key,...(b.aliasOf===undefined?[]:[b.aliasOf])]){
            if(!Number.isSafeInteger(key)||key<0||key>0xffffffff)return refuse("inventory");
            const pc=(key&~1)>>>0;
            if(intersects(pc,pc+(key&1?2:4)))return refuse("decoded-overlap");
        }
        for(const text of b.lines){
            if(++observed>EVENTS)return refuse("inventory-budget");
            if(typeof text!=="string")return refuse("inventory");
            const m=stamp.exec(text);if(!m)continue;
            const p=parseInt(m[1],16);
            // Existing stamps may be non-ROM for relifted code. Their
            // physical ROM origin, when present, remains a conflict.
            if(p<HEADER||p>=END)continue;
            if(p%width||p+width>B+rom.length)return refuse("inventory");
            const bytes=width===2&&(rom.readUInt16LE(p-B)&0xf800)===0xf000?4:width;
            if(intersects(p,p+bytes))return refuse("decoded-overlap");
        }
        for(const e of b.succs){
            if(++observed>EVENTS)return refuse("inventory-budget");
            if(!e||!Number.isSafeInteger(e.addr)||typeof e.thumb!=="boolean")return refuse("inventory");
            if(e!==candidateEdges[0]&&intersects(e.addr,e.addr+(e.thumb?2:4)))return refuse("competing-ingress");
        }
    }
    const lines=Object.freeze([`  /* 0x${target.toString(16)}: ${disasmThumb(op,target,null)} */`,
        "  "+translateThumb(op,target,null).replace(/goto gba_dispatch;/g,"return;")]);
    const empty=Object.freeze([]);
    const block=Object.freeze({key:proof.target,lines,ninstr:1,succs:empty,continuation:null,
        auditExit:Object.freeze({site:target,kind:"return",family:"bx-register"}),auditUnsupported:null,
        auditExternal:empty,auditLiteralReads:empty,auditThumbLinks:empty,auditBiosCalls:empty,auditPredicatedArms:empty,
        auditRoot:"late-singleton-thumb-bl-leaf"});
    inv.set(block.key,block);
    const closed=inspect(rom,{source,successor,site,inventory:inv,erasedTail});
    if(closed.status!=="closed-return"||closed.returnRegister!==14||closed.returnSite!==target)
        return refuse("return-disagreement");
    const plan=Object.freeze({status:"prepared",admission:false,key:block.key,block,
        expected:Object.freeze({body:hashBlock(block),cycles:1}),romHash:digest(rom)});
    issued.add(plan);
    return plan;
}

// A caller must stage its separately emitted candidate directory (ordinary
// detached static-cycle form). Verify both exact preservation and exact
// contents of the one new key; preparation alone is not approval.
function verify(plan,baseline,candidate){
    if(!issued.has(plan))return refuse("candidate-identity");
    try{
        const delta=compareAdditiveJavaRetention(baseline,candidate),n=readDetachedDispatch(candidate,false,true);
        const desired="0x"+plan.key.toString(16).padStart(8,"0"),actual=n.exact.get(plan.key);
        if(!delta.additive||delta.added.length!==1||delta.added[0]!==desired||
            n.hash!==plan.romHash||actual?.cycles!==plan.expected.cycles||actual?.body!==plan.expected.body)
            return refuse("nonadditive-or-unexpected-output");
        return {status:"verified-exact-addition",admission:false,key:plan.key,delta};
    }catch{return refuse("unsupported-output");}
}
module.exports={prepare,verify};
