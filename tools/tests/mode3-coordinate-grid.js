"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),mode=require("../mode3-bitmap-copies");
const ROM=0x08000000,RAM=0x03000200;
function fixture({columns,rows,x,y,dx,dy,shift,atlas=false,indexed=false,traversal=false,move=false,redraw=false}){
    const b=Buffer.alloc(0x1400),h=(p,v)=>b.writeUInt16LE(v,p+shift),w=(p,v)=>b.writeUInt32LE(v>>>0,p+shift);
    b.writeUInt32LE((0xea000000|((0xc0+shift-8)>>2))>>>0,0);b[0xb2]=0x96;
    w(0xc0,0xe59fd008);w(0xc4,0xe59f0008);w(0xc8,0xe12fff10);
    w(0xd0,0x03007f00);w(0xd4,ROM+0x101+shift);
    const words=[0x4d00,0x2300|4*columns*rows,0x195b,0x4699,0x4b00,0x4e00,0x4f00,0x4c00,
        0x4698,0x682b,0x1c38,0x4358,0x6831,0x6872,0x4440,0x3108,0x3208,0xf000,0xf800,
        0x8823,0x2b9f,0xd8fc,0x8823,0x2b9f,0xd9fc,0x3504,0x3608,0x454d,0xd1eb,0xe7fe];
    words.forEach((v,i)=>h(0x100+2*i,v));
    const bl=(p,d)=>{const imm=(d-p-4)>>1;h(p,0xf000|((imm>>11)&2047));h(p+2,0xf800|(imm&2047));};
    bl(0x122,0x200);
    const bank=atlas?(redraw?0x700:0x600):0x400,stride=atlas?4+2*dx*dy:0x18;
    for(const [i,[p,reg,v]] of [[0x100,5,RAM],[0x108,3,ROM+bank+shift],
        [0x10a,6,ROM+0x500+shift],[0x10c,7,stride],[0x10e,4,0x04000006]].entries()){
        const at=0x160+i*4;
        h(p,0x4800|(reg<<8)|((at-((p+4)&~3))/4));w(at,v);
    }
    mode.blitterShape().forEach((v,i)=>h(0x200+2*i,v));
    for(let i=0;i<columns*rows;i++){w(0x500+i*8,x+(i%columns)*dx);w(0x504+i*8,y+Math.floor(i/columns)*dy);}
    w(0x500+columns*rows*8,0x11223344); // plausible address, outside the grid
    if(atlas){
        for(let tile=0;tile<2;tile++){
            const at=bank+tile*stride;h(at,dx);h(at+2,dy);
            for(let pixel=0;pixel<dx*dy;pixel++)h(at+4+2*pixel,0x1000*(tile+1)+pixel);
        }
        const neighbor=bank+2*stride;h(neighbor,1);h(neighbor+2,1);h(neighbor+4,0x3333);
    }
    if(indexed){
        const p=0xa48;
        const l=(inst,rd,at,v)=>{h(inst,0x4800|(rd<<8)|((at-((inst+4)&~3))/4));w(at,v);};
        l(0x900,4,0xa90,RAM);l(0x904,7,0xa94,ROM+0x500+shift);
        [0x4800,0x50a1,0x4341,0x4a00,0x00db,0x1850,0x58f9,0x18fb,0x685a,0x3108,0x3208,0xf000,0xf800,0xe7fe]
            .forEach((v,i)=>h(p+2*i,v));
        l(p,0,0xa98,stride);l(p+6,2,0xa9c,ROM+bank+shift);bl(p+22,0x200);
        w(0xd4,ROM+p+shift+1);
    }
    if(traversal){
        const pos=0xc00;
        mode.traversalShape().forEach((v,i)=>h(pos+2*i,v));
        h(pos+2,0x4b21);h(pos+4,0x4e21);
        w(pos+0x88,RAM);w(pos+0x8c,ROM+0x500+shift+8*columns*rows);
        populateOrders(b,0x500+shift+8*columns*rows,columns,rows);
        w(0xd4,ROM+pos+shift+1);
    }
    if(move){
        const p=0xe00,l=(inst,rd,at,v)=>{h(inst,0x4800|(rd<<8)|((at-((inst+4)&~3))/4));w(at,v);};
        mode.moveShape().forEach((v,i)=>h(p+2*i,v));
        for(const [i,[off,reg,value]] of [
            [12,2,ROM+0x500+shift+8*columns*rows],[16,4,ROM+0x500+shift+8*columns*rows],
            [20,5,ROM+0x500+shift+8*columns*rows],[24,1,0x03000100],[50,6,RAM]
        ].entries())l(p+off,reg,p+0x200+4*i,value);
        [0x2310,0x3410,0x3101,0x3710,0x9200,0x449b,0x9401,0x2904,0xd000,0xe73e]
            .forEach((v,i)=>h(p+0x1ac+2*i,v));
        for(const [off,rd,ops] of [
            [0x9c,5,[0x0080,0x0124,0x900e,0x5928,0x0084,0x59a5]],
            [0xc6,4,[0x0080,0x5905,0x4664,0x00a8,0x5184]],
            [0x104,5,[0x00a4,0x5928,0x0084,0x59a5,0x46a0]],
            [0x166,0,[0x4655,0x00ad,0x5944,0x00a5,0x59a8]],
        ]){
            l(p+off,rd,p+0x200,ROM+0x500+shift+8*columns*rows);
            ops.forEach((v,i)=>h(p+off+2*(i+1),v));
        }
        h(p+0x6c,0x4770);
        w(0xd4,ROM+p+0x3f+shift);
        if(redraw){
            const q=p+0x1c0;
            [0x9d17,0x4c00,0x2040,0x6025,0x1980,0x1c35,0x4c00,0x4f00,0x4e00,0x4681,
             0xcd01,0x4370,0x6821,0x6862,0x1838,0x3108,0x3208,0xf000,0xf800,0x3408,0x454d,0xd1f3,0xe7fe]
                .forEach((v,i)=>h(q+2*i,v));
            l(q+2,4,0x1040,0x03000100);
            l(q+12,4,0x1044,ROM+0x500+shift);
            l(q+14,7,0x1048,ROM+bank+shift);
            l(q+16,6,0x104c,stride);bl(q+34,0x200);
            w(0xd4,ROM+q+21+shift);
        }
    }
    return b;
}
function populateOrders(b,at,width,height){
    const xy=[],yx=[],revY=[];
    for(let y=0;y<height;y++)for(let x=0;x<width;x++)yx.push(y*width+x);
    for(let x=0;x<width;x++){
        for(let y=0;y<height;y++)xy.push(y*width+x);
        for(let y=height-1;y>=0;y--)revY.push(y*width+x);
    }
    [xy,yx,[...yx].reverse(),revY].flat().forEach((v,i)=>b.writeUInt32LE(v,at+i*4));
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
for(const shape of [
    {columns:2,rows:2,x:0,y:0,dx:4,dy:2,shift:0,atlas:true},
    {columns:3,rows:2,x:1,y:3,dx:2,dy:4,shift:0x40,atlas:true},
]){
    const b=fixture(shape),r=mode.collect(b),{shift,dx,dy}=shape,base=ROM+0x600+shift,stride=4+2*dx*dy;
    assert.equal(r.atlases.length,1);
    assert.equal(r.atlases[0].members,2);
    assert.deepEqual(r.images.map(x=>[x.base,x.columns,x.rows,x.colors.length]),[
        [base,dx,dy,dx*dy],[base+stride,dx,dy,dx*dy]]);
    assert.deepEqual(r.sites.get(ROM+0x20c+shift).owners.map(x=>x.tile),[0,1]);
    for(const [p,v,n] of [[0x16c,stride+4,4],[0x604,0x8001,2],[0x600+stride,1,2]]){
        const bad=Buffer.from(b);bad.writeUIntLE(v,p+shift,n);
        assert.equal(mode.collect(bad).atlases.length,0);
    }
}
for(const shift of [0,0x40]){
    const b=fixture({columns:2,rows:2,x:0,y:0,dx:4,dy:2,shift,atlas:true,indexed:true});
    const p=mode.collect(b);
    assert.equal(p.indexedConsumers.length,1);
    assert.deepEqual(p.sites.get(ROM+0x20c+shift).owners.map(o=>[!!o.update,o.tile]),[
        [false,0],[false,1],[true,0],[true,1]]);
    assert.equal(p.images.length,2,"update may not create a second resource region");
    assert.equal(p.sites.get(ROM+0xa54+shift).role,"indexedX");
    assert.equal(p.sites.get(ROM+0xa58+shift).role,"indexedY");
    for(const [at,n,word] of [[0xa50,2,0x00d3],[0xa5e,2,0xe000],[0xa94,4,ROM+0x508+shift],[0xa90,4,RAM+4]]){
        const bad=Buffer.from(b);bad.writeUIntLE(word,at+shift,n);
        assert.equal(mode.collect(bad).indexedConsumers.length,0);
        assert.equal(mode.collect(bad).grids.length,1,"other grid consumer unchanged");
    }
}
const clipped=mode.collect(fixture({columns:2,rows:2,x:0,y:149,dx:4,dy:2,shift:0,atlas:true,indexed:true}));
assert.equal(clipped.indexedConsumers.length,1,"coordinate projection can remain whereas the draw clips");
assert.equal(clipped.sites.get(ROM+0x20c).owners.some(o=>o.update),false);
for(const shape of [
    {columns:4,rows:4,x:0,y:0,dx:36,dy:36,shift:0,traversal:true},
    {columns:4,rows:4,x:1,y:3,dx:25,dy:30,shift:0x40,traversal:true},
    {columns:3,rows:2,x:1,y:3,dx:25,dy:41,shift:0x40,traversal:true},
]){
    const {columns,rows,shift}=shape,count=columns*rows,at=0x500+shift+8*count;
    const b=fixture(shape);
    assert.equal(mode.permutationTable(b,at,columns,rows),true);
    assert.equal(mode.permutationTable(b.subarray(0,at+16*count-1),at,columns,rows),false);
    assert.equal(mode.collect(b).traversals.length,columns===4&&rows===4?1:0);
    const bad=Buffer.from(b);
    // Wrong order in the fourth direction must invalidate the entire table.
    bad.writeUInt32LE(count,at+12*count+4);
    assert.equal(mode.permutationTable(bad,at,columns,rows),false);
    assert.equal(mode.collect(bad).traversals.length,0);
    const mutated=Buffer.from(b);
    mutated.writeUInt16LE(0xd1c6,0xc78+shift);
    assert.equal(mode.collect(mutated).traversals.length,0);
}
for(const shift of [0,0x40]){
    const b=fixture({...shapes[0],shift,traversal:true,move:true}),a=mode.collect(b);
    assert.equal(a.moveTraversals.length,1);
    const destinations=[...a.sites.values()].filter(x=>x.role==="moveDestination");
    assert.equal(destinations.length,4);
    for(const site of destinations){
        const g={direction:0,rw(){return this.direction;}};
        const emit=new Function("g","R",mode.expression(site,"R[15]=-1;"));
        for(const [direction,row,lane,answer] of [[4,1,2,6],[8,3,0,3]]){
            g.direction=direction;
            const run=off=>{
                const R=Array(16).fill(0);R[1]=row;R[6]=RAM;R[13]=0x03007e00;
                R[site.baseReg]=site.table;R[site.indexReg]=off;
                emit(g,R);return R;
            };
            const start=16*(direction+row);
            assert.equal(run(start+4*lane)[site.rd],answer);
            assert.equal(run(start+16)[15],-1);
            assert.equal(run(start+4*lane+1)[15],-1);
        }
    }
    // Changing the write-back consumer must not admit any special read at this site.
    const wrongStore=Buffer.from(b);
    wrongStore.writeUInt16LE(0x5185,0xe00+shift+0xc6+10);
    assert.equal(mode.collect(wrongStore).sites.has(ROM+0xe00+shift+0xc6+4),false);
    assert.deepEqual([...a.sites.values()].filter(x=>x.role==="moveTraversal").map(x=>x.lane),[0,1,2,3]);
    for(const [at,width,op] of [[0xfac+6,2,0x370f],[0xe40,2,0x683c],[0x1004,4,ROM+0x584+shift]]){
        const bad=Buffer.from(b);bad.writeUIntLE(op,at+shift,width);
        assert.equal(mode.collect(bad).traversals.length,1);
        assert.equal(mode.collect(bad).moveTraversals.length,0);
    }
}
for(const shift of [0,0x40]){
    const b=fixture({...shapes[0],dx:4,dy:2,shift,traversal:true,move:true,atlas:true,redraw:true}),r=mode.collect(b);
    assert.equal(r.redraws.length,1);
    assert.equal(r.images.length,2,"redraw may not add a new image");
    assert.equal(r.sites.get(ROM+0xfd8+shift).role,"redrawX");
    assert.equal(r.sites.get(ROM+0xfda+shift).role,"redrawY");
    for(const [at,val,n] of [[0xfd4,0xc501,2],[0xfe2,0xe000,2],[0x1044,ROM+0x508+shift,4]]){
        const bad=Buffer.from(b);bad.writeUIntLE(val,at+shift,n);
        assert.equal(mode.collect(bad).redraws.length,0);
        assert.equal(mode.collect(bad).traversals.length,1);
    }
}
if(process.argv[2])fs.writeFileSync(process.argv[2],fixture(
    process.argv[3]==="--redraw"?{...shapes[0],dx:4,dy:2,traversal:true,move:true,atlas:true,redraw:true}:
    ["--traversal","--move"].includes(process.argv[3])?
        {...shapes[0],traversal:true,move:process.argv[3]==="--move"}:
    ["--atlas","--indexed"].includes(process.argv[3])?
    {columns:2,rows:2,x:0,y:0,dx:4,dy:2,shift:0,atlas:true,indexed:process.argv[3]==="--indexed"}:shapes[0]));
console.log("PASS row-major coordinates at two layouts, exact consumer, loop bound and structural mutation");
