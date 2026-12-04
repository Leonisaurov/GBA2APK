"use strict";
const t=require("node:assert/strict"),{discover}=require("../script-transition-tail"),B=0x08000000;
function fixture(z){
    const r=Buffer.alloc(0x3000),at=p=>B+z+p,H=(p,...v)=>v.forEach((x,i)=>r.writeUInt16LE(x,z+p+2*i)),
        W=(p,x)=>r.writeUInt32LE(x,z+p),V=(p,...v)=>v.forEach((x,i)=>r.writeUInt8(x,z+p+i)),
        L=(p,q)=>{const d=(q-p-4)>>1;H(p,0xf000|((d>>11)&2047),0xf800|(d&2047));},
        lit=(p,j,q,v)=>{H(p,0x4800|j<<8|((q-((p+4)&~3))/4));W(q,v);};
    const runner=0x180,base=0x400,src=0x650,warp=0x700,transition=0x780,wait=0x800,rel=0xa00,end=0xac0,
        p=0x850,mark=0x900,resume=0x920,set=0x960,clear=0x980,reset=0xa40,unlock=0xa80,stop=0xae0;
    const state=0x03000008+z,ctx=0x03000020+z,lock=0x030000a0+z,actorArena=0x02004000+z,
        ops=z?[11,12,13,14]:[37,38,39,40];
    H(runner+84,0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20);
    L(runner+106,0x220);H(0x220,0x4708);
    ops.forEach((x,i)=>W(base+4*x,at([warp,wait,rel,end][i])+1));
    V(src,ops[0],4,3,255,6,0,12,0,ops[1],ops[2],ops[3],0x99);
    L(warp+110,transition);H(transition,0xb500);L(transition+2,set);
    H(wait,0xb500);L(wait+2,mark);H(wait+6,0x2001,0xbc02,0x4708);
    lit(mark,1,mark+8,state);H(mark+2,0x2001,0x7008,0x4770);
    H(p,0xb510);lit(p+2,4,p+36,state);H(p+4,0x7820,0x2802,0xd014,0x2801,0xd012);
    L(p+14,set);lit(p+18,0,p+40,ctx);L(p+20,runner);H(p+24,0x0600,0x2800,0xd006,0x2001,0xe009);
    H(p+44,0x2002,0x7020);L(p+48,clear);H(p+52,0x2000,0xbc10,0xbc02,0x4708);
    lit(set,1,set+8,lock);H(set+2,0x2001,0x7008,0x4770);
    lit(clear,1,clear+8,lock);H(clear+2,0x2000,0x7008,0x4770);
    H(resume,0xb500);lit(resume+2,1,resume+20,state);H(resume+4,0x2000,0x7008);L(resume+8,set);H(resume+12,0xbc01,0x4700);
    H(rel,0xb500);L(rel+2,unlock);H(rel+6,0x20ff,0x2100,0x2200);L(rel+12,0xb00);
    H(rel+16,0x1c01,0x0609,0x0e09,0x00c8,0x1840,0x0080);
    lit(rel+28,1,rel+52,actorArena);H(rel+30,0x1840);for(const [x,x2] of [[32,0xb02],[36,0xb04],[40,reset]])L(rel+x,x2);
    H(rel+44,0x2000,0xbc02,0x4708);
    H(reset,0xb530,0x2400);lit(reset+4,5,reset+44,actorArena);
    H(reset+6,0x00e0,0x1900,0x0080,0x1941,0x7808,0x07c0,0x2800,0xd002,0x1c08);
    L(reset+24,0xb06);H(reset+28,0x1c60,0x0600,0x0e04,0x2c0f,0xd9ef,0xbc30,0xbc01,0x4700);
    H(unlock,0xb500);L(unlock+2,0xb08);H(unlock+6,0x2000,0x2101);L(unlock+10,0xb0a);
    lit(unlock+14,1,unlock+24,0x03000100+z);H(unlock+16,0x2000,0x7008,0xbc01,0x4700);
    H(end,0xb500);L(end+2,stop);H(end+6,0x2000,0xbc02,0x4708);H(stop,0x2100,0x7041,0x6081,0x4770);
    return {r,at,H,W,V,L,lits:{mark:mark+8,slot:p+36,ctx:p+40,resume:resume+20,actor:reset+44},
        p,src,wait,resume,end,reset,transition,lock,state,ops,clear,opts:{warp:{base:at(base),end:at(base+256),runner:at(runner),
            offset:at(src),frontier:at(src+8),records:[{offset:at(src),opcode:ops[0],target:at(warp)+1,kind:"map-warp-explicit",
                params:[1,1,1,2,2],operands:[4,3,-1,6,12]}]},
            catalog:{opcodes:new Map([[ops[3],{kind:"end",target:at(end)+1,arity:0}]]),
                kinds:new Map([[ops[2],{kind:"release",target:at(rel)+1,params:[]}]])}}};
}
let rejects=0;
for(const z of [0,0x300]){
    const f=fixture(z),actual=discover(f.r,f.opts);
    t.equal(actual.frontier,f.at(f.src+11));
    t.deepEqual(actual.records.map(q=>[q.kind,q.opcode,q.params]),[["wait-script-state",f.ops[1],[]],
        ["release-map-actors",f.ops[2],[]],["end",f.ops[3],[]]]);
    f.V(f.src+11,0xf0);t.deepEqual(discover(f.r,f.opts),actual);
    for(const edit of [
        f=>delete f.opts.warp,f=>f.opts.warp.frontier++,f=>f.opts.warp.records[0].operands[4]++,
        f=>f.opts.warp.records[0].kind="jump",f=>f.opts.catalog.kinds.delete(f.ops[2]),
        f=>f.H(f.wait+6,0x2000),f=>f.W(f.lits.slot,f.state+2),f=>f.W(f.lits.ctx,f.lock),
        f=>f.H(f.p+8,0xd015),f=>f.H(f.p+44,0x2001),f=>f.H(f.resume+4,0x2001),
        f=>f.W(f.lits.resume,f.state+1),f=>f.H(f.clear+2,0x2001),
        f=>f.L(f.transition+2,f.clear),f=>f.H(f.end+6,0x2001),
        f=>f.W(f.lits.actor,0x02001000),f=>f.H(f.reset+14,0x7848)
    ]){
        const x=fixture(z);edit(x);t.equal(discover(x.r,x.opts),null,edit.toString());rejects++;
    }
}
console.log("native post-warp scheduler/release/end tail: two relocations, "+rejects+" rejection controls");
