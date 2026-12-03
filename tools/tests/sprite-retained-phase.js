"use strict";
const assert=require("node:assert/strict"),{registeredCallbacks}=require("../sprite-layout");
const ROM=0x08000000;
for(const id of [0,1]){
    const origin=0x300+0x780*id,rom=Buffer.alloc(0x3800),runner=origin,boot=origin+0x80,dispatcher=boot+0x40,
        getter=origin+0x130,writer=origin+0x180,set=origin+0x1d0,create=origin+0x1f0,
        spr=origin+0x250,venue=origin+0x260,heap=origin+0x270,initialTask=origin+0x280,secondary=origin+0x290,
        setup=origin+0x300,state2=setup+0x90,site=state2+44,after=site+48,
        maker=origin+0x490,init=origin+0x4d0,aux=origin+0x550,ready=origin+0x5a0,
        initial=origin+0x5c0,method=origin+0x5e0,table=method+28,arm=method+96,
        fallback=method+150,done=method+160,pub=origin+0x6b0,animation=origin+0x6f0,cb=origin+0x720,
        taskArena=0x03001000+id*0x800,arena=0x02001000+id*0x2000,
        h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v>>>0,p),
        seq=(p,...v)=>v.forEach((x,i)=>h(p+i*2,x)),
        bl=(p,q)=>{const d=q-p-4;seq(p,0xf000|(d>>12&2047),0xf800|(d>>1&2047));},
        b=(p,q)=>h(p,0xe000|((q-p-4)>>1&2047)),
        lit=(p,r,q,v)=>{h(p,0x4800|r<<8|(q-((p+4)&~3))/4);w(q,v);},
        t=p=>ROM+p+1;
    seq(venue,0x4708);seq(heap,0x4770);seq(spr,0x4770);
    seq(runner,0xb5f0,0x2600,0x2701,0x0130,0x1980,0x0080);
    lit(runner+12,1,runner+72,arena);
    seq(runner+14,0x1844,0x1c25,0x353e,0x7829,0x1c38,0x4008,0x2800,0xd00b,0x69e1,0x1c20);
    bl(runner+34,venue);
    seq(runner+54,0x1c70,0x0600,0x0e06,0x2e3f,0xd9e2,0xbcf0,0xbc01,0x4700);
    seq(boot,0xb510);lit(boot+2,0,boot+44,0x80+id*4);bl(boot+4,heap);
    seq(boot+8,0x1c04);lit(boot+10,1,boot+48,t(initialTask));bl(boot+12,set);
    lit(boot+16,0,boot+52,t(dispatcher));seq(boot+18,0x2103);bl(boot+20,create);
    seq(boot+24,0x7160,0x7960,0x2100,0x1c22);bl(boot+32,writer);seq(boot+36,0xbc10,0xbc01,0x4700);
    seq(dispatcher,0xb510,0x0600,0x0e00,0x2100);bl(dispatcher+8,getter);seq(dispatcher+12,0x1c04);
    lit(dispatcher+14,0,dispatcher+56,0x03002000+id*4);seq(dispatcher+16,0x8dc1,0x200d,0x4008,0x2800,0xd006,0x6820);
    lit(dispatcher+28,1,dispatcher+60,t(initialTask));seq(dispatcher+30,0x4288,0xd002,0x1c20);
    bl(dispatcher+36,set);seq(dispatcher+40,0x6821,0x1c20);bl(dispatcher+44,venue);seq(dispatcher+48,0xbc10,0xbc01,0x4700);
    seq(set,0x6001,0x2100,0x7101,0x4770);
    seq(create,0xb5f0,0x1c02,0x0609,0x0e09,0x2600);lit(create+10,7,create+76,taskArena);
    seq(create+12,0x00b0,0x1980,0x00c5,0x19ec,0x7920,0x2800,0xd112,0x6022);
    seq(getter,0xb510,0x0600,0x0e04,0x0609,0x0e09,0x290e,0xd901,0x2000,0xe010);lit(getter+18,3,getter+64,taskArena);
    seq(getter+20,0x0048,0x00a2,0x1912,0x00d2,0x1880,0x3308,0x18c0,0x8800,0x3101,
        0x0049,0x1889,0x18c9,0x2200,0x5e89,0x0409,0x4308,0xbc10,0xbc02,0x4708);
    seq(writer,0xb530,0x1c15,0x0600,0x0e04,0x0609,0x0e0b,0x2b0e,0xd80e);lit(writer+16,2,writer+52,taskArena);
    seq(writer+18,0x0058,0x00a1,0x1909,0x00c9,0x1840,0x3208,0x1880,0x8005,
        0x1c58,0x0040,0x1840,0x1880,0x0c29,0x8001,0xbc30,0xbc01,0x4700);
    seq(setup,0xb530,0xb081,0x1c05,0x792c,0x2c01,0xd067,0x2c01,0xdc02,0x2c00,0xd007,0xe000,0x2c02,0xd100);
    b(setup+26,state2);seq(setup+28,0x2c03,0xd100);b(setup+32,after);
    bl(state2,heap);seq(state2+4,0x0600,0x0e04,0x2c00,0xd140,0x2002,0x4240);
    lit(site-28,2,site+116,0x7fff);seq(site-26,0x2100);bl(site-24,heap);seq(site-20,0x2000);bl(site-18,heap);
    lit(site-14,0,site+120,t(initialTask));seq(site-12,0x2100);bl(site-10,create);seq(site-6,0x1c28);bl(site-4,maker);
    seq(site,0x69a8,0x2100,0x22b4,0x2334);bl(site+8,init);lit(site+12,0,site+124,t(secondary));
    seq(site+14,0x2100);bl(site+16,create);bl(site+20,heap);seq(site+24,0x826c,0x7928,0x3001,0x7128);
    seq(after,0x8a68,0x3001,0x8268,0x0400,0x0c00,0x2810,0xd102,0x1c28);bl(after+16,aux);
    seq(after+20,0x1c28);bl(after+22,ready);seq(after+26,0x2800,0xd109);lit(after+30,0,site+128,t(secondary));bl(after+32,heap);
    seq(after+36,0x0600,0x2800,0xd103);lit(after+42,1,site+132,t(method));seq(after+44,0x1c28);bl(after+46,set);
    seq(after+50,0xb001,0xbc30,0xbc01,0x4700);
    seq(maker,0xb510,0x1c04);lit(maker+4,0,maker+40,ROM+0x3400);seq(maker+6,0x2100,0x2200,0x2309);
    bl(maker+12,spr);seq(maker+16,0x0600,0x0e00,0x0101,0x1809,0x0089);lit(maker+26,0,maker+44,arena);
    seq(maker+28,0x1809,0x61a1,0xbc10,0xbc01,0x4700);
    seq(init,0xb570,0x464e,0x4645,0xb460,0x1c04,0x1c10,0x1c1d,0x0409,0x0400,0x042d,0x0c2d,0x0c0a,
         0x4691,0x1409,0x010a,0x2300,0x4698,0x85e2,0x0c06,0x1400,0x1a40,0x0100,0x1c29);
    bl(init+46,heap);
    seq(init+50,0x8620,0x8665,0x86a6,0x4640,0x86e0,0x464a,0x8422,0x2064,0x8460);lit(init+68,0,init+84,t(initial));
    seq(init+70,0x61e0,0xbc18,0x4698,0x46a1,0xbc70,0xbc01,0x4700);seq(initial,0xb500,0xbd00);
    seq(aux,0xb510,0x1c04);lit(aux+4,0,aux+44,ROM+0x3420);seq(aux+6,0x2194,0x0049,0x2270,0x2307);bl(aux+14,spr);
    seq(aux+18,0x0600,0x0e01,0x2940,0xd00e,0x0108,0x1840,0x0080);lit(aux+32,1,aux+48,arena);
    seq(aux+34,0x1840,0x6260);lit(aux+38,1,aux+52,t(initial));seq(aux+40,0x61c1,0xe007);
    seq(aux+56,0x2000,0x6260,0xbc10,0xbc01,0x4700);
    seq(ready,0xb500,0x2200,0x6980,0x69c1);lit(ready+8,0,ready+24,t(initial));seq(ready+10,0x4281,0xd100,0x2201,0x1c10,0xbc02,0x4708);
    seq(method,0xb530,0xb082,0x1c04,0x7920,0x2802,0xd900);b(method+12,fallback);seq(method+14,0x0080);
    lit(method+16,1,method+24,ROM+table);seq(method+18,0x1840,0x6800,0x4687);
    for(let i=0;i<3;i++)w(table+4*i,ROM+(i===id?arm:arm+32));
    seq(arm,0x8a60,0x3001,0x8260,0x0400,0x0c00,0x2806+id,0xd800);b(arm+14,done);
    seq(arm+16,0x1c20);bl(arm+18,pub);b(arm+22,done);
    b(arm+32,done);b(fallback,done);seq(done,0xb002,0xbc30,0xbc01,0x4700);
    seq(pub,0xb510,0x1c04,0x69a0,0x2102);bl(pub+8,animation);
    seq(pub+12,0x69a0,0x2100,0x85c1,0x69a0,0x8601,0x69a1,0x2003,0x84c8,0x69a1);
    lit(pub+30,0,pub+40,t(cb));seq(pub+32,0x61c8,0xbc10,0xbc01,0x4700);
    seq(animation,0x1c02,0x322a,0x7011,0x303f,0x7801,0x2204,0x4311,0x2211,0x4252,0x4011,0x7001,0x4770);
    seq(cb,0xb530,0x1c04,0x202e,0x5e25);
    const layouts=[{rows:new Map(),creators:new Map([[spr,arena]])}],
        taskRoots=[setup,dispatcher,method,initialTask,secondary].map(t),
        run=(x,roots=taskRoots)=>registeredCallbacks(x,layouts,roots);
    assert.deepEqual([...run(rom)].sort(),[t(initial),t(cb)].sort());
    assert(!run(rom,taskRoots.filter(v=>v!==t(method))).has(t(cb)));
    for(const [at,value,width=2] of [
        [pub+28,0x69e1],[pub+32,0x61d0],[animation+4,0x7018],[ready+24,t(cb),4],
        [getter+64,arena,4],[writer+52,taskArena+40,4],[writer+32,0x8006],
        [dispatcher+42,0x1c28],[aux+34,0x1848],[aux+36,0x61a0],
        [after+44,0x1c20],[method+6,0x7900],[table+4*id,ROM+arm+2,4],
        [runner+30,0x69a1],[pub+40,ROM+cb,4]
    ]){
        const x=Buffer.from(rom);if(width===4)x.writeUInt32LE(value,at);else x.writeUInt16LE(value,at);
        assert(!run(x).has(t(cb)),"unexpected nomination after mutation at "+at.toString(16));
    }

    // Same constructor, sprite arena and native task setter; a distinct
    // sixteen-arm state walker releases its retained callback on readiness.
    const later=origin+0x900,anim2=later+0x90,newCb=later+0xc0,
        globals=0x0200f000+id*0x80,readyArm=arm+16,advance=arm+44,noCall=arm+36;
    seq(method+8,0x280f);
    for(let i=0;i<16;i++)w(table+4*i,ROM+(i===4?readyArm:noCall));
    seq(readyArm,0x79a0,0x2800,0xd100);
    b(readyArm+6,done);
    seq(readyArm+8,0x1c20);bl(readyArm+10,later);b(readyArm+14,advance);
    b(noCall,done);
    seq(advance,0x7920,0x3001,0x7120);b(advance+6,done);
    seq(later,0xb510,0x1c04);
    for(const [i,value,offset] of [[0,16,6],[1,3,0],[2,5,4],[3,0,2]]){
        lit(later+4+6*i,1,later+80+4*i,globals+offset);
        seq(later+6+6*i,0x2000|value,0x8008);
    }
    seq(later+28,0x69a0,0x2102);bl(later+32,anim2);
    seq(later+36,0x69a0,0x2100,0x85c1,0x69a0,0x8601,0x69a0,0x8641,0x69a0,0x8681,
        0x69a0,0x86c1,0x69a1,0x2028,0x8788,0x69a1);
    lit(later+66,0,later+96,t(newCb));seq(later+68,0x61c8,0xbc10,0xbc01,0x4700);
    seq(anim2,0x1c02,0x322a,0x7011,0x303f,0x7801,0x2204,0x4311,0x2211,0x4252,0x4011,0x7001,0x4770);
    seq(newCb,0xb510,0xbd10);
    assert.deepEqual([...run(rom)].sort(),[t(initial),t(newCb)].sort());
    assert(!run(rom,taskRoots.filter(v=>v!==t(method))).has(t(newCb)));
    for(const [at,value,width=2] of [
        [method+8,0x2810],[readyArm,0x7960],[readyArm+2,0x2801],
        [readyArm+4,0xd000],[readyArm+6,0xe000],[readyArm+8,0x1c28],
        [readyArm+14,0xe000],[advance+4,0x7160],
        [table+4*4,ROM+noCall,4],[table+4*5,ROM+readyArm+8,4],
        [later+28,0x6a20],[later+40,0x85c2],[later+64,0x69e1],
        [later+68,0x61d0],[anim2+4,0x7018],[anim2+22,0x4700],
        [later+84,arena,4],[later+96,t(anim2),4],[later+96,ROM+newCb,4],
        [after+44,0x1c20],[runner+30,0x69a1],[maker+30,0x61e1],[set,0x6041],
    ]){
        const x=Buffer.from(rom);if(width===4)x.writeUInt32LE(value,at);else x.writeUInt16LE(value,at);
        assert(!run(x).has(t(newCb)),"unexpected guarded nomination after mutation at "+at.toString(16));
    }

    // Both phases share a proven sixteen-state dispatcher and helper. The
    // legacy timer resides in arm 1; readiness remains independently arm 4.
    const paired=Buffer.from(rom);
    const half=(p,v)=>paired.writeUInt16LE(v,p);
    const pairBranch=(p,q)=>half(p,0xe000|((q-p-4)>>1&2047));
    const pairCall=(p,q)=>{const d=q-p-4;half(p,0xf000|(d>>12&2047));half(p+2,0xf800|(d>>1&2047));};
    const legacyArm=fallback+0x14, fallback2=fallback+0x32, done2=done;
    // Relocate the legacy block after readiness/exit but before the new fallback.
    // The old publisher and the guarded publisher can use the same exact helper.
    paired.writeUInt32LE(ROM+legacyArm,table+4);
    pairBranch(method+12,fallback2);
    pairBranch(fallback2,done2);
    for(const [i,x] of [0x8a60,0x3001,0x8260,0x0400,0x0c00,0x2806,0xd800,0,0x1c20].entries())half(legacyArm+i*2,x);
    pairBranch(legacyArm+14,done);
    pairCall(legacyArm+18,pub);
    pairBranch(legacyArm+22,done);
    pairCall(later+32,animation);
    assert.deepEqual([...run(paired)].sort(),[t(initial),t(cb),t(newCb)].sort());
    const alias=Buffer.from(paired);
    // Start another arm in the interior of the guarded arm. The guarded
    // target is withheld but the independent legacy nomination survives.
    alias.writeUInt32LE(ROM+readyArm+8,table+5*4);
    assert.deepEqual([...run(alias)].sort(),[t(initial),t(cb)].sort());
    const onlyOld=Buffer.from(paired);
    onlyOld.writeUInt16LE(0x7960,readyArm);
    assert.deepEqual([...run(onlyOld)].sort(),[t(initial),t(cb)].sort());
    const onlyNew=Buffer.from(paired);
    onlyNew.writeUInt16LE(0x8a68,legacyArm);
    assert.deepEqual([...run(onlyNew)].sort(),[t(initial),t(newCb)].sort());
}
console.log("PASS two relocated disjoint paired tables, isolated arm corruption and interior alias rejection");
console.log("PASS two relocated original and two guarded retained sprite phases, no runtime dispatch changes");
console.log("PASS 32 original mutations, 46 guarded mutations and 4 unreachable-root controls");
