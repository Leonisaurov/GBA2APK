"use strict";
// This checker is deliberately private to the synthetic fixture. It
// needs an independently accepted .data copy tuple and exact consumer
// start. It is not a scan or an admission rule for arbitrary programs.
const assert=require("node:assert/strict");
const {guard}=require("../../tools/thumb-gnu-startup-copy");
const ROM=0x08000000,IWRAM=0x03000000,END=0x03007f00,WORDS=258,BYTES=WORDS*4;
const value=(slot,i)=>i<2?0:slot+8*((i-2)>>>1);
const ADD=(d,a,b)=>0x1800|(b<<6)|(a<<3)|d;
const MOV=(d,s)=>s<<3|d; // LSLS #0 alias
const LDR=(d,b,n)=>0x6800|((n/4)<<6)|(b<<3)|d;
const SUB=(d,n)=>0x3800|(d<<8)|n;
const CMP=(a,b)=>0x4280|(b<<3)|a;

function inspect(b,copy,start){
    const h=p=>b.readUInt16LE(p),w=p=>b.readUInt32LE(p);
    const {src,dst,end,site,link}=copy;
    if(![start,src,dst,end,site,link].every(Number.isInteger)||
        start<0xc0||(start&1)||start+34>src-ROM||(src|dst|end)&3||
        dst<IWRAM||dst>=END||end>END||end<=dst||src-ROM<0xc0||
        src-ROM>b.length||end-dst>b.length-(src-ROM))return null;
    if((h(start)&0xf800)!==0x4800)return null;
    const base=(h(start)>>>8)&7,lit=((start+4)&~3)+4*(h(start)&255);
    if(lit<start+34||lit+4>src-ROM)return null;
    const slot=w(lit),from=src+slot-dst;
    if((slot&7)||slot<dst||slot>=end||BYTES>end-slot||
        from<ROM||BYTES>b.length-(from-ROM))return null;

    // Closed local semantics: base + binOffset; remember address,
    // load link at +4; compare to the former bucket address (-8).
    // If nonempty, perform both allocator node loads through the
    // same node register, not an unrelated or reloaded base.
    const add=h(start+2),tmp=add&7,disp=(add>>>6)&7;
    if(add!==ADD(tmp,base,disp)||base===disp||tmp===base)return null;
    const prior=h(start+4)&7,node=h(start+6)&7;
    if(new Set([prior,node,tmp]).size!==3||h(start+4)!==MOV(prior,tmp)||
        h(start+6)!==LDR(node,tmp,4)||h(start+8)!==SUB(prior,8)||h(start+10)!==CMP(node,prior))
        return null;
    // Distinct local exits: legacy witness returns directly when
    // empty; alternate witness branches to a separate empty return
    // and computes the low-bit mask before the two node loads.
    if(h(start+12)!==0xd100)return null;
    let loads=start+16;
    if(h(start+14)!==0x4770){
        const b=h(start+14);
        if((b&0xf800)!==0xe000||start+18+((b<<21)>>20)!==start+32||
           h(start+32)!==0x4770||h(loads)!==(0x2003|(prior<<8)))return null;
        loads+=2;
    }
    const lo=h(loads)&7,hi=h(loads+2)&7;
    if(new Set([lo,hi,node]).size!==3||h(loads)!==LDR(lo,node,4)||
        h(loads+2)!==LDR(hi,node,8)||h(loads+4)!==0x4770)return null;
    for(let i=0;i<WORDS;++i)
        if(w(from-ROM+4*i)!==value(slot,i))return null;
    return {site,link,src:from,dst:slot,end:slot+BYTES,copyEnd:end,kind:"newlibMallocBins"};
}

function make(shift,roles,alt){
    const b=Buffer.alloc(0x900),start=0x140+shift,pool=0x1a0+shift,src=ROM+0x400+shift;
    const copy={site:ROM+0x126+shift,link:ROM+0x119+shift,src,dst:0x03001540,end:0x03001978};
    const slot=copy.dst+8;
    const [base,disp,tmp,prior,node,lo,hi]=roles;
    const op=[0x4800|(base<<8)|((pool-((start+4)&~3))/4),ADD(tmp,base,disp),
        MOV(prior,tmp),LDR(node,tmp,4),SUB(prior,8),CMP(node,prior),0xd100,alt?0xe007:0x4770,
        ...(alt?[0x2003|(prior<<8)]:[]),LDR(lo,node,4),LDR(hi,node,8),0x4770];
    op.forEach((v,i)=>b.writeUInt16LE(v,start+2*i));if(alt)b.writeUInt16LE(0x4770,start+32);b.writeUInt32LE(slot,pool);
    const pos=copy.src-ROM+slot-copy.dst;
    for(let i=0;i<WORDS;++i)b.writeUInt32LE(value(slot,i),pos+i*4);
    return {b,start,pool,copy,slot,pos};
}
for(const [shift,roles,alt] of [[0,[7,2,3,4,5,1,6],false],[0x50,[5,3,3,2,7,3,1],true]]){
    // Register-role permutation controls, including R5 as literal
    // base and LDR/LDR via R7 node. ADD may reuse the index register.
    const r=roles;
    const {b,start,pool,copy,slot,pos}=make(shift,r,alt);
    const p=inspect(b,copy,start);
    assert.deepEqual(p,{site:copy.site,link:copy.link,src:ROM+pos,dst:slot,end:slot+BYTES,copyEnd:copy.end,kind:"newlibMallocBins"});
    const fmt=guard([p]),g=new Function("R",`return ${fmt.slice(3).split("){R[0]")[0]}`);
    for(const i of [0,2,257]){
        const regs=[];regs[1]=p.src+4*i;regs[2]=p.dst+4*i;regs[3]=p.copyEnd-regs[2];regs[4]=p.copyEnd;regs[14]=p.link;
        assert.equal(g(regs),true);
        for(const k of [1,2,3,4,14]){const bad=regs.slice();bad[k]+=4;assert.equal(g(bad),false);}
    }
    for (const i of [0,1,2,100,257]){
        const x=Buffer.from(b);x.writeUInt32LE(value(slot,i)^4,pos+4*i);assert.equal(inspect(x,copy,start),null);
    }
    for(const bad of [slot+4,slot+8,slot-8,slot+BYTES,slot+0x8000]){
        const x=Buffer.from(b);x.writeUInt32LE(bad,pool);assert.equal(inspect(x,copy,start),null);
    }
    for(const [off,op] of [[12,0xd000],[alt?20:18,LDR(r[6],r[0],8)],[alt?22:20,0x46c0]]){
        const x=Buffer.from(b);x.writeUInt16LE(op,start+off);assert.equal(inspect(x,copy,start),null);
    }
    assert.equal(inspect(b,{...copy,end:slot+BYTES-4},start),null,"CRT source/dst partial even with remaining ROM bytes");
    assert.equal(inspect(b.subarray(0,pos+BYTES-4),copy,start),null,"ROM clipped in last word");
    assert.equal(inspect(b,{...copy,src:copy.src+2},start),null,"misaligned source");
    assert.equal(inspect(b,{...copy,dst:copy.dst+0x8000,end:copy.end+0x8000},start),null,"mirrored CRT tuple");
}
console.log("PASS 2 original rotated-register consumers, 516 recurrence values, exact writeback and negative owner/bounds checks");
