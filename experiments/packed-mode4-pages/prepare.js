"use strict";
const fs=require("fs"),path=require("path"),assert=require("assert/strict");
const b=fs.readFileSync(process.argv[2]),dir=process.argv[3], video=require("../../tools/video-lowering");
const before=process.argv[4]==="before", colors=[0x001e,0x03c0,0x7800,0x3def];
for(let page=0;page<2;page++){
    const idx=(x,y)=>((Math.floor(x/15)+Math.floor(y/10)*(1+page)+page)&3),
        start=0x1000+page*0xa000+4,img=Buffer.alloc(38400*3);
    for(let y=0;y<160;y++)for(let x=0;x<240;x++){
        const i=y*240+x,n=idx(x,y);
        b[start+i]=n+1;
        for(let c=0;c<3;c++)img[3*i+c]=(((colors[n]>>>(5*c))&31)*255/31)|0;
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
    assert.deepEqual(got,[[0x08001000,0x06000000,9600,"bitmap4"],[0x0800b000,0x0600a000,9600,"bitmap4"]]);
    // Change one proof producer independently, preserve the other page.
    const pc=0x200,slot=(off)=>((off+4)&~3)+4*(b.readUInt16LE(off)&255);
    for(const mutate of [
        x=>x.writeUInt16LE(0x8003,pc+4), // wrong DISPCNT base register
        x=>x.writeUInt32LE(0x04000004,slot(pc)), // writes status not DISPCNT
        x=>x.writeUInt32LE(0x0413,slot(pc+2)), // Mode 3 is not indexed
        x=>x.writeUInt32LE(0x0014,slot(pc+2)), // BG2 not enabled
        x=>x.writeUInt32LE(0x06000004,slot(pc+8)), // not page origin
        x=>x.writeUInt32LE(0x06010000,slot(pc+8)), // OBJ range
        x=>x.writeUInt16LE(9599,0x1002), // fragment not the complete page
        x=>x.writeUInt16LE(9601,0x1002), // spills beyond Mode 4 pixels
        x=>x.writeUInt32LE(0x08000200,slot(pc+6)), // alias algorithm bytes
        x=>x.writeUInt16LE(0x506b,0x300+28), // not the exact copy loop
    ]){
        const copy=Buffer.from(b);mutate(copy);
        assert.ok(!plan(copy).some(p=>p.src===0x08001000),"invalid first page admitted");
    }
    const witnessed=video.discover(b);
    assert.equal(video.prepare(b,witnessed).records.length,0,"manual evidence cannot enable bitmap");
    const forged=witnessed.replace(" 0414 "," 0494 ");
    assert.notEqual(forged,witnessed);
    assert.ok(!video.prepare(b,forged,{verifyLayout:true}).records.some(r=>r.src===0x08001000));
    console.log("PASS exact two Mode 4 pages, 10 static denials and two evidence denials");
}
fs.writeFileSync(process.argv[2],b);
