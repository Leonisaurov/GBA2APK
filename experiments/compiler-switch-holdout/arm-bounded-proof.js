"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs");
const modulePath=process.argv[3]||"../../tools/local-arm-dispatch";
const {findBoundedSwitches,guardBoundedSwitch}=require(modulePath);
const ROM=0x08000000;
for(const layout of [0,1,2,3]){
    const byte=layout<2,p=0x100+layout*0x20,load=p+16;
    const idx=[4,7,2,5][layout],base=[6,8,9,7][layout],out=[4,11,15,15][layout];
    const scale=[0,2,2,3][layout],shift=layout===1?3:2;
    const b=Buffer.alloc(0x500),w=(q,ins)=>b.writeUInt32LE(ins>>>0,q),
        branch=(at,to,tag=0xea)=>w(at,(tag<<24)|(((to-at-8)>>2)&0xffffff));
    branch(0,p);b[0xb2]=0x96;
    w(p,0xe3a00000|(idx<<12)|2);          // original witnessed selector
    const loadBase=p+4,table=0x240+layout*0x10,pool=0x1e0+4*layout;
    if(layout&1){ // ADR can materialize a nearby, relocated table.
        const delta=table-(loadBase+8);
        assert.ok(delta<=255||(delta&3)===0);
        // Encode through a literal instead when ARM immediate is not expressible.
        let encoded=null;
        for(let s=0;s<16;s++)for(let n=0;n<256;n++)
            if(((n>>>(2*s))|(n<<(32-2*s)))>>>0===delta)encoded=s*256+n;
        if(encoded!==null)w(loadBase,0xe28f0000|(base<<12)|encoded);
        else {w(loadBase,0xe59f0000|(base<<12)|(pool-loadBase-8));w(pool,ROM+table);}
    }else{w(loadBase,0xe59f0000|(base<<12)|(pool-loadBase-8));w(pool,ROM+table);}
    w(p+8,0xe3500003|idx<<16);            // unsigned <=3
    const fallback=0x1c0;
    branch(p+12,fallback,0x8a);
    w(fallback,0xe3a0000b);branch(fallback+4,fallback+4);
    w(load,(byte?0xe7d00000:0xe7900000)|(base<<16)|(out<<12)|(scale<<7)|idx);
    const transfer=load+(byte?4:0);
    if(byte)w(transfer,0xe08ff000|shift<<7|out);
    const targets=[0x320,0x330,0x340,0x350].map(x=>x+(layout===1?4:0));
    assert.ok(p<0x1b0);
    for(const [i,t] of targets.entries()){
        w(t,0xe3a00000|(31+i));               // no extra table/data access
        w(t+4,0xe3a01402);w(t+8,0xe5810000);branch(t+12,t+12);
        if(byte){
            assert.equal((t-transfer-8)&((1<<shift)-1),0);
            b[table+(i<<scale)]=(t-transfer-8)>>shift;
        } else w(table+(i<<scale),ROM+t);
    }
    const [plan]=findBoundedSwitches(b);
    assert.ok(plan);assert.equal(plan.byte,byte);assert.equal(plan.site,ROM+load);
    assert.deepEqual(plan.targets,targets.map(t=>ROM+t));assert.equal(plan.alternate,undefined);
    const replacement=guardBoundedSwitch(plan,0,"original()");
    assert.match(replacement,/else\{original\(\)\}/);
    // Known direct incoming edges bypass the proved comparison. Include an
    // entry between CMP and BHI and the second stage of relative dispatch.
    for(const dest of [p+12,load,transfer]){
        const z=Buffer.from(b);z.writeUInt32LE((0xea000000|(((dest-0xc8)>>2)&0xffffff))>>>0,0xc0);
        assert.equal(findBoundedSwitches(z)[0]?.alternate,true);
    }
    for(const mutate of [
        z=>z.writeUInt32LE(0xe1520002,p+8),   // a different reaching CMP
        z=>z.writeUInt32LE((0xc0000000|(z.readUInt32LE(p+12)&0x0fffffff))>>>0,p+12), // signed GT
        z=>z.writeUInt32LE(0xe1520002,p+12),  // flags clobbered before checked edge
        z=>z.writeUInt32LE((z.readUInt32LE(load)|0x00200000)>>>0,load), // writeback
        z=>z.writeUInt32LE((z.readUInt32LE(load)|0x20)>>>0,load), // LSR instead of LSL
        z=>byte?z.writeUInt8(255,table+(3<<scale)):z.writeUInt32LE(ROM+0x351,table+(3<<scale)),
        z=>byte?z.writeUInt8(255,table):z.writeUInt32LE(ROM+table,table),
    ]){
        const z=Buffer.from(b);mutate(z);assert.deepEqual(findBoundedSwitches(z),[]);
    }
    if(layout===2){
        // Absolute tables need no edit when the transfer is moved. The
        // otherwise-identical CMP and BHI bracket shows a genuine clobber,
        // not just replacement of the guard instruction.
        const word=b.readUInt32LE(load),cmp=b.readUInt32LE(p+8);
        const extra=(loc,op)=>{
            const z=Buffer.from(b),guard=loc===p+12?p+16:p+12;
            z.writeUInt32LE((0x8a000000|(((fallback-guard-8)>>2)&0xffffff))>>>0,guard);
            z.writeUInt32LE(op>>>0,loc);z.writeUInt32LE(word,load+4);
            return z;
        };
        assert.deepEqual(findBoundedSwitches(extra(p+12,0xe1520002)),[]);
        assert.equal(findBoundedSwitches(extra(load,0xe3b0300b))[0]?.site,ROM+load+4);
        const normalize=extra(p+8,0xe2400000|(idx<<16)|(idx<<12)|33);
        normalize.writeUInt32LE(cmp,p+12);
        normalize.writeUInt32LE((0x8a000000|(((fallback-p-16-8)>>2)&0xffffff))>>>0,p+16);
        assert.equal(findBoundedSwitches(normalize)[0]?.site,ROM+load+4);
        normalize.writeUInt32LE((0xe2400000|(idx<<16)|(base<<12)|33)>>>0,p+8);
        assert.deepEqual(findBoundedSwitches(normalize),[]);
    }
    if(process.argv[2])fs.writeFileSync(`${process.argv[2]}/arm-switch-${layout}.gba`,b);
}
console.log("PASS 4 bounded ARM table layouts with relocated registers/bases/strides 40 baseline rejection cases, reaching-flags and normalized-index controls");
