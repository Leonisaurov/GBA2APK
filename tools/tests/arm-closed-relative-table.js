"use strict";
const assert=require("node:assert/strict"),{inspect}=require("../arm-closed-relative-table");
const B=0x08000000,u=x=>x>>>0;
const layouts=[
    {start:0x1c0,source:0x410,targets:[0x154,0x280],fallback:0x1a0,index:0,base:4,sc:1,out:5,ram:0x02000000,imm:0x402},
    {start:0x348,source:0x239,targets:[0x420,0x210,0x474],fallback:0x493,index:4,base:2,sc:10,out:6,ram:0x03000000,imm:0x403}
];
function armB(site,to,c){assert((to-site-8)%4===0);return u((c<<28)|0x0a000000|(((to-site-8)>>2)&0xffffff));}
function fixture(s){
    const rom=Buffer.alloc(0x620,0xff), data=(s.source+3)&~3,fallback=(s.fallback+3)&~3,
        n=s.targets.length, start=s.start, end=start+4*(2*n+4),
        w=(p,v)=>rom.writeUInt32LE(u(v),p),base=B+s.start,site=B+end;
    w(0,armB(0,start,14));rom[0xb2]=0x96;
    w(start,0xe3a00000|(s.base<<12)|s.imm);
    const cells=s.targets.map((to,i)=>{
        const at=start+4+8*i,literal=data+4*i,d=literal-at-8,value=u(to-end-8);
        assert(Math.abs(d)<0x1000);
        w(at,0xe51f0000|(s.sc<<12)|(d>=0?1<<23:0)|Math.abs(d));
        w(at+4,0xe5800000|(s.base<<16)|(s.sc<<12)|4*i);
        w(literal,value);w(to,0xe3a07040+i);w(to+4,0xeafffffe);
        return {address:B+literal,width:4,value};
    });
    w(end-12,0xe3500000|(s.index<<16)|(n-1));
    w(end-8,armB(end-8,fallback,8));w(fallback,0xeafffffe);
    w(end-4,0xe7900100|(s.base<<16)|(s.out<<12)|s.index);
    w(end,0xe08ff000|s.out);
    return {rom,w,cells,site,end,fallback};
}
let denied=0;
for(const spec of layouts){
    const f=fixture(spec),p=inspect(f.rom);
    assert(p);
    assert.equal(p.admission,false);
    assert.deepEqual(p.targets,spec.targets.map(a=>B+a));
    let next=B;
    for(const r of p.roles){
        assert.equal(r.start,next);next+=r.bytes;
    }
    assert.equal(next,B+f.rom.length);
    for(const x of f.cells)
        assert(p.roles.some(r=>r.role==="literal"&&r.start<=x.address&&x.address<r.start+r.bytes));
    for(const x of spec.targets)
        assert(p.roles.some(r=>r.role==="arm"&&r.start<=B+x&&B+x<r.start+r.bytes));
    function reject(mutate){
        const x=fixture(spec);
        assert.equal(inspect(mutate(x)||x.rom),null);
        denied++;
    }
    reject(x=>{x.rom[0x610]=0;}); // unclassified byte
    reject(x=>{x.w(x.fallback,armB(x.fallback,spec.start+4,14));});
    reject(x=>{x.w(x.fallback,armB(x.fallback,x.cells[0].address-B,14));});
    reject(x=>{x.w(spec.targets[0],0xe12fff13);});
    reject(x=>{x.w(spec.targets[0],0xe5801000);}); // unknown outbound write
    reject(x=>{x.w(spec.targets[0],armB(spec.targets[0],0x60c,1));});
    reject(x=>{x.w(x.cells[0].address-B,x.cells[1].address-x.site-8);});
    reject(x=>x.rom.subarray(0,x.rom.length-1));
}
console.log("Closed ARM table roles: two relocated programs, complete byte accounting, "+denied+" refusals");
