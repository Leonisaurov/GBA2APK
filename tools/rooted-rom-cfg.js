"use strict";

// A diagnostic over original ROM bytes and a frozen set of pre-pointer
// decoder sites. "Rooted" means structurally connected (not dynamically
// feasible); it never grants permission to treat a range as code or data.
const publishedSlot=require("./thumb-slot-publication");
const BASE=0x08000000, HEADER=0xc0, LIMIT=32768;
const stamp=/^\s*\/\* 0x([0-9a-f]+):/;
const signed=(v,n)=>v<<(32-n)>>(32-n);
const tagged=(p,t)=>p+Number(t);
function analyze(rom,entry,blocks,{derivedWordLoads=false,sparseInventory=false,observePublishedSlots=false}={}){
    const scope="structural original-ROM edges before pointer sweep; no executable or resource admission";
    const sites=new Map(),rooted=new Map(),returnCandidates=new Map(),unknown=new Map(),literalWords=new Set(),derivedWords=new Map(),indirect=new Map(),linkedReturns=new Map();
    const slotPublications=new Map();
    const modeOverlaps=[],derivedScalars=new Map();
    let indexedBlocks=0,inspectedBlocks=0;
    let modeOverlapCount=0;
    function countUnresolvedByReason(){
        // Count the frontier that remains after rooted continuations are removed.
        const reasons=new Map();
        for(const {key,reason} of unknown.values()){
            const counts=reasons.get(reason)??{arm:0,thumb:0};
            counts[key&1?"thumb":"arm"]++;
            reasons.set(reason,counts);
        }
        return Object.fromEntries([...reasons].sort(([a],[b])=>a.localeCompare(b)));
    }
    const result=reason=>({scope,status:(reason||unknown.size)?"indeterminate":"closed-within-model",reason:reason??null,
        crossModeOverlapPairs:modeOverlapCount,crossModeOverlapExamples:modeOverlaps,
        ...(sparseInventory?{inventoryMode:"root-demand",indexedBlocks,inspectedBlocks}:{}),
        decodedSites:sites.size,rootedSites:rooted.size,unrootedSites:sites.size-rooted.size,
        returnCandidates:returnCandidates.size,indirectEdges:indirect.size,
        indirectExamples:[...indirect.values()].slice(0,32),
        linkedReturnEdges:linkedReturns.size,linkedReturnExamples:[...linkedReturns.values()].slice(0,32),unresolved:unknown.size,literalWords:literalWords.size,
        unresolvedByReason:countUnresolvedByReason(),
        ...(derivedWordLoads?{derivedWordReads:derivedWords.size,
            derivedWordReadExamples:[...derivedWords.values()].slice(0,32),
            derivedScalarReads:derivedScalars.size,derivedScalarReadExamples:[...derivedScalars.values()].slice(0,32)}:{}),
        ...(observePublishedSlots?{slotPublicationCandidates:slotPublications.size,
            slotPublicationExamples:[...slotPublications.values()].slice(0,32)}:{}),
        unresolvedExamples:[...unknown.values()].slice(0,32),rootedExamples:[...rooted.values()].slice(0,32),
        returnCandidateExamples:[...returnCandidates.values()].slice(0,32),admission:false});
    if(!Buffer.isBuffer(rom)||rom.length<HEADER+4||!Array.isArray(blocks))return result("input-shape");
    const end=BASE+Math.min(rom.length,0x02000000);
    const fit=(p,n)=>Number.isSafeInteger(p)&&p>=BASE+HEADER&&p<=end-n;
    const h=p=>rom.readUInt16LE(p-BASE),w=p=>rom.readUInt32LE(p-BASE);
    const head=w(BASE);
    if(head>>>24!==0xea||entry!==BASE+8+4*signed(head&0xffffff,24)||!fit(entry,4))return result("header-root");
    if(blocks.length>LIMIT)return result("inventory-budget");
    let count=0,linesRead=0,inventoryBudget=false;
    function describe(block){
        if(!block||block.aliasOf!==undefined||block.auditRoot==="pointer-scan"||
            !Number.isSafeInteger(block.key)||!Array.isArray(block.lines))return null;
        const t=!!(block.key&1),unit=t?2:4,start=block.key-Number(t);
        if(start%unit||!fit(start,unit)||!block.lines.length)return null;
        // Any valid emitted stamp can cover at most four physical bytes.
        // No complete advance through later stamps without the earlier ones.
        return {block,t,unit,start,end:Math.min(end,start+4*block.lines.length)};
    }
    function inspect({block,t,unit,start}){
        inspectedBlocks++;
        let p=start;
        for(const line of block.lines){
            if(sparseInventory&&++linesRead>8*LIMIT){inventoryBudget=true;return;}
            const m=typeof line==="string"&&stamp.exec(line);
            if(!m)continue;
            if(++count>LIMIT){inventoryBudget=true;return;}
            if(!fit(p,unit)||parseInt(m[1],16)!==p||p===block.auditUnsupported)break;
            let n=unit;
            if(t){
                const op=h(p)&0xf800;
                if(op===0xf800)break;
                if(op===0xf000){
                    if(!fit(p,4)||(h(p+2)&0xf800)!==0xf800)break;
                    n=4;
                }
            }
            sites.set(tagged(p,t),{p,t,n});
            p+=n;
        }
    }
    let siteAt=key=>sites.get(key);
    if(!sparseInventory){
        for(const block of blocks){
            const range=describe(block);
            if(range)inspect(range);
            if(inventoryBudget)return result("inventory-budget");
        }
    }else{
        // Index only block metadata. The tree covers a conservative
        // physical extent, without parsing stamp text in unrelated blocks.
        // All possible owners of a reached address (not just a preferred
        // block) are visited; original instruction boundaries decide membership.
        const ranges=[[],[]];
        for(const block of blocks){
            const range=describe(block);
            if(range){ranges[Number(range.t)].push(range);indexedBlocks++;}
        }
        function tree(ranges){
            ranges.sort((a,b)=>a.start-b.start);
            function node(lo,hi){
                if(lo===hi)return null;
                const mid=(lo+hi)>>>1,item=ranges[mid],
                    left=node(lo,mid),right=node(mid+1,hi);
                return {item,left,right,min:left?.min??item.start,
                    max:Math.max(item.end,left?.max??0,right?.max??0)};
            }
            return node(0,ranges.length);
        }
        const trees=ranges.map(tree),lookedUp=new Set();
        let examinedNodes=0;
        function visit(node,p){
            if(!node||p<node.min||p>=node.max||inventoryBudget)return;
            if(++examinedNodes>16*LIMIT){inventoryBudget=true;return;}
            const {item,left,right}=node;
            if(!item.inspected&&p>=item.start&&p<item.end){
                item.inspected=true;
                inspect(item);
            }
            visit(left,p);visit(right,p);
        }
        siteAt=key=>{
            if(!lookedUp.has(key)){
                lookedUp.add(key);
                visit(trees[key&1],key-(key&1));
            }
            return sites.get(key);
        };
    }
    // This whitelist is of encoding families with ordinary sequential PC
    // semantics, not of addresses or stock title labels. Everything else
    // exposes a frontier instead of inheriting a decoder block's tail.
    const linear=(op,t)=>t?
        op<0x4400||op===0x46c0||op>=0x4800&&op<0xb000||
        (op&0xff00)===0xb000||(op&0xfe00)===0xb400||
        (op&0xff00)===0xbc00&&!!(op&255)||(op&0xf000)===0xc000&&!!(op&255):
        op===0xe1a00000||op>>>28<15&&(op>>>12&15)!==15&&((op&0x0fef0000)===0x03a00000);
    // Keep independent constant states at a join rather than correlating
    // values from unrelated paths. Unknown arrivals do not inherit constants
    // from prior arrivals. Untyped instructions forget all registers.
    const queue=[],queued=new Map(),empty=Object.freeze({});
    const set=(state,reg,value,link)=>{
        const out={...state};
        if(reg===14){
            delete out.linkedCall;
            if(link!==undefined)out.linkedCall=link;
        }else if(link!==undefined||Object.hasOwn(out.copiedLinks??{},reg)){
            const aliases={...out.copiedLinks};
            if(link===undefined)delete aliases[reg];else aliases[reg]=link;
            if(Object.keys(aliases).length)out.copiedLinks=aliases;
            else delete out.copiedLinks;
        }
        if(value===undefined)delete out[reg];else out[reg]=value>>>0;
        return out;
    };
    let budget=false;
    function next(key,from,kind,registers=empty){
        const seen=queued.get(key)??new Set();
        let sig=JSON.stringify(registers);
        if(seen.has(sig))return;
        if(seen.size>=12){
            opaque(key,"register-state-budget",from);
            registers=empty;sig="{}";
            if(seen.has(sig))return;
        }
        if(queue.length>=LIMIT*4){budget=true;return;}
        seen.add(sig);queued.set(key,seen);
        queue.push({key,from,kind,registers});
    }
    function opaque(key,reason,from){
        const id=key+":"+reason;
        if(unknown.has(id))return;
        unknown.set(id,{key,reason,from});
    }
    function continuation(from,key){
        returnCandidates.set(from,{from,key,kind:"return-candidate"});
        opaque(key,"unproved-call-continuation",from);
    }
    function derivedWord(key,address){
        if(address===undefined){opaque(key,"unknown-derived-word-base",key);return;}
        if(!fit(address,4)){opaque(key,"noncanonical-derived-word",key);return;}
        if(address&3){opaque(key,"unaligned-derived-word",key);return;}
        const value=w(address);
        literalWords.add(address);
        derivedWords.set(key+":"+address,{key,address,value});
        return value;
    }
    function derivedScalar(key,address,width,sign){
        if(address===undefined){opaque(key,"unknown-derived-scalar-base",key);return;}
        if(!fit(address,width)){opaque(key,"noncanonical-derived-scalar",key);return;}
        // Misaligned halfwords have ARM7TDMI bus behavior outside this model.
        if(width===2&&(address&1)){opaque(key,"unaligned-derived-scalar",key);return;}
        const raw=width===1?rom[address-BASE]:h(address);
        const value=sign?signed(raw,width*8)>>>0:raw;
        derivedScalars.set(key+":"+address,{key,address,width,signed:sign,value});
        return value;
    }
    const armImmediate=op=>{
        const rotate=2*((op>>>8)&15),imm=op&255;
        return ((imm>>>rotate)|(imm<<(32-rotate)))>>>0;
    };
    // This token belongs to one executed direct BL edge, not to a
    // conventional return address inferred from the CFG. Exact unshifted
    // register moves may carry it across an interworking veneer. A second call or
    // any unmodelled register effect forgets the old token. No stack recovery.
    const directLink=(from,fall)=>({14:fall,linkedCall:from});
    const linkOf=(state,reg)=>reg===14?state.linkedCall:state.copiedLinks?.[reg];
    function transfer(key,reg,registers,mode){
        if(reg===15){
            // R15 here is the architectural PC operand, not a register
            // provenance fact. MOV stays in the executing instruction set;
            // BX selects ARM here because the pipeline address is even.
            const thumb=!!(key&1),pc=(key&~1)+(thumb?4:8),move=mode!==undefined;
            const target=move&&thumb?tagged(pc,true):(pc&~3)>>>0;
            next(target,key,move?"architectural-pc-mov":"architectural-pc-bx",registers);
            return;
        }
        const raw=registers[reg];
        if(raw===undefined){opaque(key,"unsupported-rooted-transfer",key);return;}
        const move=mode!==undefined;
        if(!move&&!(raw&1)&&(raw&3)){opaque(key,"unaligned-arm-literal-target",key);return;}
        // Ordinary MOV to PC does not interwork on ARMv4T. The known
        // operand may be misaligned or carry a mode bit; clear it according
        // to the executing ISA rather than interpreting it as a BX target.
        const target=move?(mode?((raw&~1)|1):(raw&~3))>>>0:raw;
        const call=linkOf(registers,reg);
        if(call!==undefined&&target===raw){
            const kind=move?"direct-bl-to-mov-pc":reg===14?"direct-bl-to-bx-lr":"direct-bl-to-bx-copied-link";
            linkedReturns.set(call+":"+key+":"+target,{call,from:key,key:target,kind});
            const resumed={...registers};
            delete resumed.linkedCall;
            delete resumed.copiedLinks;
            next(target,key,"linked-return-target",resumed);
            return;
        }
        // An LR from the other ISA is only a numeric branch target here.
        if(!indirect.has(key+":"+target))indirect.set(key+":"+target,{from:key,key:target,register:reg,
            ...(move?{operand:raw,mechanism:"mov-pc"}:{})});
        next(target,key,move?"register-mov-pc-target":"register-bx-target",registers);
    }
    next(entry,null,"header-arm-b");
    for(let i=0;i<queue.length;i++){
        const {key,from,kind,registers}=queue[i],s=siteAt(key);
        if(inventoryBudget)break;
        if(!s){opaque(key,"missing-decoded-entry",from);continue;}
        if(!rooted.has(key))rooted.set(key,{key,from,kind,width:s.n});
        const {p,t,n}=s,fall=tagged(p+n,t),op=t?h(p):w(p);
        if(t){
            if(n===4){
                next(tagged(p+4+(signed(op&2047,11)<<12)+2*(h(p+2)&2047),true),key,"thumb-bl",directLink(key,fall));
                continuation(key,fall);
            }else if((op&0xf800)===0xe000)next(tagged(p+4+2*signed(op&2047,11),true),key,"thumb-b",registers);
            else if((op&0xf000)===0xd000&&(op>>>8&15)<14){
                next(tagged(p+4+2*signed(op&255,8),true),key,"thumb-bcc",registers);
                next(fall,key,"predicated-fallthrough",registers);
            }else if((op&0xff87)===0x4700)transfer(key,(op>>>3)&15,registers);
            else if((op&0xff87)===0x4687)
                transfer(key,(op>>>3)&15,registers,true);
            else if((op&0xf800)===0x4800){
                if(observePublishedSlots&&!slotPublications.has(key)){
                    const receipt=publishedSlot.observe(rom,p,at=>siteAt(at|1)?.n===2);
                    if(receipt)slotPublications.set(key,receipt);
                }
                const pool=((p+4)&~3)+4*(op&255);
                if(!fit(pool,4)){opaque(key,"unproved-thumb-literal-read",key);continue;}
                literalWords.add(pool);
                next(fall,key,"sequential",set(registers,(op>>>8)&7,w(pool)));
            }else if((op&0xff00)===0x4600&&(op&0xc0)!==0&&(op&0x87)!==0x87){
                const dst=(op&7)|((op>>>4)&8),src=(op>>>3)&15;
                // MOV sees the pipeline PC at either halfword phase; unlike
                // ADR it does not round that architectural operand to a word.
                next(fall,key,"sequential",set(registers,dst,
                    src===15?(p+4)>>>0:registers[src],src===15?undefined:linkOf(registers,src)));
            }else if((op&0xf800)===0xa000)
                next(fall,key,"sequential",set(registers,(op>>>8)&7,((p+4)&~3)+4*(op&255)));
            else if((op&0xf800)===0x3000||(op&0xf800)===0x3800||(op&0xfc00)===0x1c00){
                // Thumb ADD/SUB immediate can set/clear the interworking tag of
                // an ADR-derived code pointer. Keep only its numeric value.
                const wide=(op&0xe000)===0x2000,
                    dst=wide?(op>>>8)&7:op&7,src=wide?dst:(op>>>3)&7,
                    amount=wide?op&255:(op>>>6)&7,subtract=!!(op&(wide?0x800:0x200));
                const base=registers[src];
                next(fall,key,"sequential",set(registers,dst,
                    base===undefined?undefined:base+(subtract?-amount:amount)));
            }
            else if(derivedWordLoads&&(op&0xfc00)===0x1800){
                // ADD/SUB with a low register, e.g. a signed relative
                // table element combined with its address origin.
                // Numeric arithmetic does not carry a caller-bound LR.
                const lhs=registers[(op>>>3)&7],rhs=registers[(op>>>6)&7];
                next(fall,key,"sequential",set(registers,op&7,
                    lhs===undefined||rhs===undefined?undefined:lhs+((op&0x200)?-rhs:rhs)));
            }
            else if(derivedWordLoads&&(op&0xe000)===0&&(op&0x1800)!==0x1800){
                // Thumb format 1 shifts are immediate. LSR/ASR encode
                // shift by 32 as zero; LSL zero is the no-shift alias.
                // Arithmetic never transfers a caller-bound LR witness.
                const mode=(op>>>11)&3,amount=(op>>>6)&31,value=registers[(op>>>3)&7];
                const shifted=value===undefined?undefined:mode===0?value<<amount:
                    mode===1?(amount?value>>>amount:0):
                    value>>(amount||31);
                next(fall,key,"sequential",set(registers,op&7,shifted));
            }
            else if((op&0xf800)===0x2000)
                next(fall,key,"sequential",set(registers,(op>>>8)&7,op&255));
            else if((op&0xf800)===0x2800)next(fall,key,"sequential",registers); // CMP imm8
            else if(derivedWordLoads&&[0x6000,0x7000,0x8000].includes(op&0xf800)){
                // Thumb STR/STRB/STRH immediate does not change register
                // provenance. This graph neither simulates the bus nor
                // infers a value from the write.
                next(fall,key,"sequential",registers);
            }
            else if(derivedWordLoads&&((op&0xf800)===0x6800||(op&0xfe00)===0x5800)){
                // Thumb word LDR with an immediate or low-register index.
                // Loading a pointer is diagnostic, not resource admission.
                const dst=op&7,base=registers[(op>>>3)&7],
                    offset=(op&0xf800)===0x6800?((op>>>6)&31)*4:registers[(op>>>6)&7];
                const address=base===undefined||offset===undefined?undefined:(base+offset)>>>0;
                const value=derivedWord(key,address);
                next(fall,key,"sequential",set(registers,dst,value));
            }
            else if(derivedWordLoads&&([0x7800,0x8800].includes(op&0xf800)||
                [0x5600,0x5a00,0x5c00,0x5e00].includes(op&0xfe00))){
                // ARM DDI 0029G, Thumb formats 8–10. Loads read the incoming
                // base/index even when either aliases the destination.
                const form=op&0xfe00,immediate=(op&0xf000)!==0x5000,
                    wide=immediate?(op&0xf800)===0x8800:form===0x5a00||form===0x5e00,
                    sign=form===0x5600||form===0x5e00,
                    width=wide?2:1,base=registers[(op>>>3)&7],
                    offset=immediate?((op>>>6)&31)*width:registers[(op>>>6)&7],
                    address=base===undefined||offset===undefined?undefined:(base+offset)>>>0;
                next(fall,key,"sequential",set(registers,op&7,derivedScalar(key,address,width,sign)));
            }
            else if(derivedWordLoads&&(op&0xf000)===0xc000){
                // Thumb LDMIA/STMIA: ascending low registers, base in an
                // LDM list suppresses writeback. Empty lists stay open.
                const list=op&255,rn=(op>>>8)&7,load=!!(op&0x0800),base=registers[rn];
                if(!list){opaque(key,"unsupported-rooted-block-load-form",key);continue;}
                const regs=[];
                for(let r=0;r<8;r++)if(list&(1<<r))regs.push(r);
                const bytes=4*regs.length,known=base!==undefined&&fit(base,bytes)&&!(base&3);
                let live=registers;
                if(load){
                    if(!known)opaque(key,base===undefined?"unknown-rooted-block-load-base":
                        base&3?"unaligned-rooted-block-load":"noncanonical-rooted-block-load",key);
                    for(let i=0;i<regs.length;i++)
                        live=set(live,regs[i],known?derivedWord(key,base+4*i):undefined);
                }
                if(!load||!(list&(1<<rn)))
                    live=set(live,rn,base===undefined?undefined:base+bytes);
                next(fall,key,"sequential",live);
            }
            else if(linear(op,true))next(fall,key,"sequential");
            else opaque(key,"unsupported-rooted-transfer",key);
            continue;
        }
        const cond=op>>>28;
        if(cond<15&&(op&0x0e000000)===0x0a000000){
            const link=!!(op&0x01000000);
            next(p+8+4*signed(op&0xffffff,24),key,link?"arm-bl":"arm-b",link?directLink(key,fall):registers);
            if(link)continuation(key,fall);
            // Even a predicated BL has a distinct proved bypass path.
            if(cond!==14)next(fall,key,"predicated-fallthrough",registers);
        }else if(cond<15&&(op&0x0ffffff0)===0x012fff10){
            transfer(key,op&15,registers);
            if(cond!==14)next(fall,key,"predicated-fallthrough",registers);
        }else if(cond<15&&(cond===14||!derivedWordLoads)&&
                  (op&0x0f7f0000)===0x051f0000&&(op>>>12&15)<13){
            // A32 word literal load, PC+8 with signed imm12 displacement.
            // A failed taken-side proof must not discard the real bypass.
            // Leave predicated reads to the existing extended model when
            // enabled, preserving its derived-read evidence.
            const reg=op>>>12&15,pool=p+8+((op&0x00800000)?1:-1)*(op&4095);
            if(!fit(pool,4)||(pool&3))opaque(key,"unproved-arm-literal-read",key);
            else{
                literalWords.add(pool);
                next(fall,key,"sequential",set(registers,reg,w(pool)));
            }
            if(cond!==14)next(fall,key,"predicated-fallthrough",registers);
        }else if(derivedWordLoads&&cond<15&&((op&0x0ff0f000)===0x0320f000||
                  (op&0x0ff0fff0)===0x0120f000)){
            // Live CPSR only. ARMv4T MSR does not write the live Thumb
            // bit. Without a tracked prior privilege/mode, a control-byte
            // write can switch banks: forget R8–R14 (including link tokens).
            const fields=(op>>>16)&15,immediate=!!(op&0x02000000),rm=op&15;
            const value=immediate?armImmediate(op):registers[rm];
            if(![1,8,9].includes(fields)||(!immediate&&rm===15)){
                opaque(key,"unsupported-rooted-psr-fields",key);
            }else if((fields&1)&&value===undefined){
                opaque(key,"unknown-rooted-psr-control",key);
            }else if((fields&1)&&![0x10,0x11,0x12,0x13,0x17,0x1b,0x1f].includes(value&31)){
                opaque(key,"invalid-rooted-psr-mode",key);
            }else{
                let live=registers;
                if(fields&1)for(let reg=8;reg<=14;reg++)live=set(live,reg,undefined);
                next(fall,key,"sequential",live);
            }
            if(cond!==14)next(fall,key,"predicated-fallthrough",registers);
        }else if(derivedWordLoads&&cond<15&&(op&0x0f90f000)===0x03100000&&
                  ((op>>>16)&15)!==15){
            // ARM immediate TST/TEQ/CMP/CMN affect only flags. The model
            // explores both predicate paths and does not infer their truth.
            next(fall,key,"sequential",registers);
        }else if(derivedWordLoads&&cond<15&&(op&0x0e100000)===0x08100000){
            // ARM LDM with a conventional nonempty list, no user-bank or
            // exception return, and no ambiguous base/writeback overlap.
            // Read ascending registers from ascending word addresses in
            // every addressing direction. Never reinterpret mutable RAM
            // as immutable evidence.
            const pre=!!(op&0x01000000),up=!!(op&0x00800000),wb=!!(op&0x00200000),
                rn=(op>>>16)&15,list=op&0xffff;
            if((op&0x00400000)||!list||(list&0x8000)||rn===15||wb&&(list&(1<<rn))){
                opaque(key,"unsupported-rooted-block-load-form",key);
            }else{
                const regs=[];
                for(let r=0;r<15;r++)if(list&(1<<r))regs.push(r);
                const base=registers[rn],bytes=4*regs.length;
                const start=base===undefined?undefined:
                    up?base+(pre?4:0):base-bytes+(pre?0:4);
                const known=start!==undefined&&fit(start,bytes)&&!(start&3);
                if(!known)opaque(key,start===undefined?"unknown-rooted-block-load-base":
                    start&3?"unaligned-rooted-block-load":"noncanonical-rooted-block-load",key);
                let live=registers;
                for(let i=0;i<regs.length;i++)
                    live=set(live,regs[i],known?derivedWord(key,start+4*i):undefined);
                if(wb)live=set(live,rn,known?base+(up?bytes:-bytes):undefined);
                next(fall,key,"sequential",live);
            }
            if(cond!==14)next(fall,key,"predicated-fallthrough",registers);
        }else if(derivedWordLoads&&cond<15&&(op&0x0f300000)===0x05000000&&
                  ((op>>>16)&15)!==15&&((op>>>12)&15)!==15){
            // ARM STR/STRB immediate without writeback; executing it and
            // skipping it preserve the same general-register state.
            next(fall,key,"sequential",registers);
        }else if(derivedWordLoads&&cond<15&&(op&0x0e100090)===0x00100090&&
                  (op&0x60)!==0){
            // ARM DDI 0029G: halfword and signed transfer has a split imm8
            // or an unshifted register, not the ordinary LDR shifter.
            const pre=!!(op&0x01000000),wBit=!!(op&0x00200000),wb=!pre||wBit,
                immediate=!!(op&0x00400000),rn=(op>>>16)&15,dst=(op>>>12)&15,
                rm=op&15,width=op&0x20?2:1,sign=!!(op&0x40);
            if((!pre&&wBit)||dst===15||(wb&&(rn===15||rn===dst))||
                (!immediate&&((op&0xf00)!==0||rm===15||(wb&&rm===rn)))){
                opaque(key,"unsupported-rooted-transfer",key);
            }else{
                const base=rn===15?p+8:registers[rn],
                    offset=immediate?((op>>>4)&0xf0)|rm:registers[rm],
                    adjusted=base===undefined||offset===undefined?undefined:
                        (base+((op&0x00800000)?offset:-offset))>>>0,
                    value=derivedScalar(key,pre?adjusted:base,width,sign),
                    live=set(registers,dst,value);
                next(fall,key,"sequential",wb?set(live,rn,adjusted):live);
            }
            if(cond!==14)next(fall,key,"predicated-fallthrough",registers);
        }else if(derivedWordLoads&&cond<15&&(op&0x0c100000)===0x04100000&&
                  (!(op&0x02000000)||(!(op&16)&&(op&15)!==15&&(op&0x00000fe0)!==0x60))){
            // ARM LDR/LDRB. Normal post-index reads the old base and
            // writes the adjusted base; pre-index reads the adjusted base.
            // Don't model LDRT, PC writeback or overlapping base/destination.
            // RRX needs unknown live C; a non-writeback PC load stays ARM.
            const pre=!!(op&0x01000000),wBit=!!(op&0x00200000),wb=!pre||wBit,
                rn=(op>>>16)&15,dst=(op>>>12)&15,byte=!!(op&0x00400000);
            if((byte&&dst===15)||(!pre&&wBit)||(wb&&(rn===15||dst===15||rn===dst))){
                opaque(key,"unsupported-rooted-transfer",key);
                if(cond!==14)next(fall,key,"predicated-fallthrough",registers);
                continue;
            }
            const base=rn===15?p+8:registers[rn],
                index=op&0x02000000?registers[op&15]:op&4095,
                amount=(op>>>7)&31,mode=(op>>>5)&3,
                magnitude=index===undefined||!(op&0x02000000)?index:
                    (mode===0?index<<amount:mode===1?(amount?index>>>amount:0):
                        mode===2?index>>(amount||31):
                        (index>>>amount)|(index<<(32-amount)))>>>0;
            const adjusted=base===undefined||magnitude===undefined?undefined:
                (base+((op&0x00800000)?magnitude:-magnitude))>>>0,
                address=pre?adjusted:base,value=byte?derivedScalar(key,address,1,false):derivedWord(key,address);
            if(dst===15){
                if(value!==undefined){
                    const target=(value&~3)>>>0;
                    indirect.set(key+":"+target,{from:key,key:target,operand:value,address,mechanism:"ldr-pc"});
                    next(target,key,"memory-ldr-pc-target",registers);
                }
            }else{
                const live=set(registers,dst,value);
                next(fall,key,"sequential",wb?set(live,rn,adjusted):live);
            }
            if(cond!==14)next(fall,key,"predicated-fallthrough",registers);
        }else if(derivedWordLoads&&cond<15&&
                  ((op&0x0ff00010)===0x00800000||(op&0x0ff00010)===0x00400000)&&
                  (op&0x60)!==0x60&&(op>>>12&15)!==15&&(op&15)!==15){
            // A32 ADD/SUB (S=0), immediate LSL/LSR/ASR register operand.
            // The offset and base are facts from the same incoming path.
            // ROR/RRX, register-controlled shifts, and PC writes stay open.
            const rn=(op>>>16)&15,base=rn===15?p+8:registers[rn],rm=registers[op&15];
            const subtract=(op&0x0ff00000)===0x00400000,mode=(op>>>5)&3,amount=(op>>>7)&31;
            const shifted=rm===undefined?undefined:(mode===0?rm<<amount:
                mode===1?(amount?rm>>>amount:0):rm>>(amount||31))>>>0;
            const value=base===undefined||shifted===undefined?undefined:base+(subtract?-shifted:shifted);
            next(fall,key,"sequential",set(registers,(op>>>12)&15,value));
            if(cond!==14)next(fall,key,"predicated-fallthrough",registers);
        }else if(cond<15&&((op&0x0ff00000)===0x02800000||(op&0x0ff00000)===0x02400000)
                  &&(op>>>12&15)!==15){
            // Immediate ARM ADD/SUB, S=0, including ADR when Rn is PC.
            // Numeric address arithmetic must not carry a caller-bound LR token.
            const rn=(op>>>16)&15,base=rn===15?p+8:registers[rn],
                imm=armImmediate(op),subtract=(op&0x0ff00000)===0x02400000;
            const result=base===undefined?undefined:base+(subtract?-imm:imm);
            next(fall,key,"sequential",set(registers,(op>>>12)&15,result));
            if(cond!==14)next(fall,key,"predicated-fallthrough",registers);
        }else if(cond<15&&(op&0x0ffffff0)===0x01a0f000){
            transfer(key,op&15,registers,false);
            if(cond!==14)next(fall,key,"predicated-fallthrough",registers);
        }else if(cond<15&&(op&0x0fef0ff0)===0x01a00000&&(op>>>12&15)!==15&&
                  (!(op&0x100000)||(op&15)!==15)){
            // Unshifted ARM MOV/MOVS to a general register copies every
            // bit; MOVS changes flags, whose branch outcomes stay open.
            // Rd=PC is handled separately; MOVS PC is an exception return.
            // Preserve the existing read-PC rule for unflagged MOV only.
            const dst=op>>>12&15,src=op&15;
            next(fall,key,"sequential",set(registers,dst,src===15?p+8:registers[src],
                src===15?undefined:linkOf(registers,src)));
            if(cond!==14)next(fall,key,"predicated-fallthrough",registers);
        }
        else if(cond<15&&(op&0x0fef0000)===0x03a00000&&(op>>>12&15)!==15){
            next(fall,key,"sequential",set(registers,(op>>>12)&15,armImmediate(op)));
            if(cond!==14)next(fall,key,"predicated-fallthrough",registers);
        }else if(linear(op,false))next(fall,key,"sequential");
        else opaque(key,"unsupported-rooted-transfer",key);
    }
    // A mode tag distinguishes dispatch keys, not physical ROM bytes.
    // Independently rooted ARM and Thumb interpretations may both be real;
    // report the overlap instead of treating either as exclusively owned.
    for(const [thumbKey,thumb] of rooted){
        if(!(thumbKey&1))continue;
        const p=thumbKey-1,end=p+thumb.width;
        for(let armKey=p&~3;armKey<end;armKey+=4){
            if(!rooted.has(armKey))continue;
            modeOverlapCount++;
            if(modeOverlaps.length<32){
                const start=Math.max(p,armKey);
                modeOverlaps.push({armKey,thumbKey,start,bytes:Math.min(end,armKey+4)-start});
            }
        }
    }
    if(inventoryBudget)return result("inventory-budget");
    if(budget)return result("register-state-budget");
    // A continuation independently reached by a genuine edge is rooted;
    // the response still lists the call-site hypothesis separately.
    // An edge in linkedReturnExamples records one modeled context and is
    // not a proof that every callee path returns.
    for(const [id,o] of unknown)if(o.reason==="unproved-call-continuation"&&rooted.has(o.key))unknown.delete(id);
    for(const pool of literalWords)if(rooted.has(pool)||rooted.has(pool|1)||rooted.has(pool+3)||rooted.get(pool-1)?.width===4)
        return result("rooted-code-literal-overlap");
    for(const {address} of derivedScalars.values()){
        const half=address&~1,previous=rooted.get((half-2)|1);
        if(rooted.has(address&~3)||rooted.has(half|1)||previous?.width===4)
            return result("rooted-code-literal-overlap");
    }
    return result(modeOverlapCount?"rooted-cross-mode-overlap":null);
}
module.exports={analyze};
