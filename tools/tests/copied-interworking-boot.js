"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),
    {closedPlans}=require("../crt-resource-audit");
const b=Buffer.alloc(0x1000), w=(p,...ops)=>ops.forEach((v,i)=>b.writeUInt32LE(v>>>0,p+4*i)),
    h=(p,...ops)=>ops.forEach((v,i)=>b.writeUInt16LE(v,p+2*i));
w(0,0xea00007e);b[0xb2]=0x96;
w(0x1d0,0x08000900,0x03000680,0x84000004,0,0,0);
w(0x200,0xe24f4038,0xe8b40007,0xe3500000,0x1f0b0000,0x1afffffb,
    0xe59f4018,0xe1a0e00f,0xe12fff14,0xe59f5010,0xe5850008,0xe3a01001,0xe5851004,0xeafffffe,
    0x03000681,0x02000000);
h(0x600,0x3007,0x4770);
h(0x900,0x4778,0xe7fd);w(0x904,0xe59fc000,0xe12fff1c,0x08000601);
const plans=closedPlans(b);
assert.equal(plans.length,1);
assert.deepEqual(plans[0].rows[0].forwarders,
    [{source:0x08000900,thumb:0x03000681,arm:0x03000684,destination:0x08000601,literal:12}]);
fs.writeFileSync(process.argv[2],b);
