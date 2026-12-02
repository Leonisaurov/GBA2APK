"use strict";
// ARM guest uses real SWIs, then exposes destination and surrounding
// canaries as RGB555 pixels. No resource reads or cartridge runtime.
const fs=require("node:fs"),b=Buffer.alloc(0x800),xs=[],ls=[],start=0xc0,
    stride=20,ram=0x02010000,readable=ram+0x200,canary=0x4567;
const op=x=>xs.push(x);
function lit(reg,value){ls.push([xs.length,reg,value]);op(0);}
function strh(rn,rd,offset){
    op(0xe1c000b0|rn<<16|rd<<12|((offset&0xf0)<<4)|(offset&15));
}
const rows=[
    [0x00000000,11,1,0],
    [0x01000020,11,1,0],
    [0x01000100,11,0x04000001,0],
    [0x00004000,11,0x01000002,0],
    [0x01000010,12,0x01000008,0],
    [0x00000004,12,8,0],
    [0x80000100,11,4,0],
    [0xf1000020,11,0x05000001,0],
    [0xffffffff,12,8,0],
    [readable,11,1,1],
    [readable,11,0x04000001,2],
    [readable,12,8,16],
];
const expected=Array(stride*rows.length).fill(canary);
lit(4,ram);lit(3,canary);lit(5,ram+2*expected.length);
op(0xe0c430b2);op(0xe1540005);op(0x1afffffc); // STRH postincrement, CMP, BNE
lit(4,readable);
for(let i=0;i<16;i++){
    if(i===0)lit(3,0x1901);else op(0xe2833001);
    strh(4,3,2*i);
}
for(const [i,[src,swi,control,count]] of rows.entries()){
    lit(0,src);lit(1,ram+2*i*stride+4);lit(2,control);
    op(0xef000000|(swi<<16));
    for(let j=0;j<count;j++)expected[i*stride+2+j]=0x1901+j;
}
lit(4,0x04000000);lit(3,0x0403);strh(4,3,0);
lit(4,ram);lit(5,0x06000000);lit(6,ram+2*expected.length);
op(0xe0d430b2);op(0xe0c530b2);op(0xe1540006);op(0x1afffffb); // render all canaries too
op(0xeafffffe);
for(const [at,r,value] of ls){
    xs[at]=0xe59f0000|(r<<12)|((xs.length-at-2)*4);xs.push(value);
}
b.writeUInt32LE(0xea00002e,0);b[0xb2]=0x96;
xs.forEach((v,i)=>b.writeUInt32LE(v>>>0,start+4*i));
fs.writeFileSync(process.argv[2],b);
fs.writeFileSync(process.argv[3],JSON.stringify(expected));
