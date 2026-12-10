"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),ROM=0x08000000,dir=process.argv[2];
const api=require("../crt-resource-audit"),{decimalPairCopy}=require("../decimal-pair-copy");
const bankWords=[
    0xe3520006,0xda00002f,0xe0203001,0xe1b03f83,0x4a00002c,0x2a00001e,0xe2703004,0xe1b03f83,
    0x44d13001,0x44c03001,0x42422001,0x20d130b2,0x20c030b2,0x22422002,0xe3520020,0xba000007,
    0xe92d07f0,0xe2522020,0xa8b107f8,0xa8a007f8,0xcafffffb,0xe8bd07f0,0x012fff1e,0xe2822020,
    0xe3520004,0xba00000a,0xe2522004,0xa4913004,0xa4803004,0xcafffffb,0x012fff1e,0xe1b02f82,
    0x20d130b2,0x20c030b2,0x45d13000,0x45c03000,0xe12fff1e,0xe3100001,0x14d13001,0x14c03001,
    0x12422001,0xe2522002,0xa0d130b2,0xa0c030b2,0xcafffffb,0x012fff1e,0xe2922002,0x15d13000,
    0x15c03000,0xe12fff1e,0xe2522001,0xa4d13001,0xa4c03001,0xcafffffb,0xe12fff1e,
    0xe92d4001,0xebffffc6,0xe8bd4001,0xe12fff1e,
];
for(const [id,head,source,dest,p,v,t] of [
    [0,0x240,0xa00,0x03002800,0x4a6,0x750,0xe44],
    [1,0x2b0,0xbf0,0x02001100,0x568,0x820,0x1030],
]){
    const r=Buffer.alloc(0x2000),h=(p,v)=>r.writeUInt16LE(v,p),w=(p,v)=>r.writeUInt32LE(v>>>0,p);
    const table=head+0x80,pool=head+0xb0,ref=(p+0x120)&~3,wrap=dest+220;
    const bl=(p,z)=>{const d=(z-p-4)>>1;h(p,0xf000|((d>>11)&2047));h(p+2,0xf800|(d&2047));};
    w(0,0xea000000|((head-8)>>2));r[0xb2]=0x96;
    [0xe28f4078,0xe8b40007,0xe3500000,0x1f0b0000,0x1afffffb].forEach((x,i)=>w(head+4*i,x));
    w(head+20,0xe59f2000|(pool-head-28));w(head+24,0xe12fff12);w(pool,(ROM+p-(id===0?2:16))|1);
    [ROM+source,dest,0x84000000|bankWords.length,0,0,0].forEach((x,i)=>w(table+4*i,x));
    bankWords.forEach((x,i)=>w(source+4*i,x));
    w(v,0xe7fd4778);w(v+4,0xe51ff004);w(v+8,wrap);
    const next=id===0?12:14;
    if(id===0){
        h(p-2,0xb0b4);h(p,0xae01);h(p+2,0x22c9);h(p+4,0x0030);
        h(p+6,0x4900|((ref-((p+10)&~3))>>2));bl(p+8,v);
    }else{
        h(p-16,0xb0b4);
        [0x2200,0x195b,0x701a,0x4653,0x681b,0x4698,0x4653].forEach((x,i)=>h(p-14+2*i,x));
        h(p,0xae01);h(p+2,0x0030);h(p+4,0x4900|((ref-((p+8)&~3))>>2));
        h(p+6,0x32c9);h(p+8,0x685d);bl(p+10,v);
    }
    w(ref,ROM+t);
    h(p+next,0x2c63);h(p+next+2,0xd900);h(p+next+4,0xe7fe);h(p+next+6,0xe7fe);
    for(let i=0;i<100;i++)r.write(i.toString().padStart(2,"0"),t+2*i);
    const banks=x=>api.closedPlans(x,true).flatMap(g=>g.rows.flatMap(row=>row.bank?[row.bank]:[]));
    const inspect=x=>decimalPairCopy(x,banks(x)),plan=inspect(r);
    const readSites=[72,108,136].map(x=>dest+x);
    assert.deepEqual(plan.plans,[{wrapper:wrap,entry:dest,callers:1,bytes:201,reads:readSites}]);
    assert.deepEqual([...plan.sites.keys()],readSites);
    assert.equal(decimalPairCopy(r,[]).sites.size,0);
    assert.equal(decimalPairCopy(r,banks(r).map(b=>({...b,instructions:b.instructions.filter(x=>x.offset!==72)}))).sites.size,0);
    for(const mutate of [
        x=>x.writeUInt8(1,t+200),x=>x.writeUInt8(0x38,t+99),x=>x.writeUInt16LE(id===0?0x22c8:0x32c8,p+(id===0?2:6)),
        x=>x.writeUInt16LE(0xae02,p),x=>x.writeUInt16LE(0x2c62,p+next),x=>x.writeUInt32LE(0xe1a00000,v+4),
        x=>x.writeUInt32LE(wrap+4,v+8),x=>x.writeUInt32LE(0xa8b10778,source+72),
    ]){
        const x=Buffer.from(r);mutate(x);assert.equal(inspect(x).sites.size,0);
    }
    if(id===1)for(const [q,invalid] of [[p-14,0x2201],[p-8,0x464b],[p+8,0x685c]]){
        const bad=Buffer.from(r);bad.writeUInt16LE(invalid,q);assert.equal(inspect(bad).sites.size,0);
    }
    function save(key,reject){
        fs.writeFileSync(`${dir}/decimal-${key}.gba`,r);
        fs.writeFileSync(`${dir}/decimal-${key}.expect`,[ROM+p+next+6,ROM+p+next|1,ROM+t,dest,reject].join(" ")+"\n");
    }
    save(id,0);
    if(id===0){r[t+100]=0x39;save("reject",1);}
}
console.log("PASS both independently relocated decimal-pair callers, full bank bounds and negative proof paths");
