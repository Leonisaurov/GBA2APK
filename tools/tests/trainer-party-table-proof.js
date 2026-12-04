"use strict";
const t=require("node:assert/strict"),{discover}=require("../trainer-party-table-proof"),R=0x08000000;
function fixture(z){
    const rom=Buffer.alloc(0x4800),at=p=>p+z+R,B=(p,v)=>rom.writeUInt8(v,p+z),
        H=(p,...v)=>v.forEach((x,i)=>rom.writeUInt16LE(x,p+z+2*i)),W=(p,v)=>rom.writeUInt32LE(v,p+z),
        L=(p,q)=>{const d=(q-p-4)>>1;H(p,0xf000|(d>>11&2047),0xf800|(d&2047));},
        lit=(p,j,q,v)=>{H(p,0x4800|j<<8|((q-((p+4)&~3))/4));W(q,v);};
    const a=0xc00,k=0x900,table=0x2800,names=0x2000,create=0x1900,helper=0x1940,base=0x400,runner=0x240,
        battle=0x02000100+z,opponent=0x02000120+z,enemy=0x02001000+z,op=z?64:53,ids=[2,7,11],
        parties=[0x3800,0x3810,0x3830],species=[44,51,69];
    lit(k-18,0,k+24,battle);H(k-16,0x6800,0x2102,0x4008,0x2800,0xd106);
    lit(k-6,0,k+28,enemy);lit(k-4,1,k+32,opponent);H(k-2,0x8809);L(k,a);L(k+4,helper);
    H(a,0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb089,0x9004,0x0409,0x0c09,0x9105,
        0x2000,0x4681,0x2080,0x00c0,0x4281,0xd101,0x2000,0xe1d3);
    lit(a+36,0,a+84,battle);H(a+38,0x6800);lit(a+40,1,a+88,0x80908);
    H(a+42,0x4008,0x9905,0x0089,0x9108,0x2808,0xd000,0xe1c1);L(a+56,helper);H(a+60,0x2200,0x9206);
    lit(a+64,2,a+92,at(table));H(a+66,0x9908,0x9b05,0x18c8,0x00c0,0x1880,0x3020,0x9c06,0xe1a5);
    H(a+96,0x9b05,0x18c8,0x00c0,0x1881,0x7e08,0x2801,0xd102,0x2480,0x46a2,0xe008,0x7889,
      0x2080,0x4008,0x2188,0x468a,0x2800,0xd001,0x2278,0x4692,0x2600);
    lit(a+136,0,a+220,at(table));
    H(a+138,0x9a08,0x9b05,0x18d1,0x00c9,0x1d03,0x18c9,0x7809,0x1c04,0x9806,0x3001,0x9007,
        0x29ff,0xd00c,0x9805,0x1811,0x00c9,0x1870,0x18c0,0x7800,0x4481,0x3601,0x1871,0x18c9,0x7808,
        0x28ff,0xd1f2,0x1c22,0x9908,0x9b05,0x18c8,0x00c1,0x1888,0x7800,0x2801,0xd051,0x2801,0xdc05,0x2800,0xd00a,0xe158);
    H(a+238,0x1c10,0x3024,0x1808,0x6804,0x2600,0x9806,0x00c2,0x1910,0x8881,0x200b,0x4348);lit(a+260,1,a+368,at(names));
    H(a+262,0x1840,0x7800,0x1c15,0x28ff,0xd00f,0x1c0b,0x270b,0x1910,0x8880,0x1c01,0x4379,
        0x1870,0x18c0,0x7800,0x4481,0x3601,0x1871,0x18c9,0x7808,0x28ff,0xd1f1,0x464a,0x0210,0x4482,0x192c,0x8821,0x0148,0x1a40,0x21ff);
    L(a+320,helper);H(a+324,0x0600,0x0e06,0x9b06,0x2164,0x1c18,0x4348,0x9a04,0x1810,0x88a1,
        0x78a2,0x2301,0x9300,0x4653,0x9301,0x2302,0x9302,0x2300,0x9303,0x1c33);L(a+362,create);
    H(a+366,0xe10d);H(create,0xb5f0,0x4647,0xb480,0xb087);
    lit(a+912,2,a+988,at(table));H(a+914,0x9908,0x9b05,0x18c8,0x00c0,0x1880,0x3020,0x7800,0x4284,0xda00,0xe65c);
    lit(a+934,2,a+992,battle);lit(a+936,1,a+988,at(table));H(a+938,0x9c08,0x9b05,0x18e0,0x00c0,0x1840,0x7e01,0x6810,0x4308,0x6010);
    lit(a+956,0,a+988,at(table));H(a+958,0x9c08,0x9a05,0x18a1,0x00c9,0x1809,0x3120,0x7808,0xb009,0xbc38,0x4698,
        0x46a1,0x46aa,0xbcf0,0xbc02,0x4708);
    const rows=ids.map(n=>table+40*n);
    rows.forEach((p,i)=>{
        B(p,0);B(p+2,21+i);B(p+4,0xbb+i);B(p+5,255);B(p+24,0);B(p+32,1);W(p+36,at(parties[i]));
        H(parties[i],7*i,5,species[i]);
    });
    W(base+4*op,at(0x510)+1);
    const parser={kind:"trainer-battle-parser-mode9",mode:9,base:at(base),end:at(base+512),runner:at(runner),
        descRows:Array.from({length:9},(_,i)=>i===1?{dst:opponent,type:1,width:2}:{}),
        records:ids.map((id,i)=>{
            const p=0x1a00+32*i;B(p,op);B(p+1,9);H(p+2,id,3);
            return {kind:"trainer-battle-configure",offset:at(p),frontier:at(p+14),opcode:op,target:at(0x510)+1,
                params:[1,2,2,4,4],operands:[9,id,3,at(0x1b00),at(0x1b40)]};
        })};
    return {rom,at,H,W,B,L,a,k,table,names,rows,parties,species,options:{parser,constructorCall:at(k)}};
}
let denials=0;
for(const z of [0,0x400]){
    const f=fixture(z),untouched=[f.names,...f.rows.flatMap(p=>[p+1,p+3,p+6,p+16,p+35]),...f.parties.flatMap(p=>[p+3,p+6,p+8])];
    for(const method of ["readUInt8","readUInt16LE","readUInt32LE"]){
        f.rom[method]=function(p){const n=method==="readUInt8"?1:method==="readUInt16LE"?2:4;
            t.ok(!untouched.some(x=>p<=x+z&&x+z<p+n),"must not read class, portrait, items, other party lanes or species names");
            return Buffer.prototype[method].call(this,p);};
    }
    const q=discover(f.rom,f.options);
    t.deepEqual(q.rows.map(r=>[r.id,r.species,r.level,r.iv]),[[2,44,5,0],[7,51,5,7],[11,69,5,14]]);
    t.equal(q.readers.length,15);t.deepEqual(q.otherData.readers,[264,288,296].map(i=>f.at(f.a+i)));
    for(const edit of [
        f=>f.B(f.rows[0],1),f=>f.B(f.rows[1]+24,1),f=>f.B(f.rows[1]+32,2),f=>f.B(f.rows[1]+4,255),
        f=>f.B(f.rows[1]+5,1),f=>f.H(f.parties[1],256),f=>f.B(f.parties[0]+2,6),
        f=>f.H(f.parties[1]+4,f.species[0]),f=>f.W(f.rows[2]+36,f.at(f.parties[2])+1),
        f=>f.W(f.rows[2]+36,f.at(f.rows[2])+20),f=>f.W(f.rows[2]+36,f.at(f.parties[1])),
        f=>f.H(f.a+342,0x78e2),f=>f.H(f.a+926,0x7801),f=>f.options.parser.descRows[1].dst++,
        f=>f.options.parser.records[1].operands[1]++,f=>f.options.constructorCall+=2]){
        const m=fixture(z);edit(m);t.equal(discover(m.rom,m.options),null,edit.toString());denials++;
    }
    t.equal(discover(f.rom,f.options,p=>p===f.at(f.parties[0])),null);denials++;
    t.equal(discover(f.rom,f.options,p=>p===f.at(f.parties[0]+3)).rows.length,3);
}
console.log(`native single/default trainer table: 2 relocated proofs, ${denials} denials; only typed fields touched`);
