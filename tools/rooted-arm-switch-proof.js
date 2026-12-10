"use strict";

// Narrow proof stage for an authoritative early-decoder transcript. It is
// not an alternative decoder and never scans raw words as candidate roots.
const ROM=0x08000000,LIMIT=64,MAX_EDGES=100000;
const ARM_LOAD_MASK=0xfff00070;
function norm(key){return key&~1;}
function seqArm(word){
    const cond=word>>>28,rd=(word>>>12)&15;
    if(cond===15)return false;
    if((word&0x0e000000)===0x0a000000)return cond!==14&&!(word&0x01000000); // conditional B fallthrough
    if(((word&0xfff0f000)>>>0)===0xe3500000)return true; // CMP immediate (guard)
    if(rd>=13)return false;
    return (word&0x0fff0000)===0x03a00000|| // MOV
        (word&0x0fff0000)===0x03b00000||  // MOVS
        (word&0x0fe00000)===0x02400000|| // SUB immediate, normalizer or ADR
        (word&0x0fe00000)===0x02800000|| // ADD immediate, including ADR
        ((word&0xff7f0000)>>>0)===0xe51f0000|| // LDR literal to GPR
        ((word&ARM_LOAD_MASK)>>>0)===0xe7d00000; // bounded LDRB to GPR
}
function validate(rom,edge,sites){
    const {from,to,kind}=edge,addr=norm(from),at=addr-ROM;
    if(!sites.has(from)||!sites.has(to))return false;
    if(from&1){
        const op=rom.readUInt16LE(at);
        if(kind==="thumb-bx-pc")return op===0x4778&&to===((addr+4)&~3);
        // No Thumb returns or register branches are proof edges here.
        if(kind==="branch"){
            if((op&0xf800)===0xe000)return to===((addr+4+((op<<21)>>20))|1);
            if((op&0xf000)===0xd000&&((op>>>8)&15)<14)
                return to===((addr+4+((op<<24)>>23))|1);
            return false;
        }
        return kind==="sequential"&&to===(from+2)&&((op&0xf800)===0x2000||op===0x46c0||
            (op&0xf000)===0xd000&&((op>>>8)&15)<14);
    }
    const op=rom.readUInt32LE(at),cond=op>>>28;
    if(kind==="sequential")return to===from+4&&seqArm(op);
    if(kind==="branch")return cond!==15&&(op&0x0e000000)===0x0a000000&&to===addr+8+((op<<8)>>6);
    return false;
}
exports.prove=function prove(rom,{entry,sites,edges,declaredEntries=[],pending=[],phase}={},inspectAt,recordRooted){
    const none=reason=>({status:reason,admitted:[],blocked:[],unresolved:[],defaultReady:false});
    if(phase!=="closed-decoder-transcript")return none("uncertain-decoder-scope");
    if(typeof inspectAt!=="function"||!Array.isArray(declaredEntries)||!Array.isArray(pending))
        return none("invalid-proof-input");
    if(!Array.isArray(sites)||!Array.isArray(edges)||sites.length>MAX_EDGES||edges.length>MAX_EDGES)
        return none("transcript-limit");
    const byKey=new Map(),out=new Map(),incoming=new Map();
    for(const s of sites){
        const key=s.key,addr=norm(key),width=key&1?2:4,off=addr-ROM;
        if(!Number.isInteger(key)||(addr&(width-1))||off<0xc0||off+width>rom.length||
            byKey.has(key)||!["rooted","speculative","declared"].includes(s.origin))return none("invalid-decoder-receipt");
        const raw=width===2?rom.readUInt16LE(off):rom.readUInt32LE(off);
        if(raw!==s.op)return none("inconsistent-decoder-receipt");
        byKey.set(key,s);
    }
    const deniedPending=new Set(pending);
    if(byKey.get(entry)?.origin!=="rooted"||deniedPending.has(entry))return none("unproved-entry");
    for(const e of edges){
        if(!validate(rom,e,byKey))return none("unverified-edge-receipt");
        if(!out.has(e.from))out.set(e.from,[]);
        out.get(e.from).push(e);
        if(!incoming.has(e.to))incoming.set(e.to,[]);
        incoming.get(e.to).push(e);
    }
    const queue=[entry],visited=new Set();
    for(let i=0;i<queue.length;i++){
        const k=queue[i];
        if(visited.has(k)||deniedPending.has(k)||byKey.get(k)?.origin!=="rooted")continue;
        visited.add(k);
        for(const e of out.get(k)||[])if(!visited.has(e.to))queue.push(e.to);
    }
    if(recordRooted)recordRooted(visited);
    const unresolved=[...visited].filter(k=>byKey.get(k).unresolved===true);
    const admitted=[],blocked=[];
    for(const site of visited){
        if(site&1)continue;
        const mask=(byKey.get(site).op&ARM_LOAD_MASK)>>>0;
        if(mask!==0xe7d00000&&mask!==0xe7900000)continue;
        const p=inspectAt(rom,site-ROM);
        if(!p)continue;
        if(admitted.length+blocked.length>=LIMIT)return none("rooted-plan-cap");
        const issue=reason=>blocked.push({site,reason});
        if(p.site!==site||p.start>=p.site||p.transfer>site+4||p.transfer<site||
            ((p.start|p.transfer)&3)||site-p.start>32||!Array.isArray(p.targets)||
            p.targets.length<2||p.targets.length>64){
            issue("inconsistent-plan");continue;
        }
        const interior=t=>t>p.start&&t<=p.transfer;
        if(declaredEntries.some(t=>interior(norm(t)))){
            issue("declared-interior");continue;
        }
        let reason=null,guardReceipt=false;
        for(let k=p.start;k<=p.transfer;k+=4){
            if(!visited.has(k)){reason="unrooted-corridor";break;}
            if(byKey.has(k|1)||byKey.has((k+2)|1)){reason="mixed-isa-overlap";break;}
            if(k>p.start&&(incoming.get(k)||[]).some(e=>
                e.from!==k-4||e.kind!=="sequential")){
                reason="alternate-interior-edge";break;
            }
            const list=out.get(k)||[];
            if(k<p.transfer&&!list.some(e=>e.kind==="sequential"&&e.to===k+4)){reason="unproved-fallthrough";break;}
            const op=byKey.get(k).op;
            if((op>>>24)===0x8a&&list.some(e=>e.kind==="branch"&&(e.to<p.start||e.to>p.transfer))&&
                list.some(e=>e.kind==="sequential"&&e.to===k+4))guardReceipt=true;
        }
        if(reason){issue(reason);continue;}
        if(!guardReceipt){issue("unproved-unsigned-branch");continue;}
        if(p.targets.some(k=>deniedPending.has(k))){issue("budget-truncated-target");continue;}
        if(p.targets.some(k=>(k&3)||!visited.has(k))){issue("target-not-rooted");continue;}
        admitted.push({site,kind:p.byte?"relative-byte":"absolute-word",targets:p.targets.slice(),
            conditionalUnknownsRemain:true});
    }
    return {status:"proof-only",admitted,blocked,unresolved,defaultReady:false};
};

