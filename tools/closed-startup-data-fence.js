"use strict";

// Recognize a bounded, fully classified reset graph, separately from the
// caller's trusted data layout. Never manufacture ownership from a pointer
// value, a partial translation inventory, or a proposed speculative seed.
const {inspect:checkRoles}=require("./closed-startup-byte-roles");
const {inspect:checkCopy}=require("./thumb-counted-multiple-copy");
const B=0x08000000, HEADER=0xc0, LIMIT=0x1000, GRAPH_LIMIT=240;
const sign=(x,w)=>x<<(32-w)>>(32-w);
const integral=Number.isSafeInteger;

function inspect(rom,evidence){
    if(!Buffer.isBuffer(rom)||rom.length<HEADER+16||rom.length>LIMIT||rom[0xb2]!==0x96||
        !Array.isArray(evidence?.ranges)||!evidence.ranges.length||evidence.ranges.length>32)
        return null;
    const fits=(p,n)=>integral(p)&&p>=HEADER&&p<=rom.length-n;
    const w=p=>rom.readUInt32LE(p),h=p=>rom.readUInt16LE(p);
    const rolesByStart=new Map(),occupied=new Uint8Array(rom.length);
    function mark(p,n,kind,tag=kind){
        if(!fits(p,n))return false;
        const old=rolesByStart.get(p);
        if(old)return old.tag===tag&&old.bytes===n;
        if(occupied.subarray(p,p+n).some(Boolean))return false;
        occupied.fill(1,p,p+n);
        rolesByStart.set(p,{start:B+p,bytes:n,kind,tag});
        return true;
    }
    const head=w(0),arm=8+4*sign(head&0xffffff,24);
    if(head>>>24!==0xea||arm%4||!mark(arm,8,"arm"))return null;
    const ldr=w(arm),reg=(ldr>>>12)&15,pool=arm+8+((ldr&0x00800000)?1:-1)*(ldr&4095);
    if(((ldr&0xff7f0000)>>>0)!==0xe51f0000||reg>=13||
        w(arm+4)!==((0xe12fff10|reg)>>>0)||pool%4||!mark(pool,4,"literal"))return null;
    const raw=w(pool),entry=raw-B-1;
    if(!(raw&1))return null;

    const todo=[],seen=new Set(),incoming=new Map(),loads=new Set(),copyEffects=new Set();
    const enqueue=(p,from)=>{
        if(!fits(p,2)||p%2)return false;
        const address=B+p, prev=incoming.get(address);
        if(prev)prev.from.add(B+from);
        else {incoming.set(address,{complete:true,from:new Set([B+from])});todo.push(p);}
        return true;
    };
    if(!enqueue(entry,arm+4))return null;
    while(todo.length){
        const p=todo.pop(),op=h(p);
        if(seen.size>=GRAPH_LIMIT)return null;
        seen.add(p);
        if((op&0xf800)===0xf000){
            if(!mark(p,4,"thumb","bl")||(h(p+2)&0xf800)!==0xf800)return null;
            const target=p+4+4096*sign(op&2047,11)+2*(h(p+2)&2047);
            // Only an exact singleton BX LR is admitted: it consumes this
            // unique call's live link without effects. No general BX guesses.
            if(target%2||!fits(target,2)||h(target)!==0x4770||!mark(target,2,"thumb","callee")||
                !enqueue(p+4,target))return null;
            continue;
        }
        if(!mark(p,2,"thumb"))return null;
        if((op&0xf800)===0xe000){
            if(!enqueue(p+4+2*sign(op&2047,11),p))return null;
        }else if((op&0xf000)===0xd000&&((op>>>8)&15)<14){
            if(!enqueue(p+2,p)||!enqueue(p+4+2*sign(op&255,8),p))return null;
        }else if((op&0xf800)===0x4800){
            if(!mark(((p+4)&~3)+4*(op&255),4,"literal")||!enqueue(p+2,p))return null;
        }else if((op&0xf800)===0x2000||(op&0xf800)===0x3800){
            if(!enqueue(p+2,p))return null; // MOVS or SUBS low register, imm8
        }else if((op&0xf000)===0xc000){
            // These instructions are provisional until the closed graph's
            // complete incoming edge sets and the copy induction are checked.
            copyEffects.add(p);
            if(op&0x0800)loads.add(p);
            if(!enqueue(p+2,p))return null;
        }else return null;
    }

    // Cartridge GPIO registers can override these canonical ROM lanes.
    if(evidence.ranges.some(r=>!r||!integral(r.start)||r.start<B+0xcc))return null;
    const roles=checkRoles(rom,{rootedSpans:[...rolesByStart.values()],dataLayout:evidence});
    if(roles.status!=="roles-checked"||roles.ledger.conflictedBytes!==0)return null;
    for(const p of loads){
        const start=p-6, prev=incoming.get(B+start)?.from;
        if(!prev||prev.size!==1)return null;
        const plan=checkCopy(rom,{entry:B+start,predecessor:[...prev][0],incoming,owns:roles.owns});
        if(!plan||!copyEffects.delete(p)||!copyEffects.delete(plan.store-B))return null;
    }
    if(copyEffects.size)return null;

    const spans=evidence.ranges.map(({start,bytes})=>[start,start+bytes]);
    return Object.freeze({
        admission:false,
        roleCount:rolesByStart.size,
        dataRangeCount:spans.length,
        intersects(address,bytes){
            if(!integral(address)||!integral(bytes)||bytes<1||address<B||
                address>=B+0x02000000||bytes>B+0x02000000-address)return false;
            return spans.some(([a,b])=>address<b&&a<address+bytes);
        }
    });
}

module.exports={inspect};
