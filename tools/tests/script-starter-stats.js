"use strict";
const t=require("node:assert/strict"),{discover,sites,source}=require("../script-starter-stats"),R=0x08000000;
function fixture(z){
    const rom=Buffer.alloc(0x3000),at=p=>R+z+p,
        B=(p,v)=>rom.writeUInt8(v,p+z),H=(p,...v)=>v.forEach((x,i)=>rom.writeUInt16LE(x,p+z+2*i)),
        W=(p,v)=>rom.writeUInt32LE(v,p+z),L=(p,q)=>{const d=(q-p-4)>>1;H(p,0xf000|(d>>11&2047),0xf800|(d&2047));},
        lit=(p,j,q,v)=>{H(p,0x4800|j<<8|((q-((p+4)&~3))/4));W(q,v);};
    const create=0x200,calc=0x380,natureOf=0x740,mod=0x800,get=0x900,level=0x910,set=0x930,div=0x950,
        remainder=0x970,base=0xa00,table=0xd00,species=[4,8,17],natureLit=mod+64;
    H(create,0xb5f0,0x4647,0xb480,0xb087);H(create+94,0x4640);L(create+96,calc);
    H(create+100,0xb007,0xbc08,0x4698,0xbcf0,0xbc01,0x4700);
    H(calc,0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb090,0x1c05);
    H(calc+180,0x1c28,0x210b,0x2200);L(calc+186,get);H(calc+190,0x0400,0x0c07,0x1c28);L(calc+196,level);
    H(calc+200,0x0600,0x0e00,0x9000,0x1c28,0x2138,0x466a);L(calc+212,set);
    lit(calc+216,0,calc+232,0x125);H(calc+218,0x4287,0xd106);
    lit(calc+236,1,calc+700,at(base));H(calc+238,0x00fa,0x1bd0,0x0080,0x1840,0x7800,0x0040,0x1981,0x1c20,0x1c16,
        0x2800,0xda00,0x3003,0x1080,0x1808,0x9c00,0x4360,0x2164);L(calc+272,div);H(calc+276,0x1900,0x300a,0x9001);
    H(calc+306,0x1c28,0x213a);L(calc+310,set);lit(calc+314,0,calc+700,at(base));
    H(calc+316,0x1bf1,0x0089,0x180e,0x7870,0x0040,0x4652,0x1881,0x4648);
    const offsets=[322,392,462,532,602],ev=[[],[0x9b08,0x18c1,0x9809],[0x9a0a,0x1881,0x980b],
        [0x9b0c,0x18c1,0x980d],[0x9a0e,0x1881,0x980f]];
    for(let i=0;i<5;i++){
        const p=calc+offsets[i],stat=i+1,slot=stat+1;
        if(i)H(p,0x7870+(i<<6),0x0040,...ev[i]);
        H(p+10,0x2800,0xda00,0x3003,0x1080,0x1808,0x9900,0x4348,0x2164);L(p+26,div);
        H(p+30,0x3005,0x9000|slot,0x1c28);L(p+36,natureOf);H(p+40,0x0600,0x0e00,0xac00|slot,0x8821,0x2200|stat);
        L(p+50,mod);H(p+54,0x0400,0x0c00,0x9000|slot,0x1c28,0x213a+stat,0x1c22);L(p+66,set);
    }
    H(natureOf,0xb500,0x2100,0x2200);L(natureOf+6,get);H(natureOf+10,0x2119);L(natureOf+12,remainder);
    H(natureOf+16,0x0600,0x0e00,0xbc02,0x4708);
    H(mod,0xb530,0x0600,0x0e04,0x0409,0x0c0b,0x0612,0x0e15,0x20ff,0x0600,0x1812,0x0e12,0x2a04,0xd901,0x1c18,0xe01d);
    lit(mod+30,0,natureLit,at(table));H(mod+32,0x00a1,0x1909,0x3901,0x1869,0x1809,0x7809,0x0609,0x1609,0x2001,0x4240,
        0x4281,0xd005,0x2901,0xd10d,0x206e,0xe002);H(mod+68,0x205a,0x4358,0x0400,0x0c00,0x2164);
    L(mod+78,div);H(mod+82,0x0400,0x0c00,0xe000,0x1c18,0xbc30,0xbc02,0x4708);
    for(const s of species)for(let i=0;i<6;i++)B(base+28*s+i,s+12+i);
    for(let x=0;x<25;x++)for(let k=0;k<5;k++)B(table+5*x+k,Math.floor(x/5)===x%5?0:k===Math.floor(x/5)?1:k===x%5?255:0);
    return {rom,at,B,H,W,L,create,calc,natureOf,mod,base,table,natureLit,species,options:{give:{kind:"starter-give-native",species,
        native:{create:at(create),calc:at(calc)},records:[{operands:[0x4012,5]}]}}};
}
let denied=0;
for(const z of [0,0x400]){
    const f=fixture(z),expected=[
        [16,17,18,19,20,21],[20,21,22,23,24,25],[29,30,31,32,33,34]];
    f.rom.readUInt8=function(p){
        const field=[...f.species.map(s=>f.base+28*s+6+z),f.table+125+z];
        t.ok(!field.includes(p),"no untouched neighbor read");
        return Buffer.prototype.readUInt8.call(this,p);
    };
    const p=discover(f.rom,f.options);
    t.deepEqual(p.rows.map(r=>r.stats),expected);
    t.deepEqual(p.natures[1],[1,255,0,0,0]);
    t.equal(sites(p).size,7);
    t.match(source(p),/saved\(g,92,/); t.match(source(p),/saved\(g,104,/);
    const lean=discover(f.rom,{...f.options,includeNature:false},p=>p===f.at(f.table));
    t.equal(sites(lean).size,6);t.doesNotMatch(source(lean),/static int nature/);
    for(const edit of [f=>f.H(f.create+94,0x4641),f=>f.H(f.calc+10,0xb08f),f=>f.H(f.calc+246,0x7840),
        f=>f.H(f.calc+392,0x78f0),f=>f.H(f.calc+442,0x0000),f=>f.H(f.calc+444,0x0000),
        f=>f.H(f.calc+598,0x0000),f=>f.H(f.calc+582-2,0x2203),f=>f.B(f.base+28*f.species[1],0),
        f=>f.H(f.mod+42,0x7849),f=>f.B(f.table+6,1),f=>f.H(f.natureOf+10,0x2118),f=>f.species[1]=f.species[0]]){
        const g=fixture(z);edit(g);t.equal(discover(g.rom,g.options),null,edit.toString());denied++;
    }
    t.equal(discover(f.rom,f.options,p=>p===f.at(f.table)),null);denied++;
}
console.log(`native constructor stat fields: 2 relocations, ${denied} denials, no adjacent data`);
