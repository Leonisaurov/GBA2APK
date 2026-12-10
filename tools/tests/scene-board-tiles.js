"use strict";
const assert=require("node:assert/strict"),{vramTileUploads}=require("../vram-tile-uploads"),
    COPY=require("../bounded-scalar-fields").armReferenceCopyBody(),ROM=0x08000000;
for(let i=0;i<2;i++){
    const b=Buffer.alloc(0x3000),p=0x600+i*0x140,pool=p+0x240,src=0x1700+i*0x80,short=0x1d00+i*0x80,
        v=0xc00+i*0x80,code=0x300,arm=0x03001100+i*0x100,out=0x06014000+i*0x400,
        firstLimit=0x06011980+i*0x80,count=i?16:40;
    const w=(p,x)=>b.writeUInt32LE(x,p),h=(p,x)=>b.writeUInt16LE(x,p),seq=(p,...xs)=>xs.forEach((x,j)=>h(p+2*j,x));
    const bl=(p,q)=>{const d=(q-p-4)>>1;seq(p,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    const lit=(p,r,cell,val)=>{h(p,0x4800|r<<8|(cell-((p+4)&~3))/4);w(cell,val);};
    COPY.forEach((op,j)=>w(code+4*j,op));
    const banks=[{source:ROM+code,dest:arm,bytes:COPY.length*4,
        instructions:COPY.map((_,j)=>({offset:j*4,width:4,thumb:false}))}];
    w(v,0xe7fd4778);w(v+4,0xe51ff004);w(v+8,arm+56);
    seq(p-0x44,0xb5f0,0x46de,0x4657,0x464e,0x4645,0xb5e0);
    seq(p-6,0xcd0f);bl(p-4,v);
    seq(p,0x2280,0,0,0x0029,0x0092);lit(p+2,5,pool,ROM+src);bl(p+10,v);
    seq(p+14,0x22c0,0x0029,0,0x3580,0x0052);
    seq(p+28,0x2280,0x0029,0);
    seq(p+38,0x2280,0x0029,0,0x0052);
    seq(p+50,0x2280,0x0029,0,0x0052);
    seq(p+62,0x2280,0x0029,0);
    seq(p+72,0x22c0,0x0029,0,0x0052);
    seq(p+84,0x2280);lit(p+86,1,pool+4,ROM+short);
    let next=out;
    const expected=[[0,10,512],[14,24,384],[28,34,128],[38,46,256],[50,58,256],[62,68,128],[72,80,384],[84,90,128]].map(([s,q,n],j)=>{
        const dst=j===7?0x06012000+i*0x80:next;
        next+=n;
        lit(p+s+4,0,pool+8+4*j,dst);bl(p+q,v);
        return {link:(ROM+p+q+4)|1,source:ROM+(j<2?src:j<7?src+128:short),dst,n};
    });
    seq(p+94,0,0x46a1,0x001c,0,0,0x0035,0x3d80,0x0028,0x2220,0x0021,0x3520);bl(p+116,v);
    lit(p+94,3,pool+0x30,ROM+src-32);lit(p+100,6,pool+0x34,firstLimit);lit(p+102,7,pool+0x38,firstLimit+32*count);
    seq(p+120,0x42ae,0xd1f7,0x3680,0x42be,0xd1f2);
    for(const [start,n] of [[src-32,544],[short,128]])
        for(let j=0;j<n;j++)b[start+j]=((j+i)&3)<<4|((j>>>1)&3);
    for(let j=0;j<count;j++)expected.push({link:(ROM+p+120)|1,source:ROM+src-32,dst:firstLimit-128+32*j,n:32});
    const pull=x=>vramTileUploads(x,banks).plans.find(s=>s.first===ROM+p);
    assert.deepEqual(pull(b)?.copies,expected);
    for(const change of [
        x=>x.writeUInt16LE(0x357f,p+20),x=>x.writeUInt32LE(ROM+src-64,pool+0x30),
        x=>x.writeUInt32LE(firstLimit+32,pool+0x38),x=>x.writeUInt16LE(0xd1f5,p+122),
        x=>x.writeUInt32LE(0x0600fff0,pool+8),x=>x.writeUInt32LE(arm+60,v+8),
    ]){const x=Buffer.from(b);change(x);assert.equal(pull(x),undefined);}
    const neighbor=Buffer.from(b);neighbor[src+512]^=1;
    assert.deepEqual(vramTileUploads(neighbor,banks).dispatches,vramTileUploads(b,banks).dispatches);
    const q=p+0x82,ext=p+0x2a0,frame=0x2100+i*0x60,small=0x2300+i*0x100,tex=0x1900+i*0x100,
        table=0x1500+i*0x40,start=0x06015000+i*0x100,tiles=4+i*2,borderDest=0x06011e00;
    // Distinct data domains: a repeated frame strip, a bounded pointer table,
    // and the following detail texture with its own exact owner.
    for(const [a,n] of [[frame,96],[small,32*tiles],[tex,256]])
        for(let j=0;j<n;j++)b[a+j]=((j&3)<<4)|((j>>>1)&3);
    for(let j=0;j<tiles;j++)w(table+j*4,ROM+small+j*32);
    seq(q,0x464c,0x2501,0x2703,0,0x003b,0x10a8,0x303c,0x402b,0x0080,0x18c0,
        0,0x469c,0x0140,0x2220,0x0031,0x4460,0x3501);
    lit(q+6,6,ext,ROM+frame);lit(q+20,3,ext+4,0x06010000);bl(q+34,v);
    seq(q+38,0x2d0b,0xd1ee,0x0031,0x2220,0,0x3120);lit(q+46,0,ext+8,borderDest);bl(q+50,v);
    seq(q+54,0x0031,0x2220,0,0x3140);lit(q+58,0,ext+12,borderDest+352);bl(q+62,v);
    seq(q+66,0x4643,0x68da,0x23e8,0x58d0);bl(q+74,v);
    lit(q+78,5,ext+16,start);lit(q+80,6,ext+20,ROM+table);lit(q+82,7,ext+24,start+32*tiles);
    seq(q+84,0x0028,0x2220,0xce02,0x3520);bl(q+92,v);seq(q+96,0x42bd,0xd1f7,0x2280,0,0x0052);
    lit(q+102,1,ext+28,ROM+tex);lit(q+106,0,ext+32,0x06013300);bl(q+108,v);
    const scan=x=>vramTileUploads(x,banks),records=scan(b);
    assert.equal(records.plans.find(s=>s.first===ROM+q)?.copies.length,13+tiles);
    assert.equal(records.dispatches[0].filter(r=>r.repeat>1).length,2);
    const site=records.tableSites.get(ROM+q+88),matches=new Function("R","Program","return "+site.guard);
    const R=[];R[0]=R[5]=start+32;R[6]=ROM+table+4;R[7]=start+32*tiles;R[2]=32;
    assert(matches(R,{NO_CARTRIDGE:true,ROM_LENGTH:b.length}));
    R[6]+=4;assert(!matches(R,{NO_CARTRIDGE:true,ROM_LENGTH:b.length}));
    const o=q+0xc6,opool=ext+0xa0,detail=0x2580,at=0x06012080+i*0x200;
    seq(o,0x234a,0x33ff,0x5ce3,0x2b00,0xd100,0xe000);
    lit(o+12,5,opool,0x03000000);lit(o+14,3,opool+4,0xb08);
    seq(o+16,0x682a,0x58d3,0x2780);lit(o+22,2,opool+8,0x03002480);
    seq(o+24,0x00bf,0x6793);lit(o+28,1,opool+12,ROM+detail);lit(o+30,0,opool+16,at);
    seq(o+32,0x4690,0x003a);bl(o+36,v);lit(o+40,1,opool+20,0x03003000);seq(o+42,0xabff,0x33b8,0x6019);
    for(let j=0;j<512;j++)b[detail+j]=((j&3)<<4)|((j>>>1)&3);
    const grown=scan(b).plans.find(s=>s.first===ROM+q).copies;
    assert.equal(grown.length,14+tiles);assert.deepEqual(grown.at(-1),{link:(ROM+o+40)|1,source:ROM+detail,dst:at,n:512});
    h(o+24,0x00ff);assert.equal(scan(b).plans.find(s=>s.first===ROM+q).copies.length,13+tiles);
    const gap=Buffer.from(b);gap.writeUInt32LE(ROM+small+16,table+4);
    assert(!scan(gap).tableSites.has(ROM+q+88));

}
console.log("PASS eight scene OBJ slices and repeated border tiles; 12 strict negative owners excluded");
