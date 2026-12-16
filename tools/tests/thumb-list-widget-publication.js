"use strict";
const assert=require("node:assert/strict"),{prove}=require("../thumb-list-widget-publication");
const {inspectConsumer}=require("../thumb-list-widget-consumer");
const GBA=0x08000000;
for(const [s,a,link,table] of [[0x224,0x420,0x610,0x830],[0x376,0x540,0x802,0xa40],[0x4a0,0x640,0x850,0xb00]]){
    const rom=Buffer.alloc(0x1800);
    const seq=(p,...ops)=>ops.forEach((v,i)=>rom.writeUInt16LE(v,p+i*2));
    const w=(p,v)=>rom.writeUInt32LE(v,p);
    const pool=((s+10)&~3)+128,leaf=table+0x100,type=table+0x70;
    const bl=(p,t)=>{const d=(t-p-4)>>1;seq(p,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    seq(s-12,0xb5f8,0x2600,0x0004,0x6086,0x6040,0x6000,0x2008);
    bl(s+2,a);seq(s+6,0x4f20,0x003b,0x3334,0x6046,0x6003,0x0005,0x200c);
    bl(s+20,a);seq(s+24,0x0021,0x6085);bl(s+28,link);
    seq(s+32,0x68a3,0x3301,0x60a3);
    w(pool,GBA+table-0x34);w(table-4,GBA+type);w(type+4,GBA+type+0x20);
    for(let i=0;i<9;i++){w(table+4*i,GBA+leaf+4*i+1);seq(leaf+4*i,0x2000|(i===6?1:0),0x4770);}
    seq(a,0xb510,0x1e04,0xd100,0x3401,0x0020);bl(a+10,a+0x80);
    seq(a+14,0x2800,0xd002,0xbc10,0xbc02,0x4708);
    seq(link,0x684b,0x6001,0x6043,0x6018,0x6048,0x4770);
    const result={addressPoint:GBA+table,slot24:GBA+leaf+25,nodePayloadOffset:8};
    assert.deepEqual(prove(rom,s),result);
    const entry=table+0x210,veneer=table+0x262;
    const n=(s===0x376?6:4),target=(n===6?2:3);
    // Node payload -> typed address point -> method slot; ABI receiver in r0.
    seq(entry,0x6880|(n<<3),0x6801,0x6980|(1<<3)|target);
    bl(entry+6,veneer);seq(veneer,0x4700|(target<<3));
    assert.deepEqual(inspectConsumer(rom,s,entry,entry+10,n),{
        producer:s,start:entry,nodeRegister:n,loads:[entry,entry+2,entry+4],call:entry+6,veneer,...result
    });
    assert.equal(inspectConsumer(rom,s,entry,entry+10,n^1),null);
    assert.equal(inspectConsumer(rom,s,entry,entry+12,n),null);
    for(const [p,v] of [[entry,0x68c0|(n<<3)],[entry,0x6080|(n<<3)],
        [entry+2,0x6841],[entry+4,0x6948|target],[entry+4,0x6988],
        [entry+2,0xe000],[entry+2,0xd000],[entry+6,0xe000],[entry+8,0x4770],
        [veneer,0x4700|((target^1)<<3)],[veneer,0x4780|(target<<3)]]){
        const bad=Buffer.from(rom);bad.writeUInt16LE(v,p);
        assert.equal(inspectConsumer(bad,s,entry,entry+10,n),null,`consumer mutation 0x${p.toString(16)}`);
    }
    const relocated=table+0x280;
    seq(relocated,0x0007|(n<<3),0x68b8,0x6801,0x6988|target);
    bl(relocated+8,veneer);
    assert.equal(inspectConsumer(rom,s,relocated,relocated+12,n)?.slot24,result.slot24);
    for(const [p,v] of [[s,0x200c],[s-10,0x2601],[s+6,0x4e20],[s+12,0x6045],[s+14,0x6007],
        [s+16,0x0006],[s+18,0x2008],[s+24,0x0020],[s+26,0x6045],[s+30,0xf800],
        [s+34,0x3302],[a+20,0xbc04],[link+8,0x6088],[table-8,1],[table+24,0],[leaf+24,0x2000]]){
        const bad=Buffer.from(rom);bad.writeUInt16LE(v,p);
        assert.equal(inspectConsumer(bad,s,entry,entry+10,n),null);
        assert.equal(prove(bad,s),null,`mutation 0x${p.toString(16)}`);
    }
}
console.log("PASS widget publication: 3 relocated producers, 6 compatible consumer suffixes, 87 rejected mutations; no consumer liveness or lowering");
