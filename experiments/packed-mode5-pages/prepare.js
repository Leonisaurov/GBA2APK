"use strict";
const fs=require("fs"),path=require("path"),assert=require("assert/strict");
const b=fs.readFileSync(process.argv[2]),dir=process.argv[3], video=require("../../tools/video-lowering");
const before=process.argv[4]==="before", colors=[0x001e,0x03c0,0x7800,0x3def];
for(let page=0;page<2;page++){
    const start=0x1000+page*0xb000+4,img=Buffer.alloc(38400*3);
    for(let y=0;y<128;y++)for(let x=0;x<160;x++){
        const rgb=colors[(Math.floor(x/10)+Math.floor(y/8)*(1+page)+page)&3],i=y*160+x;
        // The top bit is not a color component but is part of the
        // original word read by CPU, so it must survive materialization.
        b.writeUInt16LE(rgb|((((x>>>1)+y+page)&1)<<15),start+2*i);
        for(let c=0;c<3;c++)img[3*(y*240+x)+c]=(((rgb>>>(5*c))&31)*255/31)|0;
    }
    fs.writeFileSync(path.join(dir,`page-${page}.ppm`),Buffer.concat([Buffer.from("P6\n240 160\n255\n"),img]));
}
const plan=rom=>{
    const rows=video.discover(rom);
    return rows?video.prepare(rom,rows,{verifyLayout:true}).records:[];
};
if(before)assert.equal(plan(b).length,0);
else{
    const got=plan(b).map(({src,dest,count,kind})=>[src,dest,count,kind]);
    assert.deepEqual(got,[[0x08001000,0x06000000,10240,"bitmap5"],[0x0800c000,0x0600a000,10240,"bitmap5"]]);
    const pc=0x200,slot=(off)=>((off+4)&~3)+4*(b.readUInt16LE(off)&255);
    for(const mutate of [
        x=>x.writeUInt16LE(0x8003,pc+4),
        x=>x.writeUInt32LE(0x04000004,slot(pc)),
        x=>x.writeUInt32LE(0x0413,slot(pc+2)), // Mode 3: direct color, different geometry
        x=>x.writeUInt32LE(0x0414,slot(pc+2)), // Mode 4: indexed, different geometry
        x=>x.writeUInt32LE(0x0015,slot(pc+2)), // BG2 not enabled
        x=>x.writeUInt32LE(0x0405,slot(pc+2)), // requested visible page
        x=>x.writeUInt32LE(0x06000004,slot(pc+8)),
        x=>x.writeUInt32LE(0x06014000,slot(pc+8)), // OBJ range
        x=>x.writeUInt16LE(9600,0x1002), // 38,400-byte Mode 4 frame is not full Mode 5
        x=>x.writeUInt16LE(10241,0x1002), // crosses directly into next page
        x=>x.writeUInt32LE(0x08000200,slot(pc+6)),
        x=>x.writeUInt16LE(0x506b,0x300+28),
    ]){
        const copy=Buffer.from(b);mutate(copy);
        assert.ok(!plan(copy).some(p=>p.src===0x08001000),"invalid first page admitted");
    }
    const witnessed=video.discover(b);
    assert.equal(video.prepare(b,witnessed).records.length,0);
    const forged=witnessed.replace(" 0415 "," 0495 ");
    assert.notEqual(forged,witnessed);
    assert.ok(!video.prepare(b,forged,{verifyLayout:true}).records.some(r=>r.src===0x08001000));
    console.log("PASS two RGB555 Mode 5 pages, 12 structural denials and two evidence denials");
}
fs.writeFileSync(process.argv[2],b);
