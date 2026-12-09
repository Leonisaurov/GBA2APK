"use strict";

// Independently model a closed, bounded ROM code corridor starting at reset.
// The only memory-writing instruction admitted is an ordinary CpuFastSet into
// canonical WRAM. The resulting data ownership is scoped to this closed graph,
// not inferred from compiler-emitted blocks or lexical proximity to the SWI.
const ROM=0x08000000,MAX_ROM=0x02000000,MAX_STATES=1024,MAX_WORDS=64;
const sx=(x,b)=>x<<(32-b)>>(32-b);

function analyze(rom){
    const denied=reason=>({status:"indeterminate",reason,copies:[]});
    if(!Buffer.isBuffer(rom)||rom.length<0x104||rom.length>MAX_ROM)return denied("rom");
    const fit=(a,n)=>Number.isSafeInteger(a)&&a>=ROM+0x100&&a<=ROM+rom.length-n;
    const word=a=>rom.readUInt32LE(a-ROM), half=a=>rom.readUInt16LE(a-ROM);
    const header=word(ROM);
    if(header>>>24!==0xea)return denied("reset-branch");
    const start=ROM+8+4*sx(header&0xffffff,24);
    const queue=[],seen=new Set(),code=new Set(),literal=new Set(),copies=new Map();
    function mark(map,a,n){for(let i=0;i<n;i++)map.add(a+i);}
    function enqueue(key,regs){
        const signature=key+":"+regs.join(",");
        if(!seen.has(signature)){
            seen.add(signature);
            if(seen.size>MAX_STATES)throw Error("flow-budget");
            queue.push({key,regs});
        }
    }
    function load(addr){
        if((addr&3)||!fit(addr,4))throw Error("literal-range");
        mark(literal,addr,4);return word(addr);
    }
    function register(regs,r,value){const next=regs.slice();next[r]=value;return next;}
    const afterCopy=regs=>[null,null,null,null,...regs.slice(4)];
    function copy(key,regs){
        const [source,destination,control]=regs;
        if([source,destination,control].some(x=>x===null))throw Error("unknown-copy-arguments");
        if((control&~0x1fffff)!==0||control===0||(control&7)||control>MAX_WORDS)
            throw Error("copy-control");
        const words=control,bytes=4*words;
        if((source&3)||!fit(source,bytes))throw Error("copy-source");
        const end=destination+bytes;
        if((destination&3)||!(destination>=0x02000000&&end<=0x02040000||
                              destination>=0x03000000&&end<=0x03007ffc))
            throw Error("copy-destination");
        const prior=copies.get(key);
        if(prior&&(prior.source!==source||prior.destination!==destination||prior.control!==control))
            throw Error("copy-argument-join");
        if(!prior)copies.set(key,{site:key,source,destination,words,control});
    }
    try{
        enqueue(start,Array(13).fill(null));
        for(let i=0;i<queue.length;i++){
            const {key,regs}=queue[i],t=!!(key&1),a=key-Number(t),w=t?2:4;
            if((a&(w-1))||!fit(a,w))return denied("code-range");
            mark(code,a,w);
            const fall=key+w, op=t?half(a):word(a);
            if(t){
                if((op&0xf800)===0xe000)enqueue((a+4+2*sx(op&2047,11))|1,regs);
                else if((op&0xf000)===0xd000&&(op>>>8&15)<14){
                    enqueue((a+4+2*sx(op&255,8))|1,regs);enqueue(fall,regs);
                }else if((op&0xf800)===0x4800){
                    enqueue(fall,register(regs,op>>>8&7,load(((a+4)&~3)+4*(op&255))));
                }else if((op&0xf800)===0x2000){
                    enqueue(fall,register(regs,op>>>8&7,op&255));
                }else if(op===0xdf0c){copy(key,regs);enqueue(fall,afterCopy(regs));}
                else if(op===0x46c0)enqueue(fall,regs);
                else return denied("unsupported-thumb-flow");
            }else{
                const cond=op>>>28;
                if(cond===15)return denied("unsupported-arm-condition");
                if(cond!==14)enqueue(fall,regs);
                if((op&0x0f000000)===0x0a000000){
                    enqueue(a+8+4*sx(op&0xffffff,24),regs);
                }else if((op&0x0fffffff)===0x0f0c0000){
                    copy(key,regs);enqueue(fall,afterCopy(regs));
                }else if((op&0x0fffffff)===0x01a00000){
                    enqueue(fall,regs);
                }else if((op&0x0f7f0000)===0x051f0000&&(op>>>12&15)<13){
                    const literalAddress=a+8+((op&0x800000)?1:-1)*(op&4095);
                    enqueue(fall,register(regs,op>>>12&15,load(literalAddress)));
                }else if((op&0x0ffffff0)===0x012fff10&&(op&15)<13){
                    const target=regs[op&15];
                    if(target===null||(!(target&1)&&(target&3)))return denied("unknown-bx-target");
                    enqueue(target,regs);
                }else return denied("unsupported-arm-flow");
            }
        }
    }catch(e){return denied(e.message);}
    if(!copies.size)return denied("no-copies");
    for(const byte of code)if(literal.has(byte))return denied("code-literal-overlap");
    // No instruction bytes reused in two modes, even when both interpretations
    // independently decode as supported operations.
    const modes=new Map();
    for(const {key} of queue){
        const t=key&1,a=key-t;
        for(let i=0;i<(t?2:4);i++){
            if(modes.has(a+i)&&modes.get(a+i)!==t)return denied("cross-mode-code");
            modes.set(a+i,t);
        }
    }
    const result=[];
    for(const c of copies.values()){
        for(let i=0;i<c.words*4;i++)if(code.has(c.source+i)||literal.has(c.source+i))
            return denied("source-code-or-literal");
        result.push({...c,data:Array.from({length:c.words},(_,i)=>word(c.source+4*i))});
    }
    return {status:"proved",reason:null,copies:result.sort((a,b)=>a.site-b.site)};
}
module.exports={analyze};
