"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),mode=require("../mode3-bitmap-copies");
const ROM=0x08000000,RAM=0x03000200;
function fixture({columns,rows,x,y,dx,dy,shift}){
    const b=Buffer.alloc(0x800),h=(p,v)=>b.writeUInt16LE(v,p+shift),w=(p,v)=>b.writeUInt32LE(v>>>0,p+shift);
    b.writeUInt32LE((0xea000000|((0xc0+shift-8)>>2))>>>0,0);b[0xb2]=0x96;
    w(0xc0,0xe59fd008);w(0xc4,0xe59f0008);w(0xc8,0xe12fff10);
    w(0xd0,0x03007f00);w(0xd4,ROM+0x101+shift);
    const words=[0x4d00,0x2300|4*columns*rows,0x195b,0x4699,0x4b00,0x4e00,0x4f00,0x4c00,
        0x4698,0x682b,0x1c38,0x4358,0x6831,0x6872,0x4440,0x3108,0x3208,0xf000,0xf800,
        0x8823,0x2b9f,0xd8fc,0x8823,0x2b9f,0xd9fc,0x3504,0x3608,0x454d,0xd1eb,0xe7fe];
    words.forEach((v,i)=>h(0x100+2*i,v));
    const bl=(p,d)=>{const imm=(d-p-4)>>1;h(p,0xf000|((imm>>11)&2047));h(p+2,0xf800|(imm&2047));};
    bl(0x122,0x200);
    for(const [i,[p,reg,v]] of [[0x100,5,RAM],[0x108,3,ROM+0x400+shift],
        [0x10a,6,ROM+0x500+shift],[0x10c,7,0x18],[0x10e,4,0x04000006]].entries()){
        const at=0x160+i*4;
        h(p,0x4800|(reg<<8)|((at-((p+4)&~3))/4));w(at,v);
    }
    mode.blitterShape().forEach((v,i)=>h(0x200+2*i,v));
    for(let i=0;i<columns*rows;i++){w(0x500+i*8,x+(i%columns)*dx);w(0x504+i*8,y+Math.floor(i/columns)*dy);}
    w(0x500+columns*rows*8,0x11223344); // plausible address, outside the grid
    return b;
}
const shapes=[
    {columns:4,rows:4,x:0,y:0,dx:36,dy:36,shift:0},
    {columns:3,rows:2,x:1,y:3,dx:25,dy:41,shift:0x40},
];
for(const shape of shapes){
    const {shift,columns,rows,x,y,dx,dy}=shape,b=fixture(shape),p=mode.collect(b);
    assert.equal(p.grids.length,1);
    const g=p.grids[0];
    assert.deepEqual([g.columns,g.rows,g.x,g.y,g.dx,g.dy,g.count],[columns,rows,x,y,dx,dy,columns*rows]);
    assert.equal(g.coords,ROM+0x500+shift);
    assert.equal(g.cell,RAM);
    assert.equal(p.sites.get(ROM+0x118+shift).role,"gridX");
    assert.equal(p.sites.get(ROM+0x11a+shift).role,"gridY");
    for(const [pos,width,value] of [[0x138,2,0xd1ea],[0x11a,2,0x6832],[0x122,2,0xe000],
        [0x508,4,0x12345678],[0x102,2,0x2300|4*(columns*rows+1)]]){
        const changed=Buffer.from(b);changed.writeUIntLE(value,pos+shift,width);
        assert.equal(mode.collect(changed).grids.length,0,"mutated control or table at "+pos.toString(16));
    }
}
if(process.argv[2])fs.writeFileSync(process.argv[2],fixture(shapes[0]));
console.log("PASS row-major coordinates at two layouts, exact consumer, loop bound and structural mutation");