// Diagnostic only: no target is added to the rooted graph or compiler queue.
function signedWordRelativeDiagnostics(rom,sites,rooted,edges,receipts,emitPlans){
    const sequential=new Set(edges.filter(e=>e.kind==="sequential").map(e=>e.from));
    const rawSequential=new Set(receipts.filter(e=>e.kind==="sequential").map(e=>e.from));
    const guardExits=new Map(edges.filter(e=>e.kind==="branch").map(e=>[e.from,e.to]));
    const out=[];
    for(const site of rooted){
        if(out.length>=LIMIT)break;
        const word=sites.get(site)?.op;
        if(((word&ARM_LOAD_MASK)>>>0)!==0xe7900000)continue;
        const base=(word>>>16)&15,dst=(word>>>12)&15,index=word&15;
        if(Math.max(base,dst,index)>12||base===dst||base===index||
            word!==(0xe7900100|(base<<16)|(dst<<12)|index)>>>0)continue;
        const transfer=site+4;
        const optionalMov=sites.get(site-4)?.op;
        const hasMov=(optionalMov>>>16)===0xe3a0;
        if(!hasMov&&!emitPlans)continue;
        const start=site-(hasMov?16:12);
        const add=sites.get(transfer);
        if(add?.origin!=="rooted"||!rawSequential.has(site)||
            add.op!==(0xe080f000|(base<<16)|dst)>>>0)continue;
        if([start,start+4,start+8,...(hasMov?[start+12]:[])].some(k=>!rooted.has(k)||!sequential.has(k)))continue;
        const cmp=sites.get(start).op,adr=sites.get(start+8).op,mov=sites.get(start+12).op;
        const guard=sites.get(start+4).op,guardTarget=guardExits.get(start+4);
        if((cmp&0xffffff00)>>>0!==(0xe3500000|(index<<16))>>>0||
            guard>>>24!==0x8a||guardTarget===undefined||
            (adr&0xfffff000)>>>0!==(0xe28f0000|(base<<12))>>>0||
            hasMov&&(mov&0xffff0000)>>>0!==0xe3a00000)continue;
        const movDst=hasMov?(mov>>>12)&15:-1,count=(cmp&255)+1;
        if(movDst>=13||movDst===base||movDst===index||count<2||count>LIMIT)continue;
        const rotation=2*((adr>>>8)&15),imm=adr&255;
        const table=start+16+((imm>>>rotation)|(imm<<(32-rotation)));
        const end=table+4*count;
        if(table!==transfer+4||end-ROM>rom.length||guardTarget>=start&&guardTarget<end)continue;
        if([start,start+4,start+8,start+12,site,transfer].some(k=>sites.has(k|1)||sites.has((k+2)|1)))continue;
        const destinations=[],entries=[];
        for(let slot=table;slot<end;slot+=4){
            // No wrapping or alignment repair in this diagnostic. The
            // narrowing is conservative for a local ARM-only relative table.
            const displacement=rom.readInt32LE(slot-ROM),target=table+displacement;
            if((displacement&3)||target<ROM+0xc0||target+4>ROM+rom.length||
                target>=start&&target<end||emitPlans&&(sites.has(target|1)||sites.has((target+2)|1))){destinations.length=0;break;}
            destinations.push(target); entries.push(displacement);
        }
        if(destinations.length===count)out.push({site,transfer,table,entries:count,
            kind:"signed-relative-word",reason:"recognized-without-case-proof",
            ...(emitPlans?{plan:{site,transfer,table,start,entries,targets:destinations,baseReg:base,rd:dst,index,
                scale:2,signedWord:true}}:{})});
    }
    return out;
}

