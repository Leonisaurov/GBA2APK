"use strict";
const fs=require("node:fs"), assert=require("node:assert/strict"), path=require("node:path");
const out=process.argv[2],id=Number(process.argv[3]);
const p=n=>path.join(out,n),b=Buffer.alloc(0x3000);
const lanes=new Uint16Array(512).fill(0x5249);
if(id<3||id===4){
    const original=id===4?0:id;
    const source=fs.readFileSync(p(`multi-${original}.gba`));source.copy(b);
    const [stop,originalDst,src,count,...colors]=fs.readFileSync(p(`multi-${original}.expect`),"utf8").trim().split(/\s+/).map(Number);
    assert.equal(count/2,colors.length);
    const dst=id===4?0x050001e0:originalDst,pc=stop-0x08000000;
    assert.ok(src>0x08000000);
    lanes.set(colors,(dst-0x05000000)/2);
    if(id===4)b.writeUInt32LE(dst,pc+10); // original constructor destination literal
    assert.equal(b.readUInt16LE(pc),0xe7fe);
    b.writeUInt16LE(0x4b03,pc); // literal at pc+14
    b.writeUInt16LE(0x4718,pc+2);
    b.writeUInt32LE(0x08002900,pc+14);
}else{
    for(const [i,v] of [[0,0x2929],[1,0x7654],[254,0x1234],[255,0x1357],[256,0x2b2b],
        [257,0x1717],[510,0x4567],[511,0x5678]])lanes[i]=v;
}
const code=fs.readFileSync(p(`payload-${id}.bin`));
assert.ok(code.length<=0x800);
code.copy(b,0x2800);
b.writeUInt32LE((0xea000000|((0x2800-8)>>2))>>>0,0);b[0xb2]=0x96;
fs.writeFileSync(p(`visual-${id}.gba`),b);
const image=Buffer.alloc(240*160*3);
for(let y=0;y<16;y++)for(let x=0;x<32;x++){
    const v=lanes[y*32+x], px=(240*y+x)*3;
    for(let c=0;c<3;c++)image[px+c]=(((v>>(5*c))&31)*255/31)|0;
}
fs.writeFileSync(p(`expected-${id}.ppm`),Buffer.concat([Buffer.from("P6\n240 160\n255\n"),image]));
