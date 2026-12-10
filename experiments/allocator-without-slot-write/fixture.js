"use strict";
const fs=require("fs"),b=Buffer.alloc(0x200);
const word=(p,x)=>b.writeUInt32LE(x>>>0,p);
const branch=(p,to,c=14)=>word(p,(c<<28)|0x0a000000|(((to-p-8)>>2)&0xffffff));
branch(0,0xc0);b[0xb2]=0x96;
word(0xc0,0xe3a00402);      // mov r0, #0x02000000 (canonical row)
word(0xc4,0xe59f1014);      // ldr r1, [pc,#0x14] (callback)
word(0xc8,0xe5801004);      // str r1, [r0,#4] (only memory write in both paths)
branch(0xcc,0x100);
word(0xe0,0x080001c1);
word(0x100,0xe3520000);     // cmp r2,#0 (fixture path selector)
branch(0x104,0x120,0);      // beq free
branch(0x108,0x140);        // ordinary stay-active
word(0x120,0xe3a03000);     // mov r3,#0 (register-owned occupancy: free)
branch(0x124,0x160);
word(0x140,0xe3a03001);     // mov r3,#1 (same value, remains active)
branch(0x144,0x180);
word(0x160,0xe3a03001);     // mov r3,#1 (reuse same row/target; no RAM change)
branch(0x164,0x180);
word(0x180,0xe3a02000);     // normalize selector before comparing terminal state
word(0x184,0xe3520000);
branch(0x188,0x188);
b.writeUInt16LE(0x4770,0x1c0);
fs.writeFileSync(process.argv[2],b);