// Test an exact table-owned case as an isolated proof transaction. The
// preexisting emitted block is an availability check, not authorization:
// this worklist rechecks every unrooted opcode and all of its successors.
// No candidate decode changes the ordinary compiler's rows or seed list.
const CASE_LIMIT=48,ALL_CASE_LIMIT=384;
function tentativeCaseClosure(rom,p,sites,dispatchKeys,rooted,quota,allowMissing){
    const branchEdges=[],unknown=[],visited=new Map(),queue=[],missing=new Set(),missingNodes=[];
    const record=(closed,reason)=>({closed,reason,branchEdges,unknown,decoded:visited.size,
        nodes:visited,missing:[...missing],missingNodes});
    const stop=reason=>record(false,reason);
    const tableEnd=p.table+((p.targets.length-1)<<p.scale)+(p.byte?1:4);
    for(const t of p.targets){
        if(!dispatchKeys.has(t)){
            if(!allowMissing||rooted.has(t))return stop("case-not-emitted");
            missing.add(t);
        }
        queue.push(t);
    }
    for(let i=0;i<queue.length;i++){
        const at=queue[i];
        if(visited.has(at)||rooted.has(at))continue;
        const off=at-ROM,row=sites.get(at);
        if((at&3)||off<0xc0||off+4>rom.length||(at>=p.table&&at<tableEnd)||
            (!row&&!allowMissing)||sites.has(at|1)||sites.has((at+2)|1))return stop("unknown-case-decode");
        if(visited.size>=CASE_LIMIT||quota.remaining<=0)return stop("case-budget");
        quota.remaining--;
        const word=rom.readUInt32LE(off),cond=word>>>28;
        visited.set(at,word);
        if(row&&word!==row.op)return stop("unknown-case-decode");
        if(!row)missingNodes.push(at);
        if(cond!==15&&(word&0x0f000000)===0x0a000000){ // B only, not BL/return
            const target=at+8+((word<<8)>>6);
            branchEdges.push({source:at,target});
            // Even a declined case can reveal an adverse known edge.
            if(target>p.start&&target<=p.transfer)return stop("case-interior-edge");
            if(!dispatchKeys.has(target)){
                if(!allowMissing||rooted.has(target))return stop("case-successor-not-emitted");
                missing.add(target);
            }
            queue.push(target);
            if(cond!==14)queue.push(at+4);
        }else if(cond!==15&&(word&0x0ff00000)===0x03a00000&&((word>>>12)&15)<13){
            queue.push(at+4); // MOV immediate to an ordinary register
        }else{
            unknown.push(at);
            return stop("unsupported-case-transfer-or-instruction");
        }
    }
    return record(true,null);
}

