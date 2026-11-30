"use strict";
const fs=require("node:fs"), dir=process.argv[2],base=0x08000000,b=Buffer.alloc(0x1000);
b.writeUInt32LE(0xea00007e,0);b[0xb2]=0x96;b.writeUInt32LE(0xeafffffe,0x200);
const cases=[], seeds=[];
let p=0x400;
function add(op,name,thumb,indexed=false){
    const key=base+p+Number(thumb);
    if(thumb){b.writeUInt16LE(op,p);b.writeUInt16LE(0xe7fe,p+2);}
    else{b.writeUInt32LE(op>>>0,p);b.writeUInt32LE(0xeafffffe,p+4);}
    seeds.push("0x"+key.toString(16));cases.push([key,name,indexed]);p+=8;
}
for(const [op,n] of [[0xe5902000,"ldr"],[0xe5801000,"str"],[0xe5d02000,"ldrb"],[0xe5c01000,"strb"],
    [0xe1d020b0,"ldrh"],[0xe1c010b0,"strh"],[0xe1d020d0,"ldrsb"],[0xe1d020f0,"ldrsh"],
    [0xe1002091,"swp"],[0xe1402091,"swpb"]])add(op,n,false);
for(const [op,n] of [[0x6802,"ldr"],[0x6001,"str"],[0x7802,"ldrb"],[0x7001,"strb"],[0x8802,"ldrh"],
    [0x8001,"strh"]])add(op,n,true);
add(0x56c2,"ldrsb",true,true);add(0x5ec2,"ldrsh",true,true);
const vectors=[];
for(const [key,op,indexed] of cases)for(let offset=0;offset<8;offset++)
    for(const data of [0,0x8040ff01,0x7f7f7f7f,0xffffffff])vectors.push(
        [key.toString(16),op,offset,Number(indexed),data.toString(16)].join(" "));
fs.writeFileSync(dir+"/mem.gba",b);fs.writeFileSync(dir+"/mem.json",JSON.stringify({seeds,relocations:[]}));
fs.writeFileSync(dir+"/mem.txt",vectors.join("\n")+"\n");
