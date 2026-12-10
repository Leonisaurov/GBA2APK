"use strict";
const t=require("node:assert/strict"),{discover}=require("../script-map-entry-orientation"),B=0x08000000;
function fixture(z){
    const r=Buffer.alloc(0x3000),at=p=>B+z+p,H=(p,...v)=>v.forEach((x,i)=>r.writeUInt16LE(x,z+p+2*i)),
        W=(p,x)=>r.writeUInt32LE(x,z+p),V=(p,...v)=>v.forEach((x,i)=>r.writeUInt8(x,z+p+i)),
        L=(p,q)=>{const d=(q-p-4)>>1;H(p,0xf000|((d>>11)&2047),0xf800|(d&2047));},
        lit=(p,j,q,v)=>{H(p,0x4800|j<<8|((q-((p+4)&~3))/4));W(q,v);};
    const base=0x400,runner=0x200,half=0x300,a=0x500,vg=0x540,body=0x580,lookup=0x600,
        orient=0x640,field=0x700,e=0x760,stop=0x780,apply=0x7a0,actor=0x2030000+z,slot=0x3005000+z,
        v=0x900,p=0x940,s=0xa00,dst=0xb00,head=0xb70,ops=z?[37,2]:[20,23],dir=z?3:1;
    H(half,0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770);
    W(base+4*ops[0],at(a)+1);W(base+4*ops[1],at(e)+1);
    H(a,0xb510,0x1c04);L(a+4,half);H(a+8,0x0400,0x0c00);L(a+12,vg);
    H(a+16,0x68a1,0x780b,0x3101,0x60a1,0x0600,0x0e00);lit(a+28,1,a+48,slot);
    H(a+30,0x680a,0x7951,0x7912);L(a+36,body);H(a+40,0x2000,0xbc10,0xbc02,0x4708);
    H(vg,0xb510,0x0400,0x0c04,0x1c20);L(vg+8,0x820);H(vg+12,0x2800,0xd001,0x8800,0xe000,0x1c20,0xbc10,0xbc02,0x4708);
    lit(apply+34,1,apply+48,slot);
    H(body,0xb510,0xb081,0x0600,0x0e00,0x0609,0x0e09,0x0612,0x0e12,0x061b,0x0e1c,0x466b);
    L(body+22,lookup);H(body+26,0x0600,0x2800,0xd109,0x4668,0x7801,0x00c8,0x1840,0x0080);
    lit(body+42,1,body+60,actor);H(body+44,0x1840,0x1c21);L(body+48,orient);H(body+52,0xb001,0xbc10,0xbc01,0x4700);
    H(lookup,0xb510,0x1c1c,0x0600,0x0e00,0x0609,0x0e09,0x0612,0x0e12);L(lookup+16,0x830);
    H(lookup+20,0x7020,0x0600,0x0e00,0x2810,0xd001,0x2000,0xe000,0x2001,0xbc10,0xbc02,0x4708);
    H(orient,0xb570,0x1c06,0x0609,0x0e09);L(orient+8,field);
    H(orient+12,0x7870,0x06c0,0x2800,0xdb18,0x7930,0x0104,0x1824,0x00a4);lit(orient+28,5,orient+76,0x2020000+z);
    H(orient+30,0x1964,0x7e30,0x0700,0x0f00);L(orient+38,0x832);
    H(orient+42,0x1c01,0x0609,0x0e09,0x1c20);L(orient+50,0x834);
    H(orient+54,0x7931,0x0108,0x1840,0x0080,0x1940,0x2100);L(orient+66,0x836);H(orient+70,0xbc70,0xbc01,0x4700);
    H(field,0xb510,0x1c03,0x0609,0x0e0a,0x1c14,0x7e18,0x0700,0x0f00,0x1c19,0x3120,0x7008,
        0x7858,0x0780,0x2800,0xdb08,0x200f,0x1c11,0x4001,0x7e1a,0x2010,0x4240,0x4010,0x4308,0x7618,
        0x0122,0x7e19,0x200f,0x4008,0x4310,0x7618,0xbc10,0xbc01,0x4700);
    H(e,0xb500);L(e+2,stop);H(e+6,0x2000,0xbc02,0x4708);H(stop,0x2100,0x7041,0x6081,0x4770);
    V(v,4);W(v+1,at(p));V(v+5,0);H(p,0x4042,9);W(p+4,at(s));H(p+8,0);
    V(s,ops[0],255,0,dir,ops[1],0x11);
    const entry=[at(dst),0,at(v),0,0,0,0];entry.forEach((n,i)=>W(head+4*i,n));
    const engine={base:at(base),end:at(base+256),runner:at(runner),catalog:{opcodes:new Map([[ops[1],{kind:"end",arity:0,target:at(e)+1}]])}};
    const state={base:engine.base,end:engine.end,runner:engine.runner,half:at(half),frontier:at(0xc00),records:[{kind:"var",operands:[0x4042,9]}]};
    const warp={base:engine.base,end:engine.end,runner:engine.runner,half:at(half),offset:at(0xc00),
        destination:{index:0,header:at(head),layout:at(dst),group:0,number:0,selector:-1}};
    const worldPlans=[{headerBegin:at(head),groups:[0],records:[entry],triggers:new Map([
        [at(v),{addr:at(v),tag:4,target:at(p)}],[at(v+5),{addr:at(v+5),tag:0,target:0}]]),
        predicates:new Map([[at(p),{addr:at(p),lhs:0x4042,rhs:9,target:at(s)}],[at(p+8),{addr:at(p+8),lhs:0,rhs:0,target:0}]])}];
    const previous={kind:"offline-structure-only",object:{id:255,arena:actor,resolver:at(0x830)},
        readers:{half:at(half)},apply:{handler:at(apply)+1}};
    return {r,at,H,W,V,L,a,body,field,lookup,s,v,p,dir,ops,opts:{warp,state,engine,worldPlans,previous}};
}
let rejects=0;
for(const z of [0,0x300]){
    const f=fixture(z),got=discover(f.r,f.opts);
    t.equal(got.frontier,f.at(f.s+5));
    t.deepEqual(got.records.map(r=>r.operands),[[255,f.dir],[]]);
    t.deepEqual(got.readers,[{at:f.at(f.a+18),reg:3,src:1,plus:0}]);
    f.V(f.s+5,0x66);t.deepEqual(discover(f.r,f.opts),got);
    for(const edit of [
        f=>f.opts.state.records[0].operands[1]++,f=>f.opts.state.frontier++,f=>f.opts.warp.destination.index++,
        f=>f.opts.worldPlans[0].triggers.clear(),f=>f.opts.worldPlans[0].predicates.delete(f.at(f.p+8)),
        f=>f.V(f.v,2),f=>f.H(f.p+2,8),f=>f.V(f.s+1,254),f=>f.V(f.s+3,5),f=>f.V(f.s+4,f.ops[0]),
        f=>f.H(f.a+18,0x780a),f=>f.W(f.a+48,0x3005600),f=>f.H(f.body+34,0x7800),
        f=>f.L(f.lookup+16,0x832),f=>f.H(f.field+46,0x7658)
    ]){
        const f=fixture(z);edit(f);t.equal(discover(f.r,f.opts),null,edit.toString());rejects++;
    }
}
console.log("native map-entry orientation and END: two relocations and "+rejects+" rejection controls");
