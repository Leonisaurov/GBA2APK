"use strict";
// Original synthetic ARM descriptor fixture. It deliberately does not use
// Apotris bytes, files, shapes of its actual resource records, or helpers
// from that ROM-specific ownership report.
const a=require("node:assert/strict"),path=require("node:path"),ROM=0x08000000;
const checkout=process.argv[2]??path.resolve(__dirname,"../..");
const {closedPlans,crtRegions}=require(path.resolve(checkout,"tools/crt-resource-audit.js"));
function sample(mode){
    const rom=Buffer.alloc(0x400);
    const w=(i,n)=>rom.writeUInt32LE(n>>>0,i);
    w(0,0xea00002e);
    w(0xc0,0xe28f40b8); // R4 <- PC + imm = table
    w(0xc4,0xe8b40007); // R0,R1,R2 plus iterator
    w(0xc8,0xe3500000);
    w(0xcc,0x1f0b0000);
    w(0xd0,0x1afffffb);
    w(0xd4,0xeafffffe);
    w(0x180,ROM+0x200);w(0x184,0x02000100);w(0x188,0x84000004);
    if(mode!=="short"){
        w(0x18c,ROM+0x230);w(0x190,0x03000200);w(0x194,0x85000003);
    }
    w(0x230,0x13579bdf);
    if(mode==="opaque")w(0x208,0x030000c0); // address-shaped word is not a typed producer.
    if(mode==="no-terminator")w(0x19c,1); // R0=0 but terminator descriptor is malformed.
    return rom;
}
const expected=[
    {index:0,kind:"copy",bytes:16,target:0x02000100},
    {index:1,kind:"fill",bytes:12,target:0x03000200},
];
// The expected effects are from this independent fixture recipe, not
// inferred by counting whatever rows an optional compiler happens to emit.
function claim(rom){
    const geometries=crtRegions(rom),strict=closedPlans(rom,false),partial=closedPlans(rom,true);
    if(strict.length!==1||geometries.length!==expected.length||strict[0].rows.length!==expected.length)return false;
    return expected.every((e,i)=>{
        const row=strict[0].rows[i];
        return row.tableRow===ROM+0x180+e.index*12&&row.role===e.kind&&row.bytes===e.bytes&&
            row.destination===e.target&&!row.partialData&&!row.unresolved&&!row.bank?.partial&&
            partial[0]?.rows[i]?.bytes===e.bytes;
    });
}
a.equal(claim(sample("whole")),true);
const opaque=sample("opaque"),optional=closedPlans(opaque,true);
a.equal(crtRegions(opaque).length,2);
a.equal(closedPlans(opaque,false).length,0);
a.equal(optional.length,1);a.equal(optional[0].rows.length,2);
a.equal(optional[0].rows[0].unresolved,true);
a.equal(optional[0].rows[1].fillValue,0x13579bdf);
a.equal(claim(opaque),false);
const short=sample("short");
a.equal(crtRegions(short).length,1);
a.equal(closedPlans(short,false).length,1);
a.equal(closedPlans(short,false)[0].rows.length,1);
a.equal(claim(short),false);
const broken=sample("no-terminator");
a.equal(crtRegions(broken).length,0);a.equal(claim(broken),false);
console.log("PASS whole independent recipe; reject unresolved typed row, omitted row with valid short table, and malformed terminator");
