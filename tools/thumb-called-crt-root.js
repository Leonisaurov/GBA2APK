"use strict";

const structural = require("./thumb-called-crt-copy");
const B = 0x08000000;
const sext = (x,b)=>(x<<(32-b))>>(32-b);

// A closed reset-rooted *subset* of ARMv4T, not a general disassembler.
// An independent authority must authenticate every immutable source range.
// The exact terminal self-branch is required: no opaque exit is accepted.
function inspectResetCorridor(rom, {registers, owns} = {}) {
    if (!Buffer.isBuffer(rom) || rom.length > 0x2000000 || typeof owns!=="function") return null;
    const fit=(a,n)=>Number.isSafeInteger(a)&&a>=B+0xc0&&a+n<=B+rom.length;
    if (!fit(B+0xc0,4)) return null;
    const H=a=>rom.readUInt16LE(a-B), W=a=>rom.readUInt32LE(a-B);
    const reset=W(B);
    if ((reset>>>24)!==0xea) return null;
    const arm=B+8+4*sext(reset&0xffffff,24);
    if (!fit(arm,8)||arm%4) return null;
    const ldr=W(arm), reg=(ldr>>>12)&15;
    if (((ldr&0xff7f0000)>>>0)!==0xe51f0000 || reg===15 ||
        W(arm+4)!==((0xe12fff10|reg)>>>0)) return null;
    const armPool=arm+8+((ldr&0x800000)?1:-1)*(ldr&0xfff);
    if (!fit(armPool,4)||armPool%4) return null;
    const tagged=W(armPool);
    if (tagged%2!==1 || !fit(tagged-1,2)) return null;
    const entry=tagged-1, callers=[], edges=new Map(), roles=[];
    const role=(a,n,type)=>{
        if (!fit(a,n)||roles.some(([p,m])=>p<a+n&&a<p+m)) return false;
        roles.push([a,n,type]); return true;
    };
    const edge=(from,to)=>{
        if(!edges.has(to))edges.set(to,{complete:true,from:new Set()});
        edges.get(to).from.add(from);
    };
    if(!role(arm,8,"arm-code")||!role(armPool,4,"arm-literal"))return null;
    edge(B,arm);edge(arm,arm+4);edge(arm+4,entry);
    let pc=entry, loop=null, prior=null, terminal=null;
    for(let i=0;i<32;i++){
        if(!fit(pc,2)||!role(pc,2,"thumb-code"))return null;
        const ins=H(pc);
        if(ins===0xe7fe&&callers.length){terminal=pc;edge(pc,pc);break;}
        if(ins===0x46c0||(ins&0xf800)===0x2000){
            prior=pc;pc+=2;edge(prior,pc);continue;
        }
        if((ins&0xf800)!==0x4800||prior!==pc-2||!fit(pc,12))return null;
        const start=pc,call=start+6, after=call+4;
        for(let j=0;j<3;j++){
            const p=start+2*j,op=H(p);
            if((op&0xf800)!==0x4800||j&&!role(p,2,"thumb-code"))return null;
            const pool=((p+4)&~3)+4*(op&255);
            if(!fit(pool,4))return null;
            const same=roles.some(([q,n,type])=>q===pool&&n===4&&type==="thumb-literal");
            if(!same&&!role(pool,4,"thumb-literal"))return null;
            edge(p,p+2);
        }
        const hi=H(call),lo=H(call+2);
        if((hi&0xf800)!==0xf000||(lo&0xf800)!==0xf800||!role(call,4,"thumb-code"))return null;
        const target=after+4096*sext(hi&2047,11)+2*(lo&2047);
        if(!fit(target,20)||(loop!==null&&loop!==target))return null;
        loop=target;callers.push({call,predecessor:prior});
        edge(call,loop);edge(loop+18,after);
        prior=null;pc=after;
    }
    if(terminal===null||!role(loop,20,"thumb-copy-loop"))return null;
    for(let p=loop;p<loop+18;p+=2)edge(p,p+2);
    edge(loop+8,loop+18);edge(loop+16,loop+10);
    const accepts=q=>{
        if(roles.some(([p,n])=>p<q.start+q.bytes&&q.start<p+n))return false;
        return owns(q)===true;
    };
    const shape=structural.inspect(rom,{loop,callers,registers,incoming:edges,owns:accepts});
    if(!shape)return null;
    // Only actual rooted entry edges delimit supported block owners. If the
    // emitter renders more owners, the separate matcher must refuse.
    const owners=new Map([loop,shape.load].map(head=>[head+1,{
        resetRooted:true,complete:true,from:new Set(edges.get(head).from),
        prefix:Array.from({length:(shape.load-head)/2+1},(_,i)=>head+2*i)
    }]));
    return {admission:false,entry,terminal,shape,incoming:edges,
        renderWitness:{root:B,complete:true,owners}};
}
module.exports={inspectResetCorridor};
