"use strict";
const assert=require("node:assert/strict"),R0=0x08000000,{levelCurves}=require("../bounded-scalar-fields");
for(let i=0;i<2;i++){
    const r=Buffer.alloc(0x1400),d=i*0x40,p=0x220+d,q=p-36,base=0x800+d,other=base+0x140,owner=0x40+i*4,pub=owner+4;
    const h=(a,v)=>r.writeUInt16LE(v,a),seq=(a,...v)=>v.forEach((x,j)=>h(a+j*2,x));
    function lit(a,reg,pool,value){
        h(a,0x4800|reg<<8|(pool-((a+4)&~3))/4);r.writeUInt32LE(value,pool);
    }
    seq(p-0x5a,0xb5f8,0x23a6,0x011b,0x58c3,0x0004,0x2b01,0xd017);
    seq(p-28,0x4b00,0x58e3,0x2b01,0xd013,0x4b00,0x58e3,0x2b00,0xd00b);
    seq(p-10,0x2b13,0xdc24,0x3b01,0x009b,0x18d3,0x6dda,0x4b00,0x50e2,0xbcf8,0xbc01,0x4700);
    lit(p-20,3,p+0x40,owner);lit(p+2,3,p+0x44,pub);lit(p-12,2,p+0x48,R0+base-92);
    seq(q-14,0x58c3,0x4a00,0x2b1d,0xdd00,0x231d,0x009b,0x18d3,0x6e5a,0x4b00,0x50e2);
    lit(q-16,3,p+0x4c,owner);lit(q+2,3,p+0x50,pub);lit(q-12,2,p+0x54,R0+other-100);
    for(const [start,count] of [[base,19],[other,30]])
        for(let j=0;j<count;j++)r.writeFloatLE((1+j*(1+i))/29,start+4*j);
    let plans=levelCurves(r);
    assert.equal(plans.size,2);
    const temp=Buffer.alloc(4),Float={floatToRawIntBits(v){temp.writeFloatLE(v);return temp.readInt32LE();}};
    for(const [site,n,start,offset,indexBias] of [[p,19,base,92,1],[q,30,other,100,0]]){
        const {guard,assignment}=plans.get(R0+site),matches=new Function("R","g","return "+guard);
        const code=new Function("R","Float",assignment.replace(/([0-9.]+)f(?=[)])/g,"$1"));
        const R=[0,0,0,R0+start-offset,0x02000200];
        for(let j=0;j<n;j++){
            R[3]=R0+start-offset+4*j;
            assert(matches(R,{rw:a=>a===R[4]+owner?j+indexBias:0xffffffff}));
            code(R,Float);assert.equal(R[2],r.readInt32LE(start+4*j));
        }
        R[3]+=4;assert(!matches(R,{rw:()=>n+indexBias}));
        R[3]=R0+start-offset+1;assert(!matches(R,{rw:()=>indexBias}));
        R[3]--;R[4]=0x08000000;assert(!matches(R,{rw:()=>{throw new Error("wrong owner read");}}));
    }
    r.writeUInt32LE(0x7f800000,base+4);assert(!levelCurves(r).has(R0+p));
    h(q-10,0x2b1c);assert(!levelCurves(r).has(R0+q));
}
console.log("PASS 98 exact binary32 words across four relocated curves; rejects changed cap, infinities and adjacent entries");
