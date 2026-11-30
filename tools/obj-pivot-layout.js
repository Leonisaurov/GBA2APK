"use strict";
const find=require("./halfword-candidates");
const ROM=0x08000000,HEADER=0xc0;
function prepare(rom){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),sites=new Map();
    const layout=[0xb570,0x1c06,0x0609,0x0612,0x061b,0x0e1b,0x4c00,0x0dd2,0x0d49,0x1852,0x1910,
        0x7805,0x3401,0x1912,0x7811,0x2002,0x4003,0x2b00,0xd003,0x0668,0x0e05,0x0648,0x0e01,
        0x1c30,0x3028,0x7005,0x3001,0x7001,0xbc70,0xbc01,0x4700];
    if(rom.length<HEADER+2*layout.length)return sites;
    for(const p of find(rom,0xffff,layout[0],HEADER,rom.length-2*layout.length+1)){
        if(!layout.every((q,i)=>(h(p+2*i)&(i===6?0xff00:0xffff))===q))continue;
        const at=((p+16)&~3)+4*(h(p+12)&255);
        if(at<HEADER||at+4>rom.length||at<p+62&&p<at+4)continue;
        const base=w(at),off=base-ROM;
        if(off<HEADER||off+24>rom.length||off<p+62&&p<off+24||off<at+4&&at<off+24)continue;
        let exact=true;
        for(let shape=0;shape<3;shape++)for(let size=0;size<4;size++)for(let axis=0;axis<2;axis++){
            const row=4*shape+size,wide=shape===1&&axis===0||shape===2&&axis===1,
                half=shape===0?4<<size:wide?8<<(size===0?0:size===3?2:1):4<<(Math.max(0,size-1));
            if(rom.readUInt8(off+2*row+axis)!==(-half&255))exact=false;
        }
        if(!exact)continue;
        const source="0x"+base.toString(16);
        sites.set(ROM+p+22,`R[5]=g.objPivotByte(R[0],${source},0);`);
        sites.set(ROM+p+28,`R[1]=g.objPivotByte(R[2],${source},1);`);
    }
    return sites;
}
module.exports={prepare};
