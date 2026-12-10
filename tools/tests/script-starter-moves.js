"use strict";
const t=require("node:assert/strict"),{discover,sites,source}=require("../script-starter-moves"),R=0x08000000;
function fixture(z){
    const rom=Buffer.alloc(0x4000),at=p=>p+z+R,B=(p,v)=>rom.writeUInt8(v,p+z),
        H=(p,...v)=>v.forEach((x,i)=>rom.writeUInt16LE(x,p+z+2*i)),W=(p,v)=>rom.writeUInt32LE(v,p+z),
        L=(p,q)=>{const d=(q-p-4)>>1;H(p,0xf000|(d>>11&2047),0xf800|(d&2047));},
        lit=(p,j,q,v)=>{H(p,0x4800|j<<8|((q-((p+4)&~3))/4));W(q,v);};
    const box=0x200,a=0x600,put=0x780,set=0x900,jump=0xac0,leaf=0xd00,table=0xe00,
        pp=0x2004,getter=0x1600,level=0x1620,repl=0x1640,lists=[0x1700,0x1730,0x1740],species=[3,12,27];
    H(box,0xb5f0);H(box+698,0x1c38);L(box+700,a);H(box+704,0xb008,0xbc38,0x4698,0x46a1,0x46aa,0xbcf0,0xbc01,0x4700);
    H(a,0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb081,0x4680,0x210b,0x2200);
    L(a+18,getter);H(a+22,0x1c04,0x0424,0x0c24,0x4640);L(a+30,level);H(a+34,0x0600,0x0e00,0x4682);
    lit(a+40,0,a+156,at(table));H(a+42,0x00a6,0x1830,0x6800,0x8801);lit(a+50,2,a+160,0xffff0000);
    H(a+52,0x0c10,0x4281,0xd028,0x4691,0x2300);lit(a+62,0,a+156,at(table));
    H(a+64,0x1837,0x6838,0x1818,0x8802,0x21fe,0x0209,0x1c08,0x4010,0x4654,0x0261,0x4288,0xdc19);
    lit(a+88,1,a+164,0x1ff);H(a+90,0x1c08,0x1c04,0x4014,0x4640,0x1c21,0x9300);L(a+102,put);
    H(a+106,0x0400,0x4649,0x0c0d,0x9b00,0x4548,0xd104,0x4640,0x1c21);L(a+122,repl);
    H(a+126,0x9b00,0x3302,0x6838,0x1818,0x8800,0x42a8,0xd1d8,0xb001,0xbc38,0x4698,0x46a1,0x46aa,0xbcf0,0xbc01,0x4700);
    H(put,0xb5f0,0xb081,0x1c07,0x4668,0x8001,0x2500,0x466e,0x1c2c,0x340d,0x1c38,0x1c21,0x2200);L(put+24,getter);
    H(put+28,0x0400,0x0c00,0x2800,0xd113,0x1c38,0x1c21,0x466a);L(put+42,set);
    H(put+46,0x1c29,0x3111,0x8830,0x0042,0x1812,0x0092);lit(put+58,0,put+72,at(pp));
    H(put+60,0x1812,0x1c38);L(put+64,set);H(put+68,0x8830,0xe00d);H(put+92,0x3501,0x2d03);
    H(set,0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x1c07,0x468a,0x1c14);
    H(set+128,0x4650,0x2850,0xd900,0xe2c0,0x0080);lit(set+138,1,set+148,at(jump));
    H(set+140,0x1840,0x6800,0x4687);
    for(let i=17;i<=20;i++)W(jump+4*i,at(leaf));
    H(leaf,0x4648,0x4450,0x3809,0x7821,0x7001,0xe010);
    species.forEach((s,i)=>W(table+4*s,at(lists[i])));
    H(lists[0],(1<<9)|8,(4<<9)|9,(6<<9)|13);H(lists[1],(1<<9)|8,(5<<9)|10,65535);
    H(lists[2],(5<<9)|11,65535);
    [8,9,10,11].forEach((id,i)=>B(pp+12*id,25+i));
    return {rom,at,B,H,W,a,put,set,leaf,jump,table,pp,lists,species,options:{give:{kind:"starter-give-native",species,
        native:{box:at(box)},records:[{kind:"give-native-party-creature",operands:[0x4002,5]}]}}};
}
let denied=0;
for(const z of [0,0x400]){
    const f=fixture(z);
    const legal=new Set([f.lists[0]+6,f.lists[1]+6,f.lists[2]+4].map(q=>q+z));
    f.rom.readUInt16LE=function(p){t.ok(!legal.has(p),"No read beyond first unavailable level/sentinel");return Buffer.prototype.readUInt16LE.call(this,p);};
    const m=discover(f.rom,f.options);
    t.deepEqual(m.rows.map(r=>r.moves.map(x=>[x.id,x.points])),[[[8,25],[9,26]],[[8,25],[10,27]],[[11,28]]]);
    t.equal(m.ppSite,f.at(f.leaf+6));t.equal(sites(m).size,7);
    t.match(source(m),/saved\(g,88,/);
    t.match(source(m),new RegExp("r\\[3\\]<6")); // beyond-level read is visited on both loop paths
    for(const edit of [f=>f.H(f.a+134,0x8801),f=>f.H(f.a+56,0xd029),f=>f.W(f.jump+20*4,f.at(f.leaf+2)),
        f=>f.H(f.leaf+6,0x7820),f=>f.H(f.put+56,0x0052),f=>f.B(f.pp+12*8,0),f=>f.B(f.pp+12*8,255),
        f=>f.W(f.table+4*f.species[1],f.at(f.lists[1])+1),
        f=>f.H(f.lists[0]+2,(1<<9)|8),f=>f.H(f.lists[0]+2,(0<<9)|9),
        f=>f.H(f.lists[0],(6<<9)|8),
        f=>f.H(f.lists[0],(1<<9)|8,(1<<9)|9,(1<<9)|10,(1<<9)|11,(1<<9)|8)]){
        const g=fixture(z);edit(g);t.equal(discover(g.rom,g.options),null,edit.toString());denied++;
    }
    t.equal(discover(f.rom,f.options,p=>p===f.at(f.pp+12*8)),null);denied++;
}
console.log(`native initial moves: 2 relocations, ${denied} denials and no data beyond exact initial prefix`);
