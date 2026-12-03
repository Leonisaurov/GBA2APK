"use strict";
const assert=require("node:assert/strict"),{discoverTaskTargets}=require("../thumb-callback-catalog"),ROM=0x08000000;
for(const [id,create,arena,saved,answer] of [[0,0x350,0x02004000,5,4],[1,0x3a2,0x03003500,4,5]]){
    const b=Buffer.alloc(0x2000),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p),
        seq=(p,...v)=>v.forEach((s,i)=>h(p+2*i,s)),
        bl=(p,to)=>{const d=to-p-4;seq(p,0xf000|((d>>12)&2047),0xf800|((d>>1)&2047));},
        br=(p,to,op)=>h(p,op|(((to-p-4)>>1)&255)),
        lit=(p,r,where,v)=>{h(p,0x4800|(r<<8)|((where-((p+4)&~3))>>2));w(where,v);},
        run=create+0xa0,first=create+0x100,veneer=create+0x160,
        look=create+0x1e0,pub=create+0x280,q=pub+34,alloc=q+20,
        end=alloc+34,pool=(pub+0xa0)&~3,lookupPool=(look+28)&~3,
        createPool=(create+86)&~3,
        onlyQuery=pub+0x160,queryPool=(onlyQuery+28)&~3,
        task=pub+0x220,otherTask=task+0x40,mode=0x02007000+id*8;
    seq(create,0xb5f0,0x1c02,0x0609,0x0e09,0x2600,0,0x00b0,0x1980,0x00c5,0x19ec,0x7920,0x2800,0xd112,0x6022,0x71e1,0x1c30);
    lit(create+10,7,createPool,arena);
    seq(create+36,0x1c38,0x3008,0x1828,0x2100,0x2220);
    seq(create+50,0x2001,0x7120,0x1c30,0xe008);
    seq(create+64,0x1c70,0x0600,0x0e06,0x2e0f,0xd9e0,0x2000,0xbcf0,0xbc02,0x4708);
    h(run,0xb530);bl(run+2,first);seq(run+6,0x0600,0x0e00,0x2810,0xd00a);
    lit(run+14,5,(run+50)&~3,arena);
    seq(run+16,0x0084,0x1824,0x00e4,0x1964,0x6821);bl(run+26,veneer);
    seq(run+30,0x79a0,0x28ff,0xd1f5,0xbc30,0xbc01,0x4700);
    seq(first,0xb500,0x2200);lit(first+4,0,(first+46)&~3,arena);
    seq(first+26,0x2a0f,0xd809,0x0090,0x1880,0x00c0,0x18c1);h(veneer,0x4708);
    seq(look,0xb500,0x1c03,0x2200);lit(look+6,1,lookupPool,arena);
    seq(look+8,0x7908,0x2801,0xd108,0x6808,0x4298,0xd105,0x0610,0x0e00,0xe007);
    seq(look+32,0x3128,0x3201,0x2a0f,0xddef,0x20ff,0xbc02,0x4708);
    seq(pub,0xb570,0x1c06,0x2080,0x01c0);bl(pub+8,first);
    seq(pub+12,0x0600,0x0e00,0x2801);br(pub+18,end,0xd000);
    lit(pub+20,0,pool,mode);seq(pub+22,0x7800,0x3802,0x0600,0x0e00,0x2801);
    br(pub+32,end,0xd900);
    const mov=0x1c00|(saved<<3);
    lit(q,saved,pool+4,ROM+task+1);h(q+2,mov);bl(q+4,look);
    seq(q+8,0x0600,0x0e00|answer,0x28ff|(answer<<8));br(q+14,end,0xd100);
    seq(q+16,mov,0x2100|(30+id));bl(alloc,create);
    seq(end,0xbc70,0xbc01,0x4700);
    h(onlyQuery,0xb500);lit(onlyQuery+2,0,queryPool,ROM+otherTask+1);
    bl(onlyQuery+4,look);seq(onlyQuery+8,0xbc02,0x4708);
    seq(task,0xb500,0x2001,0xbc02,0x4708);
    seq(otherTask,0xb500,0x2002,0xbc02,0x4708);
    const expected=ROM+task+1,roots=discoverTaskTargets(b);
    assert.ok(roots.has(expected));assert.ok(!roots.has(ROM+otherTask+1));
    for(const edit of [
        x=>x.writeUInt16LE(0x2000,look+40), // different lookup failure ABI
        x=>x.writeUInt16LE(0x3124,look+32), // wrong physical stride
        x=>x.writeUInt16LE(0xd107,look+12), // inactive branch misses exact latch
        x=>x.writeUInt16LE(0xd104,look+18), // unequal callback misses exact latch
        x=>x.writeUInt32LE(arena+4,lookupPool),
        x=>x.writeUInt32LE(arena+4,createPool),
        x=>x.writeUInt16LE(0x2800|(answer<<8),q+12), // wrong miss comparison
        x=>x.writeUInt16LE((b.readUInt16LE(q+14)&255)|0xd000,q+14), // inverted create arm
        x=>x.writeUInt16LE(0xd101,q+14), // skips into creation/BL region
        x=>x.writeUInt16LE(0x4770,alloc), // lookup-only, no actual writer
        x=>x.writeUInt16LE(0xb570^(1<<saved),pub),
        x=>x.writeUInt16LE(0x1c00|(answer<<3),q+16),
    ]){const bad=Buffer.from(b);edit(bad);assert.ok(!discoverTaskTargets(bad).has(expected));}
}
console.log("PASS relocated same-arena 255-miss task roots and 24 rejecting controls");
