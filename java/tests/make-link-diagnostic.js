// Minimal synthetic ARM cartridge for the translated host harness, not a retail ROM.
"use strict";
const fs=require("node:fs"), rom=Buffer.alloc(4096), labels=new Map(), fixes=[];
let pc=0xc0;
function word(i){rom.writeUInt32LE(i>>>0,pc);pc+=4;}
function label(name){labels.set(name,pc);}
function branch(name,condition=14){fixes.push({at:pc,name,condition});word(0);}
const literals=new Map();
function literal(reg,n){
  if(!literals.has(n))literals.set(n,"literal"+literals.size);
  fixes.push({at:pc,name:literals.get(n),reg});word(0);
}
function mov(r,i){word(0xe3a00000|(r<<12)|i);}
function load(r,b,o){word(0xe5900000|(b<<16)|(r<<12)|o);}
function store(r,b,o){word(0xe5800000|(b<<16)|(r<<12)|o);}
function half(load,r,b,o){
  word(0xe1c000b0|(load?0x100000:0)|(b<<16)|(r<<12)|((o&0xf0)<<4)|(o&15));
}
function cmp(r,i){word(0xe3500000|(r<<16)|i);}
function cmpReg(a,b){word(0xe1500000|(a<<16)|b);}
function tst(r,i){word(0xe3100000|(r<<16)|i);}
const background=(value)=>{literal(0,value);half(false,0,6,0);};

rom.writeUInt32LE(0xea00002e,0);rom[0xb2]=0x96;
literal(6,0x05000000); // backdrop visible without a BG or CPU seeded colors
literal(7,0x04000120); // SIOMULTI/SIOCNT/SIOMLT_SEND
literal(8,0x04000202); // IF
literal(9,0x04000130); // KEYINPUT
literal(10,0x02000000); // last guest-visible register observations
literal(5,0x04000000);mov(0,0);half(false,0,5,0); // release forced blank
background(0x7c00); // blue: select role
label("keys");
half(true,0,9,0);word(0xe2000003); // AND r0,r0,#3
cmp(0,2);branch("parent",0);cmp(0,1);branch("child",0);branch("keys");
label("parent");mov(11,0);literal(0,0xca21);branch("configure");
label("child");mov(11,4);literal(0,0x7e19);
label("configure");
half(false,0,7,10);
mov(0,0x80);half(false,0,8,0); // clear old serial IF
literal(0,0x6000);half(false,0,7,8);
background(0x03ff); // yellow: await agreement/transfer
label("ready");half(true,0,7,8);tst(0,8);branch("ready",0);
word(0xe2000004);cmpReg(0,11);branch("failed",1); // menu role must match guest role
cmp(11,0);branch("wait",1);
literal(0,0x6080);half(false,0,7,8);
label("wait");half(true,0,7,8);tst(0,0x40);branch("failed",1);
half(true,1,8,0);tst(1,0x80);branch("wait",0);
store(0,10,8);store(1,10,12);
tst(0,0x80);branch("failed",1);
load(0,7,0);store(0,10,0);
literal(1,0x7e19ca21);cmpReg(0,1);branch("failed",1);
load(0,7,4);store(0,10,4);
literal(1,0xffffffff);cmpReg(0,1);branch("failed",1);
background(0x03e0);branch("stop"); // green
label("failed");background(0x001f); // red
label("stop");branch("stop");
for(const [v,name] of literals){label(name);word(v);}
for(const f of fixes){
  const d=labels.get(f.name)-f.at-8;
  if(!Number.isInteger(d)||d%4)throw Error("bad fixup: "+f.name);
  if(f.reg===undefined)rom.writeUInt32LE(((f.condition<<28)|0x0a000000|((d>>2)&0xffffff))>>>0,f.at);
  else{
    if(d<0||d>=4096)throw Error("literal out of range: "+f.name);
    rom.writeUInt32LE((0xe59f0000|(f.reg<<12)|d)>>>0,f.at);
  }
}
fs.writeFileSync(process.argv[2],rom);
