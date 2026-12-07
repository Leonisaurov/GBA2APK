"use strict";

// A diagnostic over original ROM bytes and a frozen set of pre-pointer
// decoder sites. "Rooted" means structurally connected (not dynamically
// feasible); it never grants permission to treat a range as code or data.
const BASE=0x08000000, HEADER=0xc0, LIMIT=32768;
const stamp=/^\s*\/\* 0x([0-9a-f]+):/;
const signed=(v,n)=>v<<(32-n)>>(32-n);
const tagged=(p,t)=>p+Number(t);
function analyze(rom,entry,blocks){
    const scope="structural original-ROM edges before pointer sweep; no executable or resource admission";
    const sites=new Map(),rooted=new Map(),returnCandidates=new Map(),unknown=new Map(),literalWords=new Set();
    const result=reason=>({scope,status:(reason||unknown.size)?"indeterminate":"closed-within-model",reason:reason??null,
        decodedSites:sites.size,rootedSites:rooted.size,unrootedSites:sites.size-rooted.size,
        returnCandidates:returnCandidates.size,unresolved:unknown.size,literalWords:literalWords.size,
        unresolvedExamples:[...unknown.values()].slice(0,32),rootedExamples:[...rooted.values()].slice(0,32),
        returnCandidateExamples:[...returnCandidates.values()].slice(0,32),admission:false});
    if(!Buffer.isBuffer(rom)||rom.length<HEADER+4||!Array.isArray(blocks))return result("input-shape");
    const end=BASE+Math.min(rom.length,0x02000000);
    const fit=(p,n)=>Number.isSafeInteger(p)&&p>=BASE+HEADER&&p<=end-n;
    const h=p=>rom.readUInt16LE(p-BASE),w=p=>rom.readUInt32LE(p-BASE);
    const head=w(BASE);
    if(head>>>24!==0xea||entry!==BASE+8+4*signed(head&0xffffff,24)||!fit(entry,4))return result("header-root");
    if(blocks.length>LIMIT)return result("inventory-budget");
    let count=0;
    for(const block of blocks){
        if(!block||block.aliasOf!==undefined||block.auditRoot==="pointer-scan"||
            !Number.isSafeInteger(block.key)||!Array.isArray(block.lines))continue;
        const t=!!(block.key&1),unit=t?2:4;
        let p=block.key-Number(t);
        if(p%unit||!fit(p,unit))continue;
        for(const line of block.lines){
            const m=typeof line==="string"&&stamp.exec(line);
            if(!m)continue;
            if(++count>LIMIT)return result("inventory-budget");
            if(!fit(p,unit)||parseInt(m[1],16)!==p||p===block.auditUnsupported)break;
            let n=unit;
            if(t){
                const op=h(p)&0xf800;
                if(op===0xf800)break; // explicit second-half entries remain open
                if(op===0xf000){
                    if(!fit(p,4)||(h(p+2)&0xf800)!==0xf800)break;
                    n=4;
                }
            }
            sites.set(tagged(p,t),{p,t,n});
            p+=n;
        }
    }
    // This whitelist is of encoding families with ordinary sequential PC
    // semantics, not of addresses or stock title labels. Everything else
    // exposes a frontier instead of inheriting a decoder block's tail.
    const linear=(op,t)=>t?
        op<0x4400||op===0x46c0||op>=0x4800&&op<0xb000||
        (op&0xff00)===0xb000||(op&0xfe00)===0xb400||
        (op&0xff00)===0xbc00&&!!(op&255)||(op&0xf000)===0xc000&&!!(op&255):
        op===0xe1a00000||op>>>28<15&&(op>>>12&15)!==15&&((op&0x0fef0000)===0x03a00000);
    const queue=[],queued=new Set();
    function next(key,from,kind){
        if(queued.has(key))return;
        queued.add(key);
        queue.push({key,from,kind});
    }
    function opaque(key,reason,from){
        const id=key+":"+reason;
        if(!unknown.has(id))unknown.set(id,{key,reason,from});
    }
    function continuation(from,key){
        returnCandidates.set(from,{from,key,kind:"return-candidate"});
        opaque(key,"unproved-call-continuation",from);
    }
    next(entry,null,"header-arm-b");
    for(let i=0;i<queue.length;i++){
        const edge=queue[i],{key}=edge,s=sites.get(key);
        if(!s){opaque(key,"missing-decoded-entry",edge.from);continue;}
        rooted.set(key,{...edge,width:s.n});
        const {p,t,n}=s,fall=tagged(p+n,t),op=t?h(p):w(p);
        if(t){
            if(n===4){
                next(tagged(p+4+(signed(op&2047,11)<<12)+2*(h(p+2)&2047),true),key,"thumb-bl");
                continuation(key,fall);
            }else if((op&0xf800)===0xe000)next(tagged(p+4+2*signed(op&2047,11),true),key,"thumb-b");
            else if((op&0xf000)===0xd000&&(op>>>8&15)<14){
                next(tagged(p+4+2*signed(op&255,8),true),key,"thumb-bcc");
                next(fall,key,"predicated-fallthrough");
            }else if(linear(op,true))next(fall,key,"sequential");
            else opaque(key,"unsupported-rooted-transfer",key);
            continue;
        }
        const cond=op>>>28;
        if(cond<15&&(op&0x0e000000)===0x0a000000){
            const link=!!(op&0x01000000);
            next(p+8+4*signed(op&0xffffff,24),key,link?"arm-bl":"arm-b");
            if(link)continuation(key,fall);
            // Even a predicated BL has a distinct proved bypass path.
            if(cond!==14)next(fall,key,"predicated-fallthrough");
        }else if(((op&0xff7ff000)>>>0)===(0xe51f0000|((op>>>12&15)<<12))>>>0&&(op>>>12&15)<13){
            const reg=op>>>12&15,pool=p+8+((op&0x00800000)?1:-1)*(op&4095);
            if(!fit(pool,4)||(pool&3)){opaque(key,"unproved-arm-literal-read",key);continue;}
            literalWords.add(pool);
            if(fit(fall,4)&&w(fall)===(0xe12fff10|reg)>>>0&&sites.has(fall)&&pool!==p&&pool!==fall){
                // This receipt applies to the LDR->BX path only. Independently
                // arriving at BX earns neither the target nor closure.
                const raw=w(pool);
                if(!rooted.has(fall))rooted.set(fall,{key:fall,from:key,kind:"literal-bx-pair",width:4});
                if(!(raw&1)&&(raw&3))opaque(fall,"unaligned-arm-literal-target",key);
                else next(raw,fall,"literal-bx-target");
            }else next(fall,key,"sequential");
        }else if(linear(op,false))next(fall,key,"sequential");
        else opaque(key,"unsupported-rooted-transfer",key);
    }
    // A continuation independently reached by a genuine edge is rooted;
    // the response still lists the call-site hypothesis separately.
    for(const [id,o] of unknown)if(o.reason==="unproved-call-continuation"&&rooted.has(o.key))unknown.delete(id);
    for(const pool of literalWords)if(rooted.has(pool)||rooted.has(pool|1)||rooted.has(pool+3)||rooted.get(pool-1)?.width===4)
        return result("rooted-code-literal-overlap");
    return result(null);
}
module.exports={analyze};
