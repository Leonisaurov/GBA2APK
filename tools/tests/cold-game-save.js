"use strict";
// Independent synthetic ARM gameplay: validate persisted progress at power-on,
// write payload/inverse/magic only on A, and draw saved position in Mode 3.
const fs=require("node:fs"),rom=Buffer.alloc(0x400),code=[],labels={},pending=[];
const start=0xc0;
function ins(...words){code.push(...words);}
function label(name){labels[name]=code.length;}
function branch(name,condition=14){pending.push({at:code.length,name,condition});ins(0);}
const lits=[];
function ldr(rd,value){lits.push({at:code.length,rd,value});ins(0);}
ins(0xe3a08000); // default progress = 0
ldr(4,0x0e000000);
ins(0xe5d40000,0xe350005a);branch("devices",1); // magic
ins(0xe5d41001,0xe3510001);branch("devices",3); // unsigned payload <1
ins(0xe3510003);branch("devices",8); // unsigned payload >3
ins(0xe5d42002,0xe22130ff,0xe1520003);branch("devices",1); // complement
ins(0xe1a08001);
label("devices");
ldr(5,0x04000130);ldr(6,0x06000000);ldr(7,0x04000000);
ldr(0,0x0403);ins(0xe1c700b0); // mode 3, enable BG2
label("poll");
ins(0xe1d500b0,0xe3100001);branch("draw",1); // active-low A
ins(0xe3a01002,0xe22120ff,0xe3a0305a,0xe5c41001,0xe5c42002,0xe5c43000,0xe1a08001);
label("draw");
ins(0xe3a00000,0xe1c600b0,0xe1c600b2,0xe1c600b4,0xe1c600b6); // erase old marker
ins(0xe3580000,0x03a0001f,0x13a00b1f,0xe0862088,0xe1c200b0); // red/blue, x=progress
branch("poll");
for(const {at,name,condition} of pending)
    code[at]=(condition<<28)|0x0a000000|((labels[name]-at-2)&0xffffff);
for(const {at,rd,value} of lits){
    code[at]=0xe59f0000|(rd<<12)|((code.length-at-2)*4);code.push(value);
}
rom.writeUInt32LE(0xea00002e,0);rom[0xb2]=0x96;
rom.write("SRAM_V",0x380,"ascii");
code.forEach((op,i)=>rom.writeUInt32LE(op>>>0,start+4*i));
fs.writeFileSync(process.argv[2],rom);
