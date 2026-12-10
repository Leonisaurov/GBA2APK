"use strict";
const t=require("node:assert/strict"),{discover}=require("../script-dialogue-release"),B=0x08000000;
function fixture(z){
    const r=Buffer.alloc(0x2400),at=p=>B+z+p,H=(p,...v)=>v.forEach((x,i)=>r.writeUInt16LE(x,z+p+2*i)),
        W=(p,x)=>r.writeUInt32LE(x,z+p),V=(p,...v)=>v.forEach((x,i)=>r.writeUInt8(x,z+p+i)),
        L=(p,q)=>{const d=(q-p-4)>>1;H(p,0xf000|(d>>11&2047),0xf800|(d&2047));},
        lit=(p,j,q,v)=>{H(p,0x4800|j<<8|((q-((p+4)&~3))/4));W(q,v);};
    const runner=0x180,base=0x400,half=0x500,old=0x600,sc=0x700,child=0x760,cart=0x7a4,
        vf=0x800,pointer=0x830,rel=0x900,end=0x970,reset=0x9a0,unlock=0xa00,stop=0xa40,
        ask1=0xb00,ask2=0xb40,music1=0xb80,music2=0xbc0,upper=0xc00,lower=0xd00;
    const arena=0x02004000+z,ops=z?[11,12,13]:[37,38,39],msgOps=z?[1,2,3,4,5,6]:[20,21,22,23,24,25],
        lhs=0x4200+z,value=z?6:3;
    H(runner+84,0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20);
    L(runner+106,0x220);H(0x220,0x4708);
    H(half,0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770);
    ops.forEach((x,i)=>W(base+4*x,at([vf,rel,end][i])+1));
    H(vf,0xb530,0x1c05);L(vf+4,half);H(vf+8,0x0400,0x0c00);L(vf+12,pointer);H(vf+16,0x1c04,0x1c28);
    L(vf+20,half);H(vf+24,0x8020,0x2000,0xbc30,0xbc02,0x4708);
    H(rel,0xb500);L(rel+2,unlock);H(rel+6,0x20ff,0x2100,0x2200);L(rel+12,0x840);
    H(rel+16,0x1c01,0x0609,0x0e09,0x00c8,0x1840,0x0080);
    lit(rel+28,1,rel+52,arena);H(rel+30,0x1840);L(rel+32,0x842);L(rel+36,0x844);L(rel+40,reset);
    H(rel+44,0x2000,0xbc02,0x4708);
    H(reset,0xb530,0x2400);lit(reset+4,5,reset+44,arena);
    H(reset+6,0x00e0,0x1900,0x0080,0x1941,0x7808,0x07c0,0x2800,0xd002,0x1c08);
    L(reset+24,0x846);H(reset+28,0x1c60,0x0600,0x0e04,0x2c0f,0xd9ef,0xbc30,0xbc01,0x4700);
    H(unlock,0xb500);L(unlock+2,0x848);H(unlock+6,0x2000,0x2101);L(unlock+10,0x84a);
    lit(unlock+14,1,unlock+24,0x03000100+z);H(unlock+16,0x2000,0x7008,0xbc01,0x4700);
    H(end,0xb500);L(end+2,stop);H(end+6,0x2000,0xbc02,0x4708);H(stop,0x2100,0x7041,0x6081,0x4770);
    V(old,ops[0],lhs&255,lhs>>8,value,0);
    V(sc+16,ops[0],lhs&255,lhs>>8,value+1,0,ops[1],ops[2],0xaa);
    const funcs=[ask1,ask2,music1,music2,upper,lower],roles=["literal-word","standard","message","message-wait","button-wait","return"],
        parms=[[1,4],[1],[4],[],[],[]],natives={3:{tag:at(0xf00)+1,width:26},4:{tag:at(0xf60)+1,width:164}};
    for(let i=0;i<6;i++)W(base+4*msgOps[i],at(funcs[i])+1);
    W(cart,at(child));V(child,msgOps[2],0,0,0,0,msgOps[3],msgOps[4],msgOps[5]);
    const shared={base:at(base),end:at(base+256),runner:at(runner)},compact=(parent,source)=>{
        V(parent,msgOps[0],0);W(parent+2,at(source));V(parent+6,msgOps[1],1);
        const operands=[[0,at(source)],[1],[0],[],[],[]];
        const records=[parent,parent+6,child,child+5,child+6,child+7].map((d,i)=>({
            offset:at(d),opcode:msgOps[i],target:at(funcs[i])+1,kind:roles[i],params:parms[i],operands:operands[i],
            ...(natives[i]?{nativeYield:natives[i]}:{})
        }));
        return {...shared,parent:at(parent),source:at(source),continuation:at(parent+8),child:at(child),cart:at(cart),
            childCursor:at(child+5),buttonReturnCursor:at(child+7),standardSite:at(ask2+24),messageHandler:at(music1),records};
    };
    const third=compact(sc,0x1080),fourth=compact(sc+8,0x1090);
    const engine={...shared,catalog:{
        kinds:new Map([...third.records.slice(0,5).map(r=>[r.opcode,r]),
            [ops[1],{kind:"release",target:at(rel)+1,params:[]}]]),
        opcodes:new Map([[msgOps[5],third.records[5]],[ops[0],{kind:"var",arity:2,target:at(vf)+1}],
            [ops[2],{kind:"end",arity:0,target:at(end)+1}]]),
        stds:new Map([[msgOps[1],{first:at(cart-4),end:at(cart+12),at:at(ask2+24)-B}]])}};
    const state={...shared,half:at(half),offset:at(old),frontier:at(old+5),
        records:[{offset:at(old),opcode:ops[0],target:at(vf)+1,kind:"var",params:[2,2],operands:[lhs,value]}]};
    return {r,H,W,V,L,at,sc,cart,old,vf,reset,stop,ops,msgOps,lhs,value,opts:{third,fourth,state,engine}};
}
let negatives=0;
for(const z of [0,0x300]){
    const f=fixture(z),p=discover(f.r,f.opts);
    t.equal(p.frontier,f.at(f.sc+23));
    t.deepEqual(p.records.map(r=>[r.kind,r.operands]),[["var",[f.lhs,f.value+1]],["release-map-actors",[]],["end",[]]]);
    f.V(f.sc+23,0xff);t.deepEqual(discover(f.r,f.opts),p);
    for(const edit of [
        x=>delete x.opts.third,x=>x.opts.third.continuation++,x=>x.opts.fourth.parent++,x=>x.opts.fourth.source++,
        x=>x.opts.fourth.records[1].operands[0]++,x=>x.opts.fourth.cart+=4,x=>x.opts.fourth.records[3].params=[1],
        x=>x.opts.state.records.push(x.opts.state.records[0]),x=>x.V(x.old+3,x.value+1),
        x=>x.V(x.sc+19,x.value),x=>x.V(x.sc+17,(x.lhs+1)&255),x=>x.L(x.vf+20,x.vf),x=>x.H(x.reset+14,0x7848),
        x=>x.H(x.stop+2,0x7040),x=>x.V(x.sc+21,x.ops[2]),x=>x.V(x.sc+22,x.msgOps[5])
    ]){
        const x=fixture(z);edit(x);t.equal(discover(x.r,x.opts),null,edit.toString());negatives++;
    }
}
console.log("native compact pair release: two relocations, "+negatives+" denials and untouched next root");
