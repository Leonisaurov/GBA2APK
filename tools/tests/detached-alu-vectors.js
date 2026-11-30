"use strict";
const fs=require("node:fs"),dir=process.argv[2],rom=Buffer.alloc(0x2800),base=0x08000000;
rom.writeUInt32LE(0xea00007e,0);rom[0xb2]=0x96;
rom.writeUInt32LE(0xeafffffe,0x200);
const cases=[],seeds=[];
let addr=0x400;
function arm(code,operation){
    const op=(0xe0102001|(code<<21))>>>0;
    rom.writeUInt32LE(op,addr);rom.writeUInt32LE(0xeafffffe,addr+4);
    cases.push({key:base+addr,dest:2,op:operation});seeds.push("0x"+(base+addr).toString(16));addr+=8;
}
function thumb(op,operation,dest=0){
    rom.writeUInt16LE(op,addr);rom.writeUInt16LE(0xe7fe,addr+2);
    cases.push({key:base+addr+1,dest,op:operation});seeds.push("0x"+(base+addr+1).toString(16));addr+=8;
}
for(const [code,operation] of [[4,"add"],[2,"sub"],[5,"adc"],[6,"sbc"],[3,"rsb"],
    [7,"rsc"],[0,"and"],[1,"xor"],[12,"or"],[14,"bic"]])arm(code,operation);
thumb(0x1842,"add",2);thumb(0x1a42,"sub",2);
for(const [code,operation] of [[5,"adc"],[6,"sbc"],[0,"and"],[1,"xor"],[12,"or"],[14,"bic"]])
    thumb(0x4008|(code<<6),operation);
const values=[0,1,2,0x7ffffffe,0x7fffffff,0x80000000,0x80000001,0xfffffffe,0xffffffff,0x55aa33cc,0xaa55cc33];
const vectors=[];
for(const test of cases)for(const a of values)for(const b of values)for(const flags of [0,1,2,3]){
    const cpsr=(0x1f|((test.key&1)?32:0)|(flags&1?0x20000000:0)|(flags&2?0x10000000:0))>>>0;
    vectors.push([test.key.toString(16),test.dest,test.op,a.toString(16),b.toString(16),cpsr.toString(16)].join(" "));
}
fs.writeFileSync(dir+"/alu.gba",rom);
fs.writeFileSync(dir+"/alu.json",JSON.stringify({seeds,relocations:[]}));
fs.writeFileSync(dir+"/vectors.txt",vectors.join("\n")+"\n");
