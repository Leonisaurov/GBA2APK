"use strict";
const t=require("node:assert/strict"),{discover}=require("../script-starter-give"),R=0x08000000;
function fixture(z){
    const rom=Buffer.alloc(0x3000),at=p=>p+z+R,idx=p=>p+z,
        B=(p,...v)=>v.forEach((x,i)=>rom.writeUInt8(x,idx(p)+i)),H=(p,...v)=>v.forEach((x,i)=>rom.writeUInt16LE(x,idx(p)+2*i)),
        W=(p,v)=>rom.writeUInt32LE(v,idx(p)),L=(p,q)=>{const d=(q-p-4)>>1;H(p,0xf000|(d>>11&2047),0xf800|(d&2047));},
        lit=(p,j,q,v)=>{H(p,0x4800|j<<8|((q-((p+4)&~3))/4));W(q,v);};
    const base=0x400,runner=0x200,p=0x920,a=0xa00,give=0xb00,get=0xc00,resolver=0xc40,
        half=0xd00,word=0xd40,create=0xe00,party=0xf00,flag=0x1050,set=0x1100,setMon=0x1180,
        yesAt=0x800,helper=0x1200,dex=0x1210,flagDex=0x1220,alloc=0x1230,free=0x1240,
        zero=0x1250,box=0x1260,calc=0x1270,copy=0x1280,pc=0x1290,
        result=0x02001500+z,storage=0x02002000+z,count=0x02001400+z,trainer=0x03001800+z,
        [fg,cmd,vr]=z?[13,34,56]:[18,42,25],variable=0x4018;
    for(const [op,address] of [[fg,flag],[cmd,a],[vr,helper]])W(base+4*op,at(address)+1);
    B(p-6,fg);H(p-5,301);B(p-3,fg);H(p-2,302);
    B(p,cmd);H(p+1,variable);B(p+3,5);
    H(a,0xb570,0x464e,0x4645,0xb460,0xb082,0x1c04);L(a+12,half);H(a+16,0x0400,0x0c00);L(a+20,get);
    H(a+24,0x1c06,0x0436,0x0c36,0x68a0,0x7801,0x4689,0x3001,0x60a0,0x1c20);
    L(a+42,half);H(a+46,0x0400,0x0c00);L(a+50,get);H(a+54,0x1c05,0x042d,0x0c2d,0x1c20);
    L(a+62,word);H(a+66,0x4680,0x1c20);L(a+70,word);H(a+74,0x68a1,0x780a,0x3101,0x60a1);lit(a+82,4,a+124,result);
    H(a+84,0x9000,0x9201,0x1c30,0x4649,0x1c2a,0x4643);L(a+96,give);
    H(a+100,0x0600,0x0e00,0x8020,0x2000,0xb002,0xbc18,0x4698,0x46a1,0xbc70,0xbc02,0x4708);
    H(half,0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770);
    H(word,0xb570,0x1c03,0x6898,0x7806,0x3001,0x6098,0x7805,0x1c42,0x609a,0x7844,0x1c51,
        0x6099,0x7850,0x3101,0x6099,0x0200,0x1900,0x0200,0x1940,0x0200,0x1980,0xbc70,0xbc02,0x4708);
    H(get,0xb510,0x0400,0x0c04,0x1c20);L(get+8,resolver);H(get+12,0x2800,0xd001,0x8800,0xe000,0x1c20,0xbc10,0xbc02,0x4708);
    H(resolver,0xb570,0x0400,0x0c04,0x1c26);lit(resolver+8,0,resolver+20,0x3fff);
    H(resolver+10,0x4284,0xd804,0x2000);H(resolver+24,0x0420,0x2800);
    H(flag,0xb500);L(flag+2,half);H(flag+6,0x0400,0x0c00);L(flag+10,set);H(flag+14,0x2000,0xbc02,0x4708);
    H(set,0xb510,0x0400,0x0c04,0x1c20);H(set+28,0x4301,0x7011);
    H(give,0xb5f0,0x4647,0xb480,0xb085,0x1c06,0x1c0c,0x1c15,0x0436,0x0c36,0x0624,0x0e24,
        0x042d,0x0c28,0x4680,0x2064);L(give+30,alloc);
    H(give+34,0x1c07,0x2000,0x9000,0x9001,0x9002,0x9003,0x1c38,0x1c31,0x1c22,0x2320);L(give+54,create);
    H(give+58,0xa804,0x4641,0x7001,0x0e2d,0x7045,0x1c38,0x210c,0xaa04);L(give+74,setMon);H(give+78,0x1c38);
    L(give+80,party);H(give+84,0x0600,0x0e04,0x1c30);L(give+90,dex);
    H(give+94,0x0400,0x0c05,0x2c01,0xdc09,0x2c00,0xdb07,0x1c28,0x2102);L(give+110,flagDex);
    H(give+114,0x1c28,0x2103);L(give+118,flagDex);H(give+122,0x1c38);L(give+124,free);
    H(give+128,0x1c20,0xb005,0xbc08,0x4698,0xbcf0,0xbc02,0x4708);
    H(create,0xb5f0,0x4647,0xb480,0xb087,0x4680,0x1c0e,0x9c0d,0x9f0e,0x9d0f,0x0436,0x0c36,0xa804,0x7002,
        0x061b,0x0e1b,0x0624,0x0e24,0x062d,0x0e2d,0x4640,0x9306);L(create+42,zero);
    H(create+46,0x9400,0x9701,0x9502,0x9810,0x9003,0x4640,0x1c31,0xaa04,0x7812,0x9b06);L(create+66,box);
    H(create+70,0x4640,0x2138,0xaa04);L(create+76,setMon);
    H(create+80,0x20ff,0x9005,0xaa05,0x4640,0x2140);L(create+90,setMon);H(create+94,0x4640);L(create+96,calc);
    H(create+100,0xb007,0xbc08,0x4698,0xbcf0,0xbc01,0x4700);
    H(party,0xb570,0x1c06);lit(party+4,4,party+44,trainer);H(party+6,0x6822,0x2107);L(party+10,setMon);
    H(party+14,0x6822,0x3208,0x1c30,0x2131);L(party+22,setMon);
    H(party+26,0x6822,0x320a,0x1c30,0x2101);L(party+34,setMon);
    H(party+38,0x2500,0xe003);H(party+48,0x3501,0x2d05,0xdc1a,0x2064,0x1c29,0x4341);lit(party+60,0,party+100,storage);
    H(party+62,0x180c,0x1c20,0x210b,0x2200);L(party+70,helper);
    H(party+74,0x2800,0xd1f0,0x1c20,0x1c31,0x2264);L(party+84,copy);
    lit(party+88,1,party+104,count);H(party+90,0x1c68,0x7008,0x2000,0xe009);H(party+108,0x1c30);L(party+110,pc);
    const guards={base:at(base),end:at(base+256),runner:at(runner)},engine={...guards,catalog:{opcodes:new Map([
        [fg,{kind:"bit",target:at(flag)+1}],[vr,{kind:"var",target:at(helper)+1}]])}},
        yes={...guards,kind:"starter-choice-results",offset:at(0x7d0),yes:{target:at(yesAt)},half:at(half),word:at(word),
            prompt:{result:{address:result}}},
        prior={...guards,kind:"starter-acquisition-tail",results:yes,frontier:at(p),records:[p-6,p-3].map((q,i)=>({
            kind:"bit-set",offset:at(q),opcode:fg,target:at(flag)+1,params:[2],operands:[301+i]}))},
        choice={...guards,kind:"offline-object-choice-proof",rows:[5,8,11].map((v,i)=>{
            const q=0x620+16*i;B(q,vr);H(q+1,variable,v);
            return {root:at(q),frontier:at(q+5),records:[null,null,null,
                {offset:at(q),kind:"var",opcode:vr,target:at(helper)+1,params:[2,2],operands:[variable,v]}]};
        })};
    return {rom,at,p,B,H,W,L,a,give,party,flag,set,create,helper,options:{engine,yes,prior,choice}};
}
let count=0;
for(const z of [0,0x400]){
    const f=fixture(z);
    for(const method of ["readUInt8","readUInt16LE","readUInt32LE"]){
        f.rom[method]=function(p){
            const n=method==="readUInt8"?1:method==="readUInt16LE"?2:4;
            t.ok(!(p<=f.p+z+15&&f.p+z+15<p+n),"next original command is not read");
            return Buffer.prototype[method].call(this,p);
        };
    }
    const a=discover(f.rom,f.options);
    t.deepEqual(a.species,[5,8,11]);
    t.deepEqual(a.records[0].operands,[0x4018,5,0,0,0,0]);
    t.deepEqual(a.readers,[{at:f.at(f.a+32),reg:1,src:0,plus:0},{at:f.at(f.a+76),reg:2,src:1,plus:0}]);
    for(const change of [f=>f.B(f.p+3,6),f=>f.H(f.p+1,0x800d),f=>f.H(f.p+4,27),f=>f.W(f.p+6,1),
        f=>f.B(f.p+14,1),f=>f.H(f.a+32,0x7803),f=>f.H(f.a+100,0x1c00),f=>f.H(f.give+28,0x2063),
        f=>f.H(f.party+50,0x2d06),f=>f.H(f.party+92,0x7009),f=>f.H(f.create+24,0x7003),
        f=>f.L(f.give+118,f.helper),f=>f.H(f.set+28,0x4388),f=>f.options.prior.results={...f.options.yes},
        f=>f.options.prior.records[1].operands[0]++,f=>f.options.choice.rows[0].records[3].operands[1]++]){
        const g=fixture(z);change(g);t.equal(discover(g.rom,g.options),null,change.toString());count++;
    }
}
console.log(`native starter give: 2 relocations, ${count} denials, no following script reads`);
