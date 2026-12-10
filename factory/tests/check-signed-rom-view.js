"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const script=new vm.Script(fs.readFileSync(path.join(__dirname,"../node-shim.js"),"utf8"));
const rom=Buffer.from([0,0,0x7f,0x7f,0x80,0x80,0xff,0xff,0x34,0x92,0x7f,0x80]);
let actual;
script.runInNewContext({blockLimit:1,bridge:{
    size:()=>rom.length,detached:()=>false,snekAssets:()=>false,
    octet:i=>rom.readUInt8(i),half:i=>rom.readUInt16LE(i),
    read:()=>`
        let fs=require("fs"),r=fs.readFileSync("rom.gba"),out=[];
        for(let i=0;i<r.length;i++)out.push([r.readInt8(i),r.readUInt8(i)]);
        for(let i=0;i+1<r.length;i++)out.push([r.readInt16LE(i),r.readUInt16LE(i)]);
        fs.writeFileSync("result",JSON.stringify(out));
    `,
    write:(_,s)=>{actual=JSON.parse(s);}
}});
const expected=[];
for(let i=0;i<rom.length;i++)expected.push([rom.readInt8(i),rom.readUInt8(i)]);
for(let i=0;i+1<rom.length;i++)expected.push([rom.readInt16LE(i),rom.readUInt16LE(i)]);
assert.deepEqual(actual,expected);
console.log("PASS signed and unsigned byte/halfword reads agree across positive, negative and unaligned inputs");
