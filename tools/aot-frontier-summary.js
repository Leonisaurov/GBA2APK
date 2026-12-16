"use strict";

const fs=require("node:fs");

function summarize(audit){
    const fail=label=>{throw new Error("Invalid AOT audit: "+label);};
    const count=(value,label)=>{
        if(!Number.isSafeInteger(value)||value<0)fail(label);
        return value;
    };
    if(!audit||audit.version!==1||audit.completeGameProven!==false)fail("version or scope");
    const f=audit.findings,c=audit.coverage;
    if(!f||!c||!c.missingRoutes||!c.indirectTransfers||!c.codeDomains)fail("coverage sections");
    const total=count(c.missingRoutes.routes,"missing route count");
    const byReason={};
    for(const reason of ["budget-truncated","decoder-rejected","discarded","unclassified"])
        byReason[reason]=count(c.missingRoutes.byReason?.[reason]??0,reason);
    if(Object.values(byReason).reduce((a,b)=>a+b,0)!==total)fail("missing route breakdown");
    const d=c.indirectTransfers;
    if(!d.byFamily||typeof d.byFamily!=="object"||Array.isArray(d.byFamily))fail("indirect families");
    const families=Object.entries(d.byFamily).map(([family,row])=>{
        if(!/^(arm|thumb)\.[a-z0-9-]+$/.test(family)||!row)fail("indirect family");
        const emitted=count(row.emittedSites,family),entryGraph=count(row.entryReachableSites,family);
        if(entryGraph>emitted)fail("entry count exceeds emitted count");
        return {family,emitted,entryGraph};
    }).sort((a,b)=>b.entryGraph-a.entryGraph||b.emitted-a.emitted||a.family.localeCompare(b.family));
    if(families.reduce((a,b)=>a+b.emitted,0)!==count(d.emittedSites,"emitted indirect count"))
        fail("indirect family total");
    const instructionCounts=c.codeDomains.cartridgeEntryGraph?.instructionSitesByMode;
    const rooted=audit.codeDiscovery?.rootedRomCfg;
    if(rooted&&(!["indeterminate","closed-within-model"].includes(rooted.status)||rooted.admission!==false))
        fail("rooted CFG scope");
    let rootedControlFlow=null;
    if(rooted){
        rootedControlFlow={status:rooted.status,
            unresolved:count(rooted.unresolved,"rooted frontier"),
            analysisStop:rooted.reason??null,
            byReason:null};
        if(rootedControlFlow.analysisStop!==null&&
            !/^[a-z][a-z0-9-]*$/.test(rootedControlFlow.analysisStop))fail("rooted stop reason");
        const raw=rooted.unresolvedByReason;
        if(raw!==undefined){
            if(!raw||typeof raw!=="object"||Array.isArray(raw))fail("rooted reason inventory");
            let observed=0;
            rootedControlFlow.byReason=Object.fromEntries(Object.entries(raw).sort(([a],[b])=>a.localeCompare(b)).map(([reason,row])=>{
                if(!/^[a-z][a-z0-9-]*$/.test(reason)||!row)fail("rooted frontier reason");
                const arm=count(row.arm,reason+" ARM"),thumb=count(row.thumb,reason+" Thumb");
                if(!arm&&!thumb)fail("empty rooted reason");
                observed+=arm+thumb;
                return [reason,{arm,thumb}];
            }));
            if(observed!==rootedControlFlow.unresolved)fail("rooted reason breakdown");
        }
    }
    const schedule=audit.boundedDirectFrontier;
    let reservedScheduling=null;
    if(schedule!==undefined){
        if(!schedule||typeof schedule!=="object")fail("bounded scheduler shape");
        if(schedule.status==="no-reservable-capacity")
            reservedScheduling={status:"no-reservable-capacity"};
        else {
            const quota=count(schedule.reservedAttempts,"reservation quota"),
                initial=count(schedule.initialBlocks,"phase initial blocks"),
                used=count(schedule.usedBlocks,"phase used blocks"),
                limit=count(schedule.limit,"phase limit");
            if(initial>used||used>limit||quota>limit-initial)fail("bounded scheduler limit");
            if(!Array.isArray(schedule.selected)||schedule.selected.length>quota||
                    !Array.isArray(schedule.pendingCertifiedSampleAtLimit)||
                    schedule.pendingCertifiedSampleAtLimit.length>32)
                fail("bounded scheduler samples");
            const key=v=>Number.isInteger(v)&&v>=0&&v<=0xffffffff;
            const pending=schedule.pendingCertifiedSampleAtLimit;
            if(!pending.every(key)||new Set(pending).size!==pending.length||
                    (pending.length&&used!==limit))fail("bounded pending sample");
            const byKind=new Map();
            for(const row of schedule.selected){
                if(!row||typeof row.admitted!=="boolean"||typeof row.kind!=="string"||
                    !/^[a-z][a-z0-9-]{0,63}$/.test(row.kind)||
                    ![row.key,row.from,row.site].every(key))fail("bounded scheduler receipt");
                const tally=byKind.get(row.kind)??{attempts:0,admitted:0};
                tally.attempts++;
                if(row.admitted)tally.admitted++;
                byKind.set(row.kind,tally);
            }
            if([...byKind.values()].reduce((n,row)=>n+row.admitted,0)>used-initial)
                fail("bounded admissions exceed phase additions");
            reservedScheduling={status:"ran",quota,initialBlocks:initial,usedBlocks:used,limit,
                promotedAttempts:schedule.selected.length,
                byKind:Object.fromEntries([...byKind.entries()].sort(([a],[b])=>a.localeCompare(b))),
                sampledPending:pending.length,displacements:null};
        }
    }
    return {
        scope:"Static AOT frontiers only; counts are not runtime coverage and categories may overlap",
        emittedBlocks:count(audit.translatedBlocks,"block count"),
        entryGraphInstructionSites:{
            arm:count(instructionCounts?.arm,"ARM sites"),thumb:count(instructionCounts?.thumb,"Thumb sites")
        },
        directMissingRoutes:{total,byReason},
        indirectFamilies:families,
        conventionalReturnSites:count(f.indirectReturns,"return count"),
        ordinaryUnloweredSites:count(f.unloweredSites,"unlowered sites"),
        installedRamStaticCandidatesMissing:count(c.codeDomains.installedBanks?.missingStaticCandidates,"RAM static candidates"),
        rootedControlFlow,
        reservedScheduling,
        certifiesCompatibility:false
    };
}
if(require.main===module){
    try{
        const argv=process.argv.slice(2);
        if(argv.length!==1)throw Error("usage: node tools/aot-frontier-summary.js AUDIT.json");
        const audit=JSON.parse(fs.readFileSync(argv[0],"utf8"));
        process.stdout.write(JSON.stringify(summarize(audit),null,2)+"\n");
    }catch(e){
        console.error(e.message);
        process.exitCode=2;
    }
}
module.exports={summarize};
