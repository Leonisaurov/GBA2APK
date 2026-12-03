"use strict";
const fs=require("node:fs");
const path=process.argv[2], b=Buffer.alloc(0x200);
const words=(p,...a)=>a.forEach((n,i)=>b.writeUInt32LE(n>>>0,p+4*i));
const halves=(p,...a)=>a.forEach((n,i)=>b.writeUInt16LE(n,p+2*i));
words(0,0xea00002e);b[0xb2]=0x96;
// ARM materializes a canonical EWRAM owner, publishes the Thumb callback,
// then enters a literal-derived Thumb main. No forced profile roots.
const writer=process.argv[4]==="writer";
words(0xc0,0xe59f000c,0xe59f100c,writer?0xe1a00000:0xe5801004,0xe59f2008,0xe12fff12,
    0x02000600,0x08000141,writer?0x080001a1:0x08000101);
// BL known scheduler; the scheduler does uncached live LDR + BX.
// Scope body has no call, stack manipulation, device effects or extra AOT key.
halves(0x100,0xf000,0xf80e,0xe7fe);
halves(0x120,0x6841,0x4708);
const nested=writer||process.argv[4]==="nested",framed=nested||process.argv[4]==="frame";
if(framed)halves(0x140,0xb530,0x68c2,0x2a00,0xd102,nested?0xf000:0x227a,nested?0xf81a:0x6082,0xe002,
    0x2255,0x6082,0xe7ff,0xbc30,0xbc01,0x4700);
else halves(0x140,0x227a,0x6082,0x4770);
if(writer){halves(0x1a0,0x4901,0x6041,0xe7ac);words(0x1a8,0x08000141);}
if(nested)halves(0x180,0x227a,0x6082,0x4770);
fs.writeFileSync(path,b);
fs.writeFileSync(process.argv[3],JSON.stringify({entry:0x08000141,bytes:framed?26:6,scheduler:0x08000121,
    caller:0x08000101,row:0x02000600,rowSize:16,reads:framed?[[12,16]]:[],writes:[[8,12]],
    ...(framed?{framed:true,denyEdge:[0x08000141,0x0800014f]}:{}),...(nested?{callLeaf:{entry:0x08000181,bytes:6}}:{}),...(writer?{writer:0x080001a1}:{})}));
