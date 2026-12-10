"use strict";
// One 8x8 source OBJ; expose different output-line phases of 4-line OBJ mosaic.
const fs=require("node:fs"),dir=process.argv[2];
const colors=[0x001f,0x03e0,0x7c00,0x03ff,0x7fe0,0x7c1f,0x4210,0x7fff];
const variants=[
 ["aligned",24,true,false],["unaligned",25,true,false],["wrap",253,true,false],
 ["double",25,true,true],["normal",25,false,false],["stencil",25,true,false,true],
];
for(const [label,y0,affine,double,stencil] of variants)for(const mode of ["off","on"]){
 const b=Buffer.alloc(0x1000),w=(p,v)=>b.writeUInt32LE(v>>>0,p);let pc=0x200,pool=0x800;
 const op=(v)=>{w(pc,v);pc+=4};
 const lit=(r,v)=>{op(0xe59f0000|(r<<12)|(pool-pc-8));w(pool,v);pool+=4};
 const br=(p,c=14)=>op((c<<28)|0x0a000000|(((p-pc-8)>>2)&0xffffff));
 const store=(a,v,half=true)=>{lit(0,a);lit(1,v);op(half?0xe1c010b0:0xe5801000)};
 w(0,0xea00007e);b[0xb2]=0x96;b.write("OBJ VMOSAIC",0xa0);
 // Backdrop is the high byte of the executing PC. The oracle requires cartridge, not multiboot.
 lit(0,0x05000000);op(0xe1a0600f);op(0xe1a06c26);op(0xe1c060b0);
 lit(0,0x07000000);lit(1,128);lit(2,0x0200);
 const disable=pc;op(0xe0c020b8);op(0xe2511001);br(disable,1); // STRH r2,[r0],#8
 for(let i=0;i<8;i++)store(0x05000202+2*i,colors[i]);
 // Rotate columns into rows; in the ordinary control the source rows are already distinct.
 for(let y=0;y<8;y++)store(0x06010000+4*y,stencil?0x01010101:affine?0x87654321:((y+1)*0x11111111)>>>0,false);
 store(0x07000000,0x1000|(stencil?0x800:0)|(affine?0x100:0)|(double?0x200:0)|y0);
 store(0x07000002,32);store(0x07000004,0); // x=32, matrix0, tile0
 store(0x07000006,0);store(0x0700000e,0x100);store(0x07000016,0xff00);store(0x0700001e,0);
 store(0x0400004c,mode==="on"?0x3000:0);
 if(stencil){
    store(0x05000002,0x4210);
    for(let y=0;y<8;y++)store(0x06000000+4*y,0x11111111,false);
    store(0x04000008,0x1f00);store(0x0400004a,0x0100); // BG0 only inside OBJ window
    store(0x04000040,0x2224);store(0x04000044,0x1921);store(0x04000048,0); // WIN0 blocks BG0 at x34..35
    store(0x04000000,0xb140);
 }else store(0x04000000,0x1040); // OBJ enable, 1D mapping
 op(0xeafffffe);
 fs.writeFileSync(dir+"/"+label+"-"+mode+".gba",b);
}
