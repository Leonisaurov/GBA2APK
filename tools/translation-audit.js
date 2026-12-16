"use strict";

// Java fallback dispatch in Game.swi. This records presence, not fidelity;
// a proven static lowering may handle a particular site independently.
const BIOS_FALLBACK=new Map(Object.entries({
    0:"SoftReset",1:"RegisterRamReset",2:"Halt",3:"Stop (keypad wake)",4:"IntrWait",5:"VBlankIntrWait",
    6:"Div",7:"DivArm",8:"Sqrt",9:"ArcTan",10:"ArcTan2",11:"CpuSet",12:"CpuFastSet",13:"BiosChecksum (stock HLE identity)",
    14:"BgAffineSet",15:"ObjAffineSet",16:"BitUnPack",17:"LZ77Wram",18:"LZ77Vram",19:"Huffman",
    20:"RleWram",21:"RleVram",22:"Diff8Wram",23:"Diff8Vram",24:"Diff16",25:"SoundBias (register endpoint)",31:"MidiKey2Freq (bounded template)"
}).map(([n,label])=>[Number(n),label]));

// Select bounded candidate anchors only from the already visited entry
// graph. This optional inventory returns aggregates, not addresses/opcodes or
// a plan; neither the report nor its ROM Buffer is passed to the emitter.
function literalFreeArmCrtInventory(rom,thumbSites){
    const ROM=0x08000000,installers=[],launchers=[];
    const scope="diagnostic only; no extra entries, runtime reachability or terminal R0 proof";
    const summary={scope,candidates:0,armInstructions:0,launcherWitnesses:0,
        admitted:0,truncated:false,obligations:{terminalR0NotProven:0}};
    const fits=(p,n)=>p>=0xc0&&p+n<=rom.length;
    const h=p=>rom.readUInt16LE(p);
    const isBL=p=>fits(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800;
    for(const address of thumbSites.keys()){
        const p=address-ROM;
        if(!fits(p,6))continue;
        const op=h(p);
        if(p<0x1000&&(op&0xff00)===0x4900&&fits(p,10)&&
            (h(p+2)&0xff00)===0x4a00&&(h(p+4)&0xff00)===0x4c00&&isBL(p+6)&&
            [2,4,6].every(n=>thumbSites.has(address+n)))installers.push(address);
        if((op&0xff00)===0x4b00){
            const prep=h(p+2),skip=(prep&0xf800)===0&&(prep&7)!==3?2:0,call=p+2+skip;
            if(!isBL(call)||!thumbSites.has(ROM+call)||(skip&&!thumbSites.has(address+2)))continue;
            const q=call+4+((h(call)<<21)>>9)+2*(h(call+2)&2047);
            if(fits(q,2)&&thumbSites.has(ROM+q)&&h(q)===0x4718)launchers.push(address);
        }
        if(installers.length>64||launchers.length>256)return {...summary,truncated:true};
    }
    const candidates=require("./crt-resource-audit")
        .diagnoseLiteralFreeArmWordBanks(rom,{installers,launchers});
    return {...summary,candidates:candidates.length,
        armInstructions:candidates.reduce((n,x)=>n+x.armInstructions,0),
        launcherWitnesses:candidates.reduce((n,x)=>n+x.witnesses.length,0),
        obligations:{terminalR0NotProven:candidates.length}};
}

module.exports=function translationAudit({entry,blocks,discarded,budget,pendingDirectAtLimit=new Map(),
    rejectedDecodeStarts=new Map(),diagnosticRom=null}){
    const code=new Map(blocks.map(b=>[b.key,b]));
    const seen=new Set(), stack=[entry];
    const missing=new Map(), missingRoutes=new Map(), indirect=[], external=[], unsupported=[];
    const instructions={arm:new Map(),thumb:new Map()};
    for(let i=0;i<stack.length;i++){
        const key=stack[i];
        if(seen.has(key))continue;
        seen.add(key);
        const block=code.get(key);
        if(!block){if(!missing.has(key))missing.set(key,{from:null,target:key,discarded:discarded.has(key)});continue;}
        // Relocation aliases in the recovered compiler carry the original
        // block's ROM edges. Do not represent those as relocated edges.
        if(block.aliasOf!==undefined){external.push({block:key,kind:"relocated-edges-not-audited"});continue;}
        const mode=key&1?"thumb":"arm";
        // Deduplicate block splits and compare modes separately: the same
        // address can be reached with a distinct instruction width.
        for(const line of block.lines??[]){
            const m=/^\s*\/\* 0x([0-9a-f]+):\s*(.*)$/i.exec(line);
            if(m){
                const prefix=mode==="arm"?/^([a-z]{0,2}):\s*/i.exec(m[2]):null,
                    text=prefix?m[2].slice(prefix[0].length):m[2];
                const name=/^[a-z][a-z0-9.]*/i.exec(text),cond=prefix?(prefix[1]||"al").toLowerCase():null;
                instructions[mode].set(parseInt(m[1],16),{name:name?name[0].toLowerCase():"other",cond});
            }
        }
        for(const successor of block.succs){
            const target=(successor.addr&~1)|Number(successor.thumb);
            if(!code.has(target)){
                const row=missing.get(target)??{from:key,target,discarded:discarded.has(target)};
                const site=successor.auditDirect?.site??null;
                const pending=site!==null?pendingDirectAtLimit.get(key+":"+site+":"+target):null;
                const kind=successor.auditRoute?.kind??(site===null?"candidate-or-untracked":"encoded-target");
                const reason=rejectedDecodeStarts.has(target)?"decoder-rejected":row.discarded?"discarded":
                    pending?"budget-truncated":"unclassified";
                const route={from:key,site,target,kind,condition:successor.auditRoute?.condition??null,reason};
                missingRoutes.set([key,site,target,kind].join(":"),route);
                if(rejectedDecodeStarts.has(target)){
                    row.reason="decoder-rejected";
                    row.site=rejectedDecodeStarts.get(target);
                    row.isa=target&1?"thumb":"arm";
                }else if(!row.discarded&&successor.auditDirect){
                    if(pending)Object.assign(row,pending,{reason:"budget-truncated"});
                }
                missing.set(target,row);
            }else if(!seen.has(target))stack.push(target);
        }
        if(block.auditExit)indirect.push({block:key,...block.auditExit});
        if(block.auditUnsupported!==null&&block.auditUnsupported!==undefined)
            unsupported.push({block:key,site:block.auditUnsupported});
        if(block.auditUndefinedTaken)
            unsupported.push({block:key,...block.auditUndefinedTaken,reason:"predicate-true-unsupported"});
        for(const target of block.auditExternal??[])external.push({block:key,...target});
    }
    const missingRows=[...missing.values()],budgetTruncated=missingRows.filter(r=>r.reason==="budget-truncated"),
        decodeRejected=missingRows.filter(r=>r.reason==="decoder-rejected");
    for(const r of decodeRejected)unsupported.push({block:r.target,site:r.site});
    const pending=[...pendingDirectAtLimit.values()].filter(p=>!code.has(p.target)&&!discarded.has(p.target)&&
        code.has(p.from)&&!rejectedDecodeStarts.has(p.target));
    const findings={missingStaticEdges:missing.size,
        budgetTruncatedDirectTargets:budgetTruncated.length,
        rejectedDecoderTargets:decodeRejected.length,
        unclassifiedMissingEdges:missing.size-budgetTruncated.length-decodeRejected.length,
        unresolvedIndirect:indirect.filter(x=>x.kind!=="return").length,
        indirectReturns:indirect.filter(x=>x.kind==="return").length,
        externalDirectEdges:external.length,unloweredSites:unsupported.length};
    const instructionModes={};
    for(const [mode,sites] of Object.entries(instructions)){
        const counts=new Map(),conditions=new Map();
        for(const {name,cond} of sites.values()){
            counts.set(name,(counts.get(name)??0)+1);
            if(cond!==null)conditions.set(cond,(conditions.get(cond)??0)+1);
        }
        instructionModes[mode]={uniqueSites:sites.size,byMnemonic:Object.fromEntries([...counts].sort()),
            ...(mode==="arm"?{byCondition:Object.fromEntries([...conditions].sort())}:{})};
    }
    // Inventory every emitted unresolved terminator, including callback-
    // rooted regions that entry-only traversal cannot see. Deduplicate
    // splits by instruction site and ISA, not by Java block address.
    const bySite=new Map(),predicatedArms=new Map(),wordLiterals=new Set(),linkEdges=new Map(),biosSites=new Map();
    for(const block of blocks){
        if(block.aliasOf!==undefined)continue;
        for(const address of block.auditLiteralReads??[])wordLiterals.add(address);
        for(const edge of block.auditThumbLinks??[])
            linkEdges.set(`${edge.producer}:${edge.suffix}:${edge.target}`,edge);
        for(const {site,service} of block.auditBiosCalls??[]){
            const isa=block.key&1?"thumb":"arm",id=isa+":"+site;
            const row=biosSites.get(id)??{site,service,isa,entryReachable:false};
            row.entryReachable||=seen.has(block.key);
            biosSites.set(id,row);
        }
        for(const edge of block.auditPredicatedArms??[]){
            const row=predicatedArms.get(edge.site)??{...edge,entryReachable:false};
            row.entryReachable||=seen.has(block.key);
            predicatedArms.set(edge.site,row);
        }
        const exit=block.auditExit;
        if(!exit||exit.kind==="return")continue;
        const mode=block.key&1?"thumb":"arm",id=mode+":"+exit.site;
        const item=bySite.get(id)??{site:exit.site,family:mode+"."+(exit.family??"other"),entryReachable:false,
            contexts:new Map(),stackShapes:new Map()};
        if(exit.targetContext){
            const {register,preceding}=exit.targetContext,key=register+":"+preceding;
            const old=item.contexts.get(key);
            item.contexts.set(key,{register,preceding,entryReachable:!!old?.entryReachable||seen.has(block.key)});
            const stack=exit.targetContext.stackTransfer;
            if(stack){
                const key=stack.shape+":"+stack.frameTail+":"+stack.selectionOffset+":"+stack.advanceBytes,
                    previous=item.stackShapes.get(key);
                item.stackShapes.set(key,{...stack,entryReachable:!!previous?.entryReachable||seen.has(block.key)});
            }
        }
        item.entryReachable||=seen.has(block.key);
        bySite.set(id,item);
    }
    // Report coexistence with a lowered word literal, not a reason to
    // discard code: direct evidence and a typed read can both be real.
    const overlapEntries=new Map();
    for(const b of blocks){
        const word=b.key&~3;
        if(b.aliasOf===undefined&&wordLiterals.has(word)){
            overlapEntries.set(b.key,{key:b.key,word,root:b.auditRoot??null,
                entryGraph:seen.has(b.key),encodedIncoming:false});
        }
    }
    if(overlapEntries.size)for(const b of blocks){
        if(b.aliasOf!==undefined)continue;
        for(const s of b.succs){
            if(!s.auditDirect||(s.auditRoute?.kind??"encoded-target")!=="encoded-target")continue;
            const key=(s.addr&~1)|Number(s.thumb),row=overlapEntries.get(key);
            if(row&&key!==b.key)row.encodedIncoming=true;
        }
    }
    const overlap=[...overlapEntries.values()];
    const predicated=[...predicatedArms.values()].sort((a,b)=>a.site-b.site),
        predicatedFamily=new Map();
    for(const x of predicated){
        const r=predicatedFamily.get(x.family)??{emittedSites:0,entryGraphSites:0,returnSites:0};
        r.emittedSites++;if(x.entryReachable)r.entryGraphSites++;if(x.kind==="return")r.returnSites++;
        predicatedFamily.set(x.family,r);
    }
    const familyCounts=new Map(),contextCounts=new Map(),stackShapeCounts=new Map(),stackShapeSamples=[];
    let contextualSites=0,stackSites=0;
    const bank=r=>r<4?"r0-r3":r<8?"r4-r7":r<13?"r8-r12":r===13?"sp":r===14?"lr":"pc";
    for(const x of bySite.values()){
        const row=familyCounts.get(x.family)??{emittedSites:0,entryReachableSites:0};
        row.emittedSites++;if(x.entryReachable)row.entryReachableSites++;
        familyCounts.set(x.family,row);
        if(x.contexts.size)contextualSites++;
        if(x.stackShapes.size)stackSites++;
        const shapeBySite=new Map();
        for(const row of x.stackShapes.values()){
            const shape=row.shape+"/"+row.frameTail;
            shapeBySite.set(shape,!!shapeBySite.get(shape)||row.entryReachable);
            if(stackShapeSamples.length<24)stackShapeSamples.push({site:x.site,...row});
        }
        for(const [shape,entry] of shapeBySite){
            const r=stackShapeCounts.get(shape)??{emittedSites:0,entryReachableSites:0};
            r.emittedSites++;if(entry)r.entryReachableSites++;
            stackShapeCounts.set(shape,r);
        }
        for(const {register,preceding,entryReachable} of x.contexts.values()){
            const k=x.family+"/"+bank(register)+"/"+preceding;
            const count=contextCounts.get(k)??{emittedSites:0,entryReachableSites:0};
            count.emittedSites++;if(entryReachable)count.entryReachableSites++;
            contextCounts.set(k,count);
        }
    }
    const suffixSites=[...bySite.values()].filter(x=>x.family==="thumb.bl-suffix"),
        provenSuffixes=new Set([...linkEdges.values()].map(x=>x.suffix));
    const literalOverlap=suffixSites.filter(x=>wordLiterals.has(x.site&~3));
    const biosByService={},outsideBiosTable={armSites:0,thumbSites:0,entryReachableSites:0};
    for(const x of biosSites.values()){
        const label=BIOS_FALLBACK.get(x.service),k=x.service;
        if(k>0x2a){
            outsideBiosTable[x.isa+"Sites"]++;
            if(x.entryReachable)outsideBiosTable.entryReachableSites++;
            continue;
        }
        const row=biosByService[k]??{javaFallback:label??null,armSites:0,thumbSites:0,entryReachableSites:0};
        row[x.isa+"Sites"]++;
        if(x.entryReachable)row.entryReachableSites++;
        biosByService[k]=row;
    }
    const routes=[...missingRoutes.values()],routesByKind={},routesByReason={};
    for(const r of routes){
        routesByKind[r.kind]=(routesByKind[r.kind]??0)+1;
        routesByReason[r.reason]=(routesByReason[r.reason]??0)+1;
    }
    return {
        version:1,scope:"entry and emitted static edges only; no runtime proof",
        entry,budget,budgetReached:blocks.filter(x=>x.aliasOf===undefined).length>=budget,
        translatedBlocks:blocks.length,reachableEmittedBlocks:[...seen].filter(k=>code.has(k)).length,
        completeGameProven:false,findings,
        ...(diagnosticRom?{literalFreeArmCrt:literalFreeArmCrtInventory(diagnosticRom,instructions.thumb)}:{}),
        coverage:{instructions:{scope:"unique emitted instruction addresses reached by the audited static graph",modes:instructionModes},
            directBudgetFrontier:{
                scope:"static successors pending at a recorded phase limit, including decoded targets and call continuations",
                emittedOrigins:pending.length,uniqueTargets:new Set(pending.map(x=>x.target)).size,
                entryGraphTargets:budgetTruncated.length,examples:pending.slice(0,24)
            },
            missingRoutes:{
                scope:"distinct missing static routes in the entry graph; a predicate or call continuation is not runtime evidence",
                routes:routes.length,byKind:routesByKind,byReason:routesByReason,examples:routes.slice(0,24)
            },
            literalEntryOverlaps:{
                scope:"emitted block entry shares a lowered word literal; neither excludes code nor proves execution",
                emittedEntries:overlap.length,
                pointerRootsOutsideEntryGraphWithoutEncodedIncoming:overlap.filter(r=>
                    r.root&&!r.entryGraph&&!r.encodedIncoming).length,
                examples:overlap.slice(0,24)
            },
            biosCalls:{
                scope:"unique emitted SWI sites; Java fallback presence is not runtime reachability or hardware fidelity",
                emittedSites:[...Object.values(biosByService)].reduce((n,r)=>n+r.armSites+r.thumbSites,0),
                byService:biosByService,outsideBiosTable,
                sitesWithoutJavaFallback:[...biosSites.values()].filter(x=>x.service<=0x2a&&!BIOS_FALLBACK.has(x.service))
                    .sort((a,b)=>Number(b.entryReachable)-Number(a.entryReachable)||a.site-b.site).slice(0,24)
            },
            indirectTransfers:{
                scope:"unresolved indirect terminators in emitted blocks; no claims about undecoded code, live coverage (conditional ARM writes counted separately)",
                emittedSites:bySite.size,byFamily:Object.fromEntries([...familyCounts].sort()),
                predicatedArm:{
                    scope:"emitted PC writes behind a predicate with no proved destination; fall-through is retained",
                    emittedSites:predicated.length,entryGraphSites:predicated.filter(x=>x.entryReachable).length,
                    byFamily:Object.fromEntries([...predicatedFamily].sort()),
                    examples:predicated.slice(0,24)
                },
                thumbRegisterContext:{
                    scope:"local context only, not value provenance; a split site can have more than one predecessor context",
                    sites:contextualSites,byContext:Object.fromEntries([...contextCounts].sort())
                },
                thumbStackTransferShapes:{
                    scope:"observed stack-load/BX syntax only; no saved-link provenance, no reclassification as returns",
                    sites:stackSites,byShape:Object.fromEntries([...stackShapeCounts].sort()),examples:stackShapeSamples
                },
                thumbLinkHalves:{
                    scope:"corroborated incoming paths and typed literal overlaps; neither excludes other callers",
                    suffixSites:suffixSites.length,
                    suffixSitesOverlappingWordLiteral:literalOverlap.length,
                    entryGraphSuffixSitesOverlappingWordLiteral:literalOverlap.filter(x=>x.entryReachable).length,
                    suffixSitesWithProvenIncomingLink:suffixSites.filter(x=>provenSuffixes.has(x.site)).length,
                    provenIncomingLinks:linkEdges.size,
                    examples:[...linkEdges.values()].slice(0,24)
                }
            }},
        examples:{missingStaticEdges:missingRows.slice(0,24),
            budgetTruncatedDirectTargets:budgetTruncated.slice(0,24),
            rejectedDecoderTargets:decodeRejected.slice(0,24),indirect:indirect.slice(0,24),
            externalDirectEdges:external.slice(0,24),unloweredSites:unsupported.slice(0,24)}
    };
};

module.exports.indirectFamily=function(thumb,op){
    if(thumb){
        if((op&0xf800)===0xf800)return "bl-suffix";
        if((op&0xff87)===0x4700)return "bx-register";
        if((op&0xff87)===0x4487)return "add-pc-register";
        if((op&0xff87)===0x4687)return "mov-pc-register";
        if((op&0xf8ff)===0xc800)return "ldm-empty-list-pc";
        if(op===0xbc00)return "pop-empty-list-pc";
        if((op&0xff00)===0xbd00)return "pop-pc";
    }else{
        if((op&0x0ffffff0)===0x012fff10)return "bx-register";
        if((op&0x0c10f000)===0x0410f000)return (op&0x0f7f0000)===0x051f0000?"ldr-pc-literal":"ldr-pc-memory";
        if((op&0x0e100000)===0x08100000)return "ldm-pc";
        if((op&0x0c00f000)===0x0000f000)return "alu-pc";
    }
    return "other";
};

// Label an observed adjacent instruction only when it writes the actual
// transfer register. This neither traces an alias nor claims dominance.
module.exports.thumbTargetContext=function(op,previous,previous2=null){
    const kind=op&0xff87;
    if(kind!==0x4700&&kind!==0x4687)return null;
    const register=(op>>>3)&15;
    let preceding=previous===null?"block-entry":"no-adjacent-writer";
    if(previous!==null){
        const h=previous,d=h&7,n=(h>>>8)&7,format=h&0xf800;
        if(format===0x4800&&n===register)preceding="pc-relative-load";
        else if((format===0x6800||format===0x7800||format===0x8800)&&d===register||
                (h&0xf000)===0x5000&&((h>>>9)&7)>=3&&d===register)preceding="memory-load";
        else if(format===0x9800&&n===register||(h&0xff00)===0xbc00&&register<8&&(h&(1<<register)))
            preceding="stack-load";
        else if(format===0xc800&&register<8&&(h&(1<<register)))preceding="multiple-load";
        else if((h&0xff00)===0x4600&&(d|((h>>>4)&8))===register||(h&0xffc0)===0&&d===register)
            preceding="register-move";
        else if((format===0x2000||format===0x3000||format===0x3800||format===0xa000)&&n===register||
                 format===0x1800&&d===register)preceding="immediate-or-arithmetic";
    }
    const context={register,preceding};
    if(kind===0x4700&&preceding==="stack-load"){
        const pop=(previous&0xff00)===0xbc00,mask=previous&255,selected=mask&((1<<register)-1),bits=x=>{
            let n=0;for(;x;x&=x-1)n++;return n;
        };
        // Frame-adjacent syntax is not data provenance: a stack slot
        // can hold a synthesized pointer, parameter or overwritten LR.
        const frameTail=previous2!==null&&(previous2&0xff0f)===0xbc00&&(previous2&0xf0)?
            "adjacent-nonvolatile-pop":previous2!==null&&(previous2&0xff80)===0xb000&&(previous2&127)?
            "adjacent-sp-release":"other";
        context.stackTransfer=pop?{shape:(mask&(mask-1))?"pop-multi-bx":"pop-single-bx",frameTail,
            selectionOffset:4*bits(selected),advanceBytes:4*bits(mask)}:
            {shape:"load-sp-bx",frameTail,selectionOffset:4*(previous&255),advanceBytes:0};
    }
    return context;
};

// Report explicitly planned byte lanes, not coverage inferred from zeros or
// adjacent words. Merge half-open ranges without allocating one entry per byte.
module.exports.crtByteCoverage=function(bytes,words,lanes=[]){
    if(!Number.isSafeInteger(bytes)||bytes<0)throw new Error("invalid CRT copy length");
    const ranges=[];
    const put=(from,width)=>{
        if(!Number.isSafeInteger(from)||from<0||from>bytes-width)
            throw new Error("CRT lane outside the planned copy");
        ranges.push([from,from+width]);
    };
    for(const from of words){if(from%4!==0)throw new Error("unaligned CRT word");put(from,4);}
    for(const [from] of lanes)put(from,1);
    ranges.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
    let bound=0,represented=0,unrepresentedRangeCount=0;
    const unrepresentedRangeExamples=[];
    const gap=(from,to)=>{
        if(from>=to)return;
        unrepresentedRangeCount++;
        if(unrepresentedRangeExamples.length<24)
            unrepresentedRangeExamples.push({offset:from,bytes:to-from});
    };
    for(const [from,to] of ranges){
        if(to<=bound)continue;
        gap(bound,from);
        represented+=to-Math.max(from,bound);
        bound=to;
    }
    gap(bound,bytes);
    return {representedByteLanes:represented,unrepresentedByteLanes:bytes-represented,
        unrepresentedRangeCount,unrepresentedRangeExamples};
};

// A narrow, diagnostic-only ARM startup candidate. Calls, loaded constants
// and loop opcodes are checked against built blocks and the input; the
// result is not evidence of data ownership and cannot authorize lowering.
module.exports.armPostPreWordCopies=function(rom,blocks){
    const BASE=0x08000000,limit=Math.min(rom.length,0x1000),rows=[],seen=new Set();
    const word=at=>rom.readUInt32LE(at),fits=(at,n)=>at>=0xc0&&at+n<=rom.length;
    const helper=[0xe3c22003,0xe2411004,0xe0802002,0xe1500002,0x012fff1e,
        0xe4903004,0xe5a13004,0xeafffffa];
    const literal=(at,reg)=>{
        if(!fits(at,4))return null;
        const op=word(at);
        if(((op&0xff7ff000)>>>0)!==((0xe51f0000|(reg<<12))>>>0))return null;
        const pc=at+8+(op&0x800000?1:-1)*(op&0xfff);
        return (pc&3)===0&&fits(pc,4)?{pc,value:word(pc)}:null;
    };
    const overlap=(from,bytes,start,end)=>bytes>0&&from<end&&start<from+bytes;
    for(const block of blocks){
        if((block.key&3)||block.aliasOf!==undefined||block.key<BASE+0xc0||block.key>=BASE+limit)continue;
        const sites=new Set((block.lines??[]).map(l=>/^\s*\/\* 0x([0-9a-f]+):/i.exec(l))
            .filter(Boolean).map(m=>parseInt(m[1],16)));
        for(const edge of block.succs??[]){
            const site=edge.auditDirect?.site,target=edge.addr-BASE,off=site-BASE;
            if(!edge.auditDirect||edge.auditDirect.from!==block.key||edge.thumb||off>=limit||(off&3)||!fits(off,4)||
                edge.auditRoute?.kind!=="encoded-target"||(target&3)||!fits(target,4*helper.length)||
                ![0,4,8,12].every(x=>sites.has(site-x)))continue;
            const bl=word(off);
            if(bl>>>24!==0xeb||target!==off+8+((bl<<8)>>6)||
                !helper.every((op,i)=>word(target+i*4)===op))continue;
            const tuple=[literal(off-12,0),literal(off-8,1),literal(off-4,2)];
            if(tuple.some(x=>!x||overlap(x.pc,4,off-12,off+4)||
                    overlap(x.pc,4,target,target+4*helper.length)))continue;
            const [source,destination,bytes]=tuple.map(x=>x.value);
            const src=source-BASE;
            if((source|destination|bytes)&3||src<0xc0||src+bytes>rom.length||
                ![[0x02000000,0x02040000],[0x03000000,0x03008000]].some(([lo,hi])=>
                    destination>=lo&&destination<hi&&destination+bytes<=hi)||
                overlap(src,bytes,off-12,off+4)||overlap(src,bytes,target,target+4*helper.length)||
                tuple.some(x=>overlap(src,bytes,x.pc,x.pc+4)))continue;
            if(seen.has(site))continue;
            seen.add(site);
            rows.push({callSite:site,helper:edge.addr,readSite:edge.addr+20,source,destination,bytes,
                ownership:"unproved",form:"arm-post-load-pre-store"});
            if(rows.length===32)return {rows,truncated:true};
        }
    }
    return {rows,truncated:false};
};