// The ordinary compiler supplies actual emitted lines and early-root
// provenance. Unrecognized flow cannot confer authority; known but
// unsupported mode-crossing entries can only veto a plan.
exports.apply=function(rom,options,inspectAt,guard){
    const {entry,blocks,budget,profile,adverse,plans,installMissing,stagedSignedArmWords}=options;
    const unavailable=reason=>({status:reason,admitted:[],blocked:[],unresolved:[],defaultReady:false});
    if(!profile||Object.keys(profile).some(k=>k!=="seeds"&&k!=="relocations")||
        profile.seeds.length||profile.relocations.length)return unavailable("uncertain-profile-ownership");
    if(blocks.length>=budget)return unavailable("decoder-budget");
    if(blocks.length>MAX_EDGES||adverse.length>MAX_EDGES)return unavailable("transcript-limit");
    const sites=new Map(),emittedKeys=new Set(),dispatchKeys=new Set(),edges=[],edgeCandidates=[],reads=new Map();
    let edgeLimit=false;
    const add=(from,to,kind)=>{
        if(edgeCandidates.length>=MAX_EDGES){edgeLimit=true;return;}
        edgeCandidates.push({from,to,kind});
    };
    for(const b of blocks){
        if(b.aliasOf!==undefined||b.rootedSwitchRoot===undefined)continue;
        if(b.rootedSwitchRoot)emittedKeys.add(b.key);
        dispatchKeys.add(b.key);
        const thumb=b.key&1,width=thumb?2:4;
        let previous=null;
        for(const line of b.lines){
            const match=/^\s*\/\* 0x([0-9a-f]+):/i.exec(line);
            if(!match)continue;
            const key=parseInt(match[1],16)|thumb,off=(key&~1)-ROM;
            if(off<0xc0||off+width>rom.length)continue;
            if(!sites.has(key)){
                if(sites.size>=MAX_EDGES)return unavailable("transcript-limit");
                sites.set(key,{key,op:thumb?rom.readUInt16LE(off):rom.readUInt32LE(off),
                    origin:b.rootedSwitchRoot?"rooted":"speculative",
                    unresolved:b.auditExit?.site===(key&~1)});
            }
            if(previous!==null&&b.rootedSwitchRoot&&key===previous+width)
                add(previous,key,"sequential");
            previous=key;
        }
        if(previous!==null&&b.rootedSwitchRoot&&b.continuation?.addr===(previous&~1)+width)
            add(previous,previous+width,"sequential");
        for(const e of b.succs)if(e.rootedSwitchWitness!==undefined)
            add(e.rootedSwitchWitness,(e.addr&~1)|Number(e.thumb),"branch");
        for(const x of b.rootedSwitchReads||[]){
            if(!reads.has(x.site))reads.set(x.site,[]);
            reads.get(x.site).push({b,...x});
        }
        if(edgeLimit)return unavailable("transcript-limit");
    }
    for(const e of edgeCandidates)if(validate(rom,e,sites))edges.push(e);
    const candidates=new Map();
    let rooted=new Set();
    const trustedEdges=edges.filter(e=>sites.get(e.from).origin==="rooted");
    const result=exports.prove(rom,{entry,sites:[...sites.values()],edges:trustedEdges,phase:"closed-decoder-transcript"},
        (view,offset)=>{const p=inspectAt(view,offset);if(p)candidates.set(p.site,p);return p;},
        keys=>{rooted=keys;});
    const signed=signedWordRelativeDiagnostics(rom,sites,rooted,edges,edgeCandidates,stagedSignedArmWords);
    if(stagedSignedArmWords){
        for(const row of signed){
            const p=row.plan;
            if(result.admitted.length+result.blocked.length>=LIMIT)break;
            if(candidates.has(p.site))continue;
            candidates.set(p.site,p);
            result.blocked.push({site:p.site,reason:"target-not-rooted"});
        }
    }
    const tentative=new Map(),lateVeto=[],tableVeto=[],quota={remaining:ALL_CASE_LIMIT};
    const initiallyAdmitted=result.admitted.slice();
    // A real local table owned by its proved load may also enter another
    // plan's interior. Preserve that adverse evidence without rooting it.
    for(const row of [...result.admitted,...result.blocked.filter(x=>x.reason==="target-not-rooted")]){
        for(const target of candidates.get(row.site).targets)tableVeto.push(target);
    }
    // Freeze a fixed point of bounded case-edge receipts before lowering
    // anything. Refused candidates can veto, never authorize, another route.
    for(const row of result.blocked){
        if(row.reason!=="target-not-rooted")continue;
        const p=candidates.get(row.site),trial=tentativeCaseClosure(rom,p,sites,dispatchKeys,rooted,quota,
            Boolean((p.byte||p.signedWord)&&installMissing));
        tentative.set(row.site,trial);
        lateVeto.push(...trial.branchEdges);
        if(trial.closed){
            initiallyAdmitted.push({site:p.site,kind:p.signedWord?"signed-relative-word":p.byte?"relative-byte":"absolute-word",
                targets:p.targets.slice(),conditionalUnknownsRemain:true,caseAuthority:"bounded-table-conditional"});
        }else row.reason="tentative-"+trial.reason;
    }
    result.tentativeCases=[...tentative].map(([site,t])=>({site,closed:t.closed,decoded:t.decoded,
        branches:t.branchEdges.length,unknown:t.unknown,...(t.reason?{reason:t.reason}:{}),
        ...(installMissing?{missing:t.missing.length}:{})}));
    // The first pass separates early rooted edges from speculative
    // possibilities. Keep the latter as vetoes, even if rediscovered by
    // the independent case walk. Never promote any speculative origin.
    result.blocked=result.blocked.filter(row=>!tentative.get(row.site)?.closed);
    const incomplete=[...tentative.values()].some(t=>!t.closed);
    result.tentativeFixedPointComplete=!incomplete;
    const admitted=[];
    for(const row of initiallyAdmitted){
        const p=candidates.get(row.site),slots=reads.get(row.site)||[];
        const interior=t=>t>p.start&&t<=p.transfer;
        let reason=null;
        if(lateVeto.some(e=>interior(e.target)))reason="tentative-interior-edge";
        else if(tableVeto.some(interior))reason="table-case-interior-edge";
        else if(row.caseAuthority&&incomplete)reason="incomplete-tentative-fixed-point";
        else if(adverse.some(e=>interior(e.target)))reason="known-indirect-interior";
        else if(edges.some(e=>interior(e.to)&&(e.from!==e.to-4||e.kind!=="sequential")))
            reason="alternate-interior-edge";
        else if(!slots.length||slots.some(x=>!x.b.rootedSwitchRoot))reason="load-emission-conflict";
        const trial=tentative.get(row.site);
        if(!reason&&trial?.missing.length){
            // Exact finite closure and all second-pass vetoes have passed.
            // Ask the normal block queue to install only these entries.
            reason=installMissing(trial);
            if(!reason){
                for(const key of trial.missing)dispatchKeys.add(key);
                row.caseAuthority=p.signedWord?"staged-bounded-signed-relative-word":"staged-bounded-relative";
                row.stagedEntries=trial.missing.length;
            }
        }
        if(!reason&&!p.targets.every(key=>row.caseAuthority?dispatchKeys.has(key):emittedKeys.has(key)))
            reason="target-not-rooted-dispatch";
        if(reason){result.blocked.push({site:row.site,reason});continue;}
        const index=plans.length;
        for(const {b,line,original} of slots)
            b.lines[line]="  "+guard(p,index,original).replace(/goto gba_dispatch;/g,"return;");
        plans.push({...p,lowered:true});
        admitted.push(row);
    }
    result.admitted=admitted;
    const unsupported=signed.filter(x=>!admitted.some(y=>y.site===x.site)).map(({plan,...x})=>x);
    if(unsupported.length)result.unsupportedFormats=unsupported;
    return result;
};
