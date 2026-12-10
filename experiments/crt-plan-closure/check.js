"use strict";
const a=require("node:assert/strict"),path=require("node:path"),compare=require("./compare"),ROM=0x08000000;
const checkout=process.argv[2]??path.resolve(__dirname,"../..");
const {crtRegions,closedPlans}=require(path.resolve(checkout,"tools/crt-resource-audit.js"));
const rom=Buffer.alloc(0x300);
const w=(p,word)=>rom.writeUInt32LE(word>>>0,p);
w(0,0xea00002e);w(0xc0,0xe28f40b8);w(0xc4,0xe8b40007);w(0xc8,0xe3500000);
w(0xcc,0x1f0b0000);w(0xd0,0x1afffffb);w(0xd4,0xeafffffe);
// Original adjacent copy ranges: a whole-row bitmap would be tempted to
// treat them as one. The shape recognizer must retain both identities.
w(0x180,ROM+0x200);w(0x184,0x02000040);w(0x188,0x84000002);
w(0x18c,ROM+0x208);w(0x190,0x02000048);w(0x194,0x84000002);
w(0x20c,0x89abcdef);
const expected=crtRegions(rom);
a.equal(expected.length,2);
const partial=closedPlans(rom,true);
a.equal(partial.length,1);
a.equal(partial[0].rows[1].unresolved,true);
a.equal(closedPlans(rom,false).length,0);
const [A,B]=expected;
const own=(r,offset,bytes)=>({owner:r.tableRow,role:r.role,ownerType:"source-field",offset,bytes,
    source:r.source+offset,destination:r.destination+offset});
const plan=(r,...owners)=>({...r,owners});
const before=[plan(A,own(A,0,8)),plan(B,own(B,0,4))];
const intermediate=[before[0],plan(B,...before[1].owners,own(B,4,1),own(B,5,1))];
const complete=[before[0],plan(B,...intermediate[1].owners,own(B,6,2))];
const sentinel={at:ROM+0x198,words:[0,0,0]};
const walk={rootCertified:true,ordering:"ordinary-word-copy-before-next",endedAt:sentinel.at,rows:[A.tableRow,B.tableRow]};
const inputs={expected,before,after:intermediate,walk,sentinel};
const progress=compare(inputs);
a.equal(progress.sentinelPresent,true);a.equal(progress.walkProven,true);
a.equal(progress.descriptorsClosed,false);a.equal(progress.terminalClosed,false);
a.equal(progress.eligibleForIndependentExitProof,false);
a.deepEqual(progress.rows.map(r=>[r.before,r.after,r.gaps]),[[8,8,[]],[4,6,[{offset:6,bytes:2}]]]);
console.log("PASS resolving only lanes +4/+5 of second copy lowers its gap; it cannot certify global sentinel continuation or exit priority");

const final=compare({...inputs,after:complete});
a.equal(final.terminalClosed,true);
a.equal(compare({...inputs,after:complete,walk:{...walk,rows:[B.tableRow,A.tableRow]}}).terminalClosed,false);
a.equal(compare({...inputs,after:complete,walk:{...walk,rootCertified:false}}).eligibleForIndependentExitProof,false);
a.equal(compare({...inputs,after:complete,sentinel:{...sentinel,words:[0,1,0]}}).terminalClosed,false);
a.equal(compare({...inputs,before:[before[0]],after:[complete[0]]}).terminalClosed,false);
console.log("PASS complete lanes only qualify with both descriptors, exact order, trusted walk, and complete sentinel");

const forged=own(B,6,2); // numeric range is perfect; signer/owner isn't.
a.throws(()=>compare({...inputs,after:[complete[0],plan(B,...intermediate[1].owners,{...forged,owner:A.tableRow})]}),
    /foreign-effect-owner/);
a.throws(()=>compare({...inputs,after:[complete[0],plan(B,...intermediate[1].owners,{...forged,role:"fill"})]}),
    /foreign-effect-owner/);
a.throws(()=>compare({...inputs,after:[plan(A,own(A,0,8),own(A,7,2)),complete[1]]}),/typed-range-spill/);
a.throws(()=>compare({...inputs,after:[complete[0],plan(B,own(B,1,7))]}),/nonmonotonic/);
a.throws(()=>compare({...inputs,after:[complete[0],{...complete[1],source:B.source+4}]}),/descriptor-identity/);
console.log("PASS reject foreign owner/fill, typed range spilling into an adjacent row, nonmonotonic lanes and same-size source drift");
