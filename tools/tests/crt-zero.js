"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs");
const {closedPlans}=require("../crt-resource-audit");
const dir=process.argv[2],ROM=0x08000000;
for(let i=0;i<3;i++){
    const rom=Buffer.alloc(0xc00),w=(p,...words)=>words.forEach((v,j)=>rom.writeUInt32LE(v>>>0,p+4*j));
    const entry=0x1c0+32*i,table=entry+(i===1?0x80:-0x70),src=0x900+0x80*i;
    const dst=[0x0200019c,0x03000320,0x06000510][i],length=48+i*16;
    w(0,0xea000000|((entry-8)>>2));rom[0xb2]=0x96;
    const imm=Math.abs(table-entry-8);
    w(entry,(i===1?0xe28f4000:0xe24f4000)|imm,0xe8b40007,0xe3500000,0x1f0b0000,0x1afffffb,0xeafffffe);
    const flags=i===1?0x85000000:0x84000000;
    w(table,ROM+src,dst,flags|length/4,ROM+src,dst+length+8,0x84000000,0,0,0);
    const plans=closedPlans(rom);
    assert.equal(plans.length,1);
    assert.equal(plans[0].rows[0].bytes,length);
    assert.deepEqual(plans[0].rows[0].values,[]);
    assert.equal(plans[0].rows[1].bytes,0);
    for(const [offset,value] of [[i===1?src:src+length-4,1],[table+4,dst|2],
        [table+16,dst+length-4],[table+28,1],[entry+12,0x1f0c0000]]){
        const m=Buffer.from(rom);
        // Zero-length rows don't overlap any memory. Turn the mutated
        // address into a real overlapping transfer.
        if(offset===table+16)m.writeUInt32LE(0x84000001,table+20);
        m.writeUInt32LE(value,offset);
        assert.deepEqual(closedPlans(m),[]);
    }
    if(dir){
        fs.writeFileSync(`${dir}/crt-zero-${i}.gba`,rom);
        fs.writeFileSync(`${dir}/crt-zero-${i}.expect`,`${dst} ${length}\n`);
    }
}
console.log("PASS zero CRT copy/fill in three memories, 15 malformed or nonzero cases refused");
