"use strict";
// Only a static provider/ownership inventory for exact public Apotris.
// This does not invoke the compiler, scheduler, BIOS or a game.
const a=require("node:assert/strict"),fs=require("node:fs"),crypto=require("node:crypto");
const m=require("../../tools/crt-resource-audit"),b=fs.readFileSync(process.argv[2]);
a.equal(crypto.createHash("sha256").update(b).digest("hex"),
    "4691845d1b45608f162479b5e7d1eed56088dc7720d2591d74b274d5c103f83b");
const ROM=0x08000000,at=0x0806adc8,table=0x0806ad24,w=k=>b.readUInt32LE(k-ROM);
a.equal(w(at-12),0xe24f40a0); // SUB R4,PC,#160 => descriptor table
a.equal(w(at-8),0xe8b40007);  // LDMIA R4!,{R0,R1,R2}
a.equal(w(at-4),0xe3500000);a.equal(w(at),0x1f0b0000);
a.equal(w(at+4),0x1afffffb); // BNE back to LDMIA
const strict=m.closedPlans(b,false,false),partial=m.closedPlans(b,true,false);
a.equal(strict.length,0);a.equal(partial.length,1);
const plan=partial[0];a.equal(plan.call,at);a.equal(plan.table,table);a.equal(plan.rows.length,8);
a.equal(w(table+12*8),0);
const active=plan.rows.filter(row=>row.bytes!==0).map(row=>({
    kind:row.role,wordCount:row.bytes/4,
    source:"ROM",destination:row.destination>>>24===3?"IWRAM":"EWRAM",
    typedWords:row.partialData?row.offsets.length:null,
    executableBank:!!row.bank,
}));
a.deepEqual(active.map(x=>[x.kind,x.wordCount,x.destination,x.typedWords]),[
    ["copy",2350,"IWRAM",null],["copy",774,"EWRAM",null],
    ["copy",631,"IWRAM",558],["fill",2654,"IWRAM",null]]);
console.log(JSON.stringify({scope:"static only",svc:"0x"+at.toString(16),table:"0x"+table.toString(16),
    inactiveCountZero:4,active,strictPlans:strict.length,partialPlans:partial.length,
    existingEwramReceiptApplies:false},null,2));
