"use strict";
const assert=require("node:assert/strict"),{classify}=require("../cpuset-bank-audit"),ROM=0x08000000;
for(const [start,dest,reg,site,pool,land,thumb] of [[0x440,0x03001300,2,0,36,20,true],[0x800,0x02002300,7,16,8,32,false]]){
    const rom=Buffer.alloc(0x1000),w=(p,v)=>rom.writeUInt32LE(v>>>0,start+p),disp=pool-site-8,
        ldr=(disp>=0?0xe59f0000:0xe51f0000)|reg<<12|Math.abs(disp),bx=0x112fff10|reg,
        value=(dest+land)|Number(thumb),bank={source:ROM+start,dest,bytes:48,entryPoints:[dest+site]};
    w(site,ldr);w(site+4,bx);w(site+8,0xe12fff1e);w(pool,value);
    if(thumb)rom.writeUInt16LE(0x4770,start+land);else w(land,0xe12fff1e);
    const x=classify(rom,bank,true);
    assert.deepEqual(x.findings,[]);
    assert(x.entries.includes(value));
    assert(x.instructions.some(i=>i.offset===site+8&&!i.thumb));
    assert.deepEqual(x.guardedCalls,[{offset:site+4,reg,target:value,condition:1}]);
    assert.deepEqual(x.stateChanges,thumb?[dest+site+4]:[]);
    function mut(p,v){const m=Buffer.from(rom);m.writeUInt32LE(v>>>0,start+p);return m;}
    for(const m of [mut(site,ldr^0x10000000),mut(site,ldr^0x1000),mut(site,ldr|0x00400000),
        mut(pool,dest+pool),mut(pool,(ROM+start+land)|Number(thumb)),mut(pool,dest+46)])
        assert(classify(m,bank).findings.length);
    for(const entries of [[dest+site,dest+site+4],[dest+site+4,dest+site]])
        assert(classify(rom,{...bank,entryPoints:entries}).findings.length,"alternative predecessor");
    const al=classify(mut(site+4,(bx&0x0fffffff)|0xe0000000),bank,true);
    assert.deepEqual(al.findings,[]);
    assert.deepEqual(al.guardedCalls,[{offset:site+4,reg,target:value}]);
    assert(!al.instructions.some(i=>i.offset===site+8),"AL has no fall-through");
    const nv=classify(mut(site+4,bx|0xe0000000),bank,true);
    assert.deepEqual(nv.findings,[]);assert.deepEqual(nv.guardedCalls,[]);
    assert.deepEqual(nv.instructions.map(i=>i.offset),[site,site+4,site+8]);
}
console.log("PASS copied ARM LDR literal/BXNE and BX AL, two modes, both PC-literal directions and sixteen refusals");
