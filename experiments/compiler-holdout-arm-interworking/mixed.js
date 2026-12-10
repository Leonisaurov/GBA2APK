"use strict";
const fs=require("node:fs"), root=process.argv[2], seed=fs.readFileSync(root+"/arm-switch-2.gba");
for(const [name,index,target] of [["inside",2,0x150],["outside",4,0x150],["control",2,0x144],["unknown",2,0x150]]){
 const b=Buffer.from(seed),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p),R=0x08000000;
 w(0,0xea00002e); w(0xc0,0xe3a02000|index); w(0xc4,0xe59f901c);w(0xc8,0xe59f401c);w(0xcc,0xe12fff14);
 h(0xd8,0x4b00);h(0xda,0x4718);w(0xdc,R+target);
 w(0xe8,R+0x260);w(0xec,R+0xd9);
 w(0x270,R+0x350);
 if(name==="unknown"){w(0xcc,0xe59f7010);w(0xd0,0xe12fff14);h(0xd8,0x463b);w(0xe4,R+target);}
 fs.writeFileSync(`${root}/mixed-${name}.gba`,b);
}
