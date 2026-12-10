"use strict";
const t=require("node:assert/strict"),{discover,sites,source}=require("../starter-level-read-proof"),R=0x08000000;
function fixture(z){
    const rom=Buffer.alloc(0x4000),at=p=>p+z+R,B=(p,v)=>rom.writeUInt8(v,p+z),
        H=(p,...v)=>v.forEach((x,i)=>rom.writeUInt16LE(x,p+z+2*i)),
        W=(p,v)=>rom.writeUInt32LE(v,p+z),L=(p,q)=>{const d=(q-p-4)>>1;H(p,0xf000|(d>>11&2047),0xf800|(d&2047));},
        lit=(p,j,q,v)=>{H(p,0x4800|j<<8|((q-((p+4)&~3))/4));W(q,v);};
    const wrapper=0x200,grant=0x300,create=0x400,box=0x600,initial=0xa00,a=0xb00,calc=0xc00,d=0x1000,
        getter=0x1350,base=0x2800,curves=0x1800,species=[1,9,12],focus=[0,3,5],groups=[1,3,2];
    H(wrapper,0xb570,0x464e,0x4645,0xb460,0xb082);L(wrapper+96,grant);
    H(grant,0xb5f0,0x4647,0xb480,0xb085);L(grant+54,create);
    H(create,0xb5f0,0x4647,0xb480,0xb087);L(create+66,box);L(create+96,calc);
    H(box,0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb088);H(box+698,0x1c38);L(box+700,initial);
    H(initial,0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb081,0x4680,0x210b,0x2200);
    H(initial+22,0x1c04,0x0424,0x0c24,0x4640);L(initial+30,a);H(initial+34,0x0600,0x0e00,0x4682);
    H(calc,0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb090,0x1c05);
    H(calc+190,0x0400,0x0c07,0x1c28);L(calc+196,d);H(calc+200,0x0600,0x0e00,0x9000);
    for(const p of [a,d]){
        H(p,0xb570,0x1c05,0x210b,0x2200);L(p+8,getter);
        H(p+12,0x1c04,0x0424,0x0c24,0x1c28,0x2119,0x2200);L(p+24,getter);
        H(p+28,0x1c03,0x2201);lit(p+32,6,p+100,at(curves));lit(p+34,1,p+104,at(base));
        H(p+36,0x00e0,0x1b00,0x0080,0x1841,0x7cc8,0x25ca,0x006d,0x4368,0x3004,0x1980,
            0x6800,0x4298,0xd80b,0x1c0c,0x3201,0x2a64,0xdc07,0x0091,0x7ce0,0x4368,0x1809,0x1989,0x6808,
            0x4298,0xd9f4,0x1e50,0x0600,0x0e00,0xbc70,0xbc02,0x4708);
    }
    const give={kind:"starter-give-native",species,records:[{target:at(wrapper)+1,operands:[0x4002,5]}],
        native:{box:at(box),create:at(create),calc:at(calc),give:at(grant)}},
        experience={kind:"starter-experience-cell-proof",give,level:5,rows:species.map((species,i)=>{
            const growth=groups[i],growthAt=base+28*species+19,curve=curves+404*growth;B(growthAt,growth);
            for(let l=1;l<=6;l++)W(curve+4*l,l*(2+i));
            return {species,growth,growthAt:at(growthAt),at:at(curve+20),value:5*(2+i)};
        })};
    return {rom,at,B,H,W,a,d,box,initial,base,curves,species,groups,options:{give,experience,includeCalc:true}};
}
let denied=0;
for(const z of [0,0x400]){
    const f=fixture(z),adjacent=new Set(f.groups.flatMap(g=>[0,28].map(n=>z+f.curves+404*g+n)));
    f.rom.readUInt32LE=function(p){
        t.ok(!adjacent.has(p),"outside exact original lookup range");
        return Buffer.prototype.readUInt32LE.call(this,p);
    };
    const m=discover(f.rom,f.options);
    t.deepEqual(m.rows.map(x=>x.thresholds),[[2,4,6,8,10,12],[3,6,9,12,15,18],[4,8,12,16,20,24]]);
    t.equal(sites(m).size,8);
    for(const [i,a] of [f.a,f.d].entries()){
        t.equal(sites(m).get(f.at(a+56)),`R[0]=NativeStarterLevelReader.xp(g,${i},0);`);
        t.equal(sites(m).get(f.at(a+80)),`R[0]=NativeStarterLevelReader.xp(g,${i},1);`);
    }
    t.match(source(m),/word\(g,208,/);t.match(source(m),/word\(g,204,/);
    for(const change of [f=>f.H(f.a+44,0x7d08),f=>f.H(f.a+80,0x6848),f=>f.H(f.a+80,0x6809),f=>f.H(f.initial+12,0xb080),
        f=>f.H(f.d+72,0x7ce1),f=>f.B(f.base+28+19,2),
        f=>f.W(f.curves+404+24,10),f=>f.W(f.curves+404+20,9),
        f=>f.options.experience.give={...f.options.give}]){
        const u=fixture(z);change(u);t.equal(discover(u.rom,u.options),null,change.toString());denied++;
    }
    const u=fixture(z);u.H(u.d+72,0x7ce1);
    t.equal(sites(discover(u.rom,{...u.options,includeCalc:false})).size,4);
    t.equal(discover(f.rom,f.options,p=>p===f.at(f.curves+404+4)),null);denied++;
}
console.log(`native initial level: 2 relocations, ${denied} denials/no beyond-level thresholds`);
