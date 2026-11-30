"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),
      dir=process.argv[2],{find,findText}=require("../mono-glyph-lowering");
for(const [i,font] of [0x400,0x76c].entries()){
    const rom=Buffer.alloc(0x2000),w=(p,v)=>rom.writeUInt32LE(v>>>0,p);
    const base=0x08000000,painter=font+768;
    const branch=(p,to,link=false)=>w(p,(link?0xeb000000:0xea000000)|(((to-p-8)>>2)&0xffffff));
    branch(0,0x200);rom[0xb2]=0x96;
    w(0x200,0xe3a00000);w(0x204,0xe3a02041);branch(0x208,painter,true);
    w(0x20c,0xe3a00018);w(0x210,0xe3a0207f);branch(0x214,painter,true);
    branch(0x218,0x218);
    for(let c=1;c<96;c++)for(let r=0;r<8;r++)rom[font+c*8+r]=(c*57+r*139+i*213)^(c>>>r);
    let p=painter;
    const emit=(...a)=>a.forEach(v=>{w(p,v);p+=4;});
    emit(0xe92d00ff,0xe2800406,0xe2800008);
    if(i)emit(0xe1a00000,0xe1a00000);
    emit(0xe3a03000|(font&255),0xe3833c00|(font>>>8),0xe3833302);
    if(i)emit(0xe3833000); // extra equivalent ORR changes the reader position
    emit(0xe2422020,0xe0833182,0xe3a06008,0xe3a05008);
    const row=p;
    emit(0xe5d34000,0xe2833001,0xe3a07000,0xe1b040a4,0x23877c01,0xe1b040a4,
        0x23877001,0xe1c070b0,0xe2400002,0xe2555002,0x1afffff6,
        0xe28000f8,0xe2566001,0x1afffff0,0xe8bd00ff,0xe12fff1e);
    assert.deepEqual(find(rom).map(p=>[p.base,p.site]),[[base+font,base+row]]);
    for(const [at,v] of [[row-16,0xe242201f],[row-12,0xe0833102],[row-8,0xe3a06007],[row-4,0xe3a05006],
        [row+28,0xe1c170b0],[row+40,0x1afffff5],[row+52,0x1affffef],[painter,0xe92d00fe],[font,1]]){
        const corrupt=Buffer.from(rom);
        corrupt.writeUInt32LE(v>>>0,at);
        assert.deepEqual(find(corrupt),[],`fuente ${i}, mutación ${at.toString(16)}`);
    }
    fs.writeFileSync(dir+"/font-"+i+".gba",rom);
    // The oracle raster maps each column independently from its source bit.
    const expected=Buffer.alloc(9*240);
    for(const [glyph,x] of [[0x41-32,2],[0x7f-32,26]])for(let y=0;y<8;y++)
        for(let col=0;col<8;col++)expected[y*240+x+col]=(rom[font+glyph*8+y]>>>(7-col))&1;
    fs.writeFileSync(dir+"/font-"+i+".pixels",expected);
    fs.writeFileSync(dir+"/font-"+i+".base",font.toString(16)+"\n");
    // A counted message is a second independent way to exercise the painter.
    const printer=0x300,text=0x1c00;
    w(0x200,0xe3a00000);w(0x204,0xe3a02000);w(0x208,0xe3822c1c);
    w(0x20c,0xe3822302);w(0x210,0xe3a03002);branch(0x214,printer,true);
    w(printer,0xe92d401f);w(printer+4,0xe1a04002);w(printer+8,0xe5d42000);
    branch(printer+12,painter,true);
    [0xe2844001,0xe2800008,0xe2533001,0x1afffff9,0xe8bd401f,0xe12fff1e]
        .forEach((v,n)=>w(printer+16+4*n,v));
    rom.write("AZ",text,"ascii");
    assert.deepEqual(findText(rom,find(rom))[0].messages,[{start:base+text,line:"AZ"}]);
    for(const [at,v] of [[0x210,0xe3a03000],[printer+20,0xe2800009],[text,0x1000]]){
        const b=Buffer.from(rom);b.writeUInt32LE(v>>>0,at);
        assert.deepEqual(findText(b,find(b)),[]);
    }
    expected.fill(0);
    for(const [glyph,x] of [[0x41-32,2],[0x5a-32,10]])for(let y=0;y<8;y++)
        for(let col=0;col<8;col++)expected[y*240+x+col]=(rom[font+glyph*8+y]>>>(7-col))&1;
    fs.writeFileSync(dir+"/text-"+i+".gba",rom);
    fs.writeFileSync(dir+"/text-"+i+".pixels",expected);
    fs.writeFileSync(dir+"/text-"+i+".base",font.toString(16)+"\n");
}
