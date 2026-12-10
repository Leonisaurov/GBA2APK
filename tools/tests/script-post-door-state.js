"use strict";
const t=require("node:assert/strict"),{discover}=require("../script-post-door-state"),B=0x08000000;
function fixture(z){
    const r=Buffer.alloc(0x2000),at=p=>B+z+p,H=(p,...v)=>v.forEach((x,i)=>r.writeUInt16LE(x,z+p+2*i)),
        W=(p,x)=>r.writeUInt32LE(x,z+p),V=(p,...v)=>v.forEach((x,i)=>r.writeUInt8(x,z+p+i)),
        L=(p,q)=>{const d=(q-p-4)>>1;H(p,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    const runner=0x120,half=0x200,vars=0x240,varPtr=0x290,clr=0x300,set=0x320,bitoff=0x350,biton=0x390,ptr=0x3d0,
        base=0x400,prior=0x810,opClose=z?35:45,opWait=z?36:46,opVar=z?9:10,opClear=z?13:14,opSet=z?17:18;
    H(runner+84,0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20);
    L(runner+106,0x1a0);H(0x1a0,0x4708);
    H(half,0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770);
    H(vars,0xb530,0x1c05);L(vars+4,half);H(vars+8,0x0400,0x0c00);L(vars+12,varPtr);
    H(vars+16,0x1c04,0x1c28);L(vars+20,half);H(vars+24,0x8020,0x2000,0xbc30,0xbc02,0x4708);
    for(const [a,f,s] of [[clr,bitoff,false],[set,biton,true]]){
        H(a,0xb500);L(a+2,half);H(a+6,0x0400,0x0c00);L(a+10,f);H(a+14,0x2000,0xbc02,0x4708);
        H(f,0xb510,0x0400,0x0c04,0x1c20);L(f+8,ptr);H(f+12,0x1c02,0x2a00,0xd006,0x2007,0x4020,0x2101,0x4081,0x7810);
        H(f+28,...(s?[0x4301,0x7011]:[0x4388,0x7010]),0x2000,0xbc10,0xbc02,0x4708);
    }
    for(const [op,p] of [[opClose,0x900],[opWait,0xa00],[opVar,vars],[opClear,clr],[opSet,set]])W(base+4*op,at(p)+1);
    V(prior,opClose,16,0,13,0,opWait,opVar,0x21,0x40,1,0,opClear,0x77,0,
        opVar,0x32,0x40,1,0,opSet,0x78,0,opSet,4,0x40,0xf0);
    const close={base:at(base),end:at(base+256),runner:at(runner),offset:at(prior),frontier:at(prior+6),
        records:[{offset:at(prior),opcode:opClose,target:at(0x900)+1,kind:"animated-door-close",params:[2,2],operands:[16,13]},
            {offset:at(prior+5),opcode:opWait,target:at(0xa00)+1,kind:"animated-door-wait",params:[],operands:[]}]};
    const catalog={opcodes:new Map([[opVar,{kind:"var",arity:2,target:at(vars)+1}],
        [opClear,{kind:"bit",arity:1,target:at(clr)+1}],[opSet,{kind:"bit",arity:1,target:at(set)+1}]])};
    return {r,at,H,W,V,L,opts:{close,catalog},prior,opClear,opSet,opVar,base,bitoff,biton,vars,half,varPtr,ptr,set};
}
let rejects=0;
for(const z of [0,0x300]){
    const f=fixture(z),actual=discover(f.r,f.opts);
    t.equal(actual.frontier,f.at(f.prior+25));
    t.deepEqual(actual.records.map(x=>[x.kind,x.operands]),
        [["var",[0x4021,1]],["bit-clear",[0x77]],["var",[0x4032,1]],["bit-set",[0x78]],["bit-set",[0x4004]]]);
    f.V(f.prior+25,0xaa);
    t.deepEqual(discover(f.r,f.opts),actual);
    for(const edit of [
        f=>delete f.opts.close,f=>f.opts.close.frontier++,f=>f.opts.close.records[1].kind="return",
        f=>f.V(f.prior+1,18),f=>f.opts.close.records[1].target+=2,
        f=>f.opts.catalog.opcodes.delete(f.opVar),f=>f.V(f.prior+11,f.opSet),f=>f.V(f.prior+19,f.opClear),
        f=>f.V(f.prior+9,2),f=>f.V(f.prior+15,0x21),f=>f.V(f.prior+23,8),f=>f.V(f.prior+20,0x77),
        f=>f.L(f.vars+20,f.half+2),f=>f.H(f.bitoff+28,0x4301),f=>f.H(f.biton+30,0x7010),
        f=>f.L(f.biton+8,f.ptr+2),f=>f.W(f.base+4*f.opSet,f.at(f.set)+3),f=>f.H(f.half+4,0x7811)
    ]){
        const f=fixture(z);edit(f);t.equal(discover(f.r,f.opts),null,edit.toString());rejects++;
    }
}
console.log("post-door bookkeeping: two relocations, preserved warp boundary and "+rejects+" rejection controls");
