"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),{audit,closedPlans}=require("../crt-resource-audit");
const dir=process.argv[2],ROM=0x08000000;
for(let i=0;i<2;i++){
    const rom=Buffer.alloc(0x900),w=(at,...words)=>words.forEach((v,j)=>rom.writeUInt32LE(v>>>0,at+4*j));
    const entry=0x180+i*64,table=entry+0x80,src=0x600+i*64,dst=i?0x03000400:0x02000600;
    w(0,0xea000000|((entry-8)>>2));rom[0xb2]=0x96;
    w(entry,0xe28f4078,0xe8b40007,0xe3500000,0x1f0b0000,0x1afffffb,0xeafffffe);
    w(table,ROM+src,dst,0x85000004,ROM+src+0x10,dst+0x20,0x84000004,
        ROM+src+0x20,dst+0x40,0x85000004,0,0,0);
    w(src,0x33bbccdd);
    w(src+0x10,0x7cc87747,0x21761a68,0x9e4261aa,0x9a4cc440);
    w(src+0x20,0x12344321);
    const numeric=Buffer.from(rom);numeric.writeUInt32LE(dst+0x21,0x700);
    assert.deepEqual(audit(numeric).ramCodeCandidates.map(r=>r.status),["no-recognized-control-flow-anchors"]);
    numeric.fill(0,src+0x10,src+0x20);
    assert.deepEqual(audit(numeric).ramCodeCandidates.map(r=>r.status),["zero-filled-copy"]);
    assert.deepEqual(closedPlans(rom),[]);
    const p=closedPlans(rom,true);
    assert.equal(p.length,1);
    assert.deepEqual(p[0].rows.map(r=>r.unresolved?"unknown":r.fillValue),[0x33bbccdd,"unknown",0x12344321]);
    for(const [at,value] of [[table+16,dst],[entry+4,0xe8b4000f],[table+40,1]]){
        const m=Buffer.from(rom);m.writeUInt32LE(value>>>0,at);
        assert.deepEqual(closedPlans(m,true),[]);
    }
    if(dir){
        fs.writeFileSync(`${dir}/crt-partial-${i}.gba`,rom);
        fs.writeFileSync(`${dir}/crt-partial-${i}.expect`,`${dst} ${ROM+table+24}\n`);
    }
}
console.log("PASS known and unknown startup rows are kept distinct; malformed tables remain rejected");
