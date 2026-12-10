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
// A sprite heap consumes byte counts, not an arbitrary pointer table.
// Validate the OBJ address or allocation ABI, then derive the sizes from
// the three legal shape classes and four size codes (4 bits per pixel).
const tilesBytes=i=>{
    const size=i&3;
    if(i<4)return 32<<(2*size);
    return 64<<(size===3?4:size);
};
function allocationSizes(rom){
    const out=new Map(),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),
        fit=(p,n)=>p>=HEADER&&p+n<=rom.length,overlap=(a,n,b,m)=>a<b+m&&b<a+n;
    const match=(p,seq)=>fit(p,2*seq.length)&&seq.every((op,i)=>h(p+2*i)===op);
    const call=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const literal=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const cell=((p+4)&~3)+4*(h(p)&255);
        return fit(cell,4)?{cell,value:w(cell)}:null;
    };
    const ram=r=>r&&(r.value&3)===0&&r.value>=0x02000000&&r.value<0x02040000;
    const releaseSink=[0xb5f0,0xaf03,0xb085,0x9303,0x2a04,0xb404,0xbc40,0xd800,0x2604,0x1e73,0x4033,0x1e5c,0x41a3];
    const allocSink=[0xb5f0,0xaf03,0xb087,0x0006,0x2904,0xb402,0xbc20,0xd800,0x2504,0x1e6c,0x402c,0x1e60,0x4184];
    function catalog(p,reg,rd,sink,start,last,refs){
        const base=literal(p-2,reg),at=base?.value-ROM;
        if(!base||!fit(at,48)||(at&3)||refs.some(r=>!r||overlap(at,48,r.cell,4))||
            overlap(at,48,start,last+4-start)||overlap(at,48,sink,26))return;
        for(let i=0;i<12;i++)if(w(at+4*i)!==tilesBytes(i))return;
        out.set(ROM+p,`R[${rd}]=g.objAllocationBytes(R[${reg}],R[0],0x${base.value.toString(16)});`);
    }
    for(const p of find(rom,0xffff,0x5813,HEADER+22,rom.length-11)){
        const field=h(p-6),obj=field>>>3&7;
        const refcount=h(p-22)===(0x6800|obj<<3)||fit(p-24,2)&&h(p-24)===obj&&h(p-22)===0x6800;
        if(!refcount||obj<4||field!==(0x7c00|obj<<3)||h(p-4)!==0x0080||
            !match(p-20,[0x1e40,0x6000|obj<<3])||(h(p-16)&0xff00)!==0xd100||
            !match(p-14,[0x68c0|obj<<3,0x0140])||h(p-8)!==0x1841)continue;
        const vram=literal(p-10,1);
        if(vram?.value!==0x06010000)continue;
        const receiver=literal(p+2,(h(p+2)>>>8)&7);
        if(!ram(receiver))continue;
        let invoke,start;
        if((h(p+2)&0xff00)===0x4e00&&match(p+4,[0x2208,0x0030])){invoke=p+8;start=p-24;}
        else if(obj===5&&(h(p+2)&0xff00)===0x4800&&h(p+4)===0x9a01&&fit(p-44,24)&&
            match(p-44,[0x2008,0x9001,0xe004,0x1c76,0x9804,0x4286,0xd100])&&
            (h(p-30)&0xf800)===0xe000&&match(p-28,[0x00b0,0x9903,0x580d])){invoke=p+6;start=p-44;}
        else continue;
        const sink=call(invoke);
        if(match(sink,releaseSink))catalog(p,2,3,sink,start,invoke,[vram,literal(p-2,2),receiver]);
    }
    for(const p of find(rom,0xffff,0x580a,HEADER+22,rom.length-15)){
        const receiver=literal(p+6,5),invoke=p+12,sink=call(invoke);
        if(!match(p-10,[0x9b04,0x7b18,0x9010,0x0080])||
            !match(p+2,[0x685e,0x689c])||!match(p+8,[0x2108,0x0028])||
            !ram(receiver)||!match(sink,allocSink))continue;
        catalog(p,1,2,sink,p-10,invoke,[literal(p-2,1),receiver]);
    }
    return out;
}
// Two consumers extract the independent two-bit OAM shape and size into
// an 8-byte row. Admit the 12 legal rows, never the reserved shape.
function pixelDimensions(rom){
    const out=new Map(),h=p=>rom.readUInt16LE(p),fit=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const seq=(p,words)=>fit(p,2*words.length)&&words.every((v,i)=>v===null||h(p+2*i)===v);
    const literal=p=>{
        if(!fit(p,2)||(h(p)&0xff00)!==0x4a00)return null;
        const a=((p+4)&~3)+4*(h(p)&255);
        return fit(a,4)?{at:a,base:rom.readUInt32LE(a)}:null;
    };
    const width=[[8,16,32,64],[16,32,32,64],[8,8,16,32]],
        height=[[8,16,32,64],[8,8,16,32],[16,32,32,64]];
    const shape=[0x0989,0x00c9,0x7868,0x0980,0x0140,0x1809];
    for(const load of find(rom,0xffff,0x6808,HEADER+46,rom.length-61)){
        const p=load-46, second=p+102;
        if(!seq(p,[0xb5f0,0x464f,0x4646,0xb4c0,0x1c05,0x1c0e,0x4690,0x78e9,
                0x0688,0x0ec7,0x2080,0x0100,0x4681,0x454e,0xd017])||
            !seq(p+32,[...shape,0x1889,0x6808,0x0204,0x0400])||
            !seq(p+78,[0x45c8,0xd019,null,0x78e9,...shape,0x3204,0x1889,0x6808,0x0204,0x0400]))continue;
        const a=literal(p+30),b=literal(p+82);
        if(!a||!b||a.base!==b.base||(a.base&3)||a.at<second+6||b.at<second+6)continue;
        const off=a.base-ROM;
        if(!fit(off,96)||(off<second+6&&off+96>p)||
            [a.at,b.at].some(q=>q<off+96&&off<q+4))continue;
        let same=true;
        for(let s=0;s<3;s++)for(let z=0;z<4;z++){
            const row=off+8*(s*4+z);
            if(rom.readUInt32LE(row)!==width[s][z]||rom.readUInt32LE(row+4)!==height[s][z])same=false;
        }
        if(!same)continue;
        const base='0x'+a.base.toString(16);
        out.set(ROM+load,'R[0]=g.objPixelDimension(R[1],'+base+',0);');
        out.set(ROM+second,'R[0]=g.objPixelDimension(R[1],'+base+',1);');
        if(out.size>32)return new Map();
    }
    return out;
}
module.exports={prepare,allocationSizes,pixelDimensions};
