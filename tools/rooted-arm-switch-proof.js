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
exports.prove=function prove(rom,{entry,sites,edges,declaredEntries=[],pending=[],phase}={},inspectAt){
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

// The ordinary compiler supplies actual emitted lines and early-root
// provenance. Unrecognized flow cannot confer authority; known but
// unsupported mode-crossing entries can only veto a plan.
exports.apply=function(rom,options,inspectAt,guard){
    const {entry,blocks,budget,profile,adverse,plans}=options;
    const unavailable=reason=>({status:reason,admitted:[],blocked:[],unresolved:[],defaultReady:false});
    if(!profile||Object.keys(profile).some(k=>k!=="seeds"&&k!=="relocations")||
        profile.seeds.length||profile.relocations.length)return unavailable("uncertain-profile-ownership");
    if(blocks.length>=budget)return unavailable("decoder-budget");
    if(blocks.length>MAX_EDGES||adverse.length>MAX_EDGES)return unavailable("transcript-limit");
    const sites=new Map(),emittedKeys=new Set(),edges=[],edgeCandidates=[],reads=new Map();
    let edgeLimit=false;
    const add=(from,to,kind)=>{
        if(edgeCandidates.length>=MAX_EDGES){edgeLimit=true;return;}
        edgeCandidates.push({from,to,kind});
    };
    for(const b of blocks){
        if(b.aliasOf!==undefined||b.rootedSwitchRoot===undefined)continue;
        if(b.rootedSwitchRoot)emittedKeys.add(b.key);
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
    const result=exports.prove(rom,{entry,sites:[...sites.values()],edges,phase:"closed-decoder-transcript"},
        (view,offset)=>{const p=inspectAt(view,offset);if(p)candidates.set(p.site,p);return p;});
    const admitted=[];
    for(const row of result.admitted){
        const p=candidates.get(row.site),slots=reads.get(row.site)||[];
        let reason=null;
        if(adverse.some(e=>e.target>p.start&&e.target<=p.transfer))reason="known-indirect-interior";
        else if(!p.targets.every(key=>emittedKeys.has(key)))reason="target-not-rooted-dispatch";
        else if(!slots.length||slots.some(x=>!x.b.rootedSwitchRoot))reason="load-emission-conflict";
        if(reason){result.blocked.push({site:row.site,reason});continue;}
        const index=plans.length;
        for(const {b,line,original} of slots)
            b.lines[line]="  "+guard(p,index,original).replace(/goto gba_dispatch;/g,"return;");
        plans.push({...p,lowered:true});
        admitted.push(row);
    }
    result.admitted=admitted;
    return result;
};
