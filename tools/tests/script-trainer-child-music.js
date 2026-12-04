"use strict";
const assert=require("node:assert/strict"),{proveMusic,source}=require("../script-trainer-child-music");
for(const z of [0,0x380]){
    const rom=Buffer.alloc(0x4000),R=0x08000000,A=x=>R+z+x,
      h=(p,...xs)=>xs.forEach((x,i)=>rom.writeUInt16LE(x,z+p+2*i)),
      w=(p,x)=>rom.writeUInt32LE(x>>>0,z+p),
      lit=(p,rd,at,val)=>{h(p,0x4800|rd<<8|(at-((p+4)&~3))>>2);w(at,val);},
      bl=(p,q)=>{const d=(q-p-4)>>1;h(p,0xf000|(d>>11&2047),0xf800|(d&2047));},
      b=(p,q)=>h(p,0xe000|((q-p-4)>>1&2047));
    const a=0x300,c=0x480,table=0x1000,bank=0x600,next=0x640,call=0x680,queue=0x700,
        opponent=0x02000570+z,modeRAM=opponent-2,ids=[7,13,19];
    h(a,0xb500);lit(a+2,0,a+56,opponent+8);
    h(a+4,0x7800,0x3802,0x0600,0x0e00,0x2801,0xd942);
    lit(a+16,0,a+68,modeRAM);h(a+18,0x8800,0x2801,0xd03e,0x2808,0xd03c);
    lit(a+28,0,a+60,opponent);h(a+30,0x8800);bl(a+32,c);
    h(a+36,0x0600,0x0e00,0x280d,0xd831,0x0080);
    lit(a+46,1,a+64,A(bank));h(a+48,0x1840,0x6800,0x4687);
    h(c,0x0400,0x0c00);lit(c+4,2,c+24,A(table));
    h(c+6,0x0081,0x1809,0x00c9,0x1889,0x7889,0x207f,0x4008,0x4770);
    w(bank,A(next));lit(next,0,next+4,621);b(next+2,call);bl(call,queue);
    h(call+4,0xbc01,0x4700);h(queue,0x4770);
    rom[z+table+40*ids[1]+2]=128;
    const dispatch={callback:A(a)+1,wrapper:A(0x800),cell:A(0x910),tableEnd:A(0x960),
        link:A(0x807),caller:A(0x990),cursor:A(0xa20)},req={dispatch,opponent,modeRAM,ids};
    const q=proveMusic(rom,req);
    assert.deepEqual(q.rows.map(r=>r.value),[0,128,0]);
    assert.equal(q.song,621);assert.equal(q.category.target,A(next));assert.equal(q.classByte.site,A(c+14));
    assert.equal(q.queue,A(queue)+1);
    assert.equal(proveMusic(rom,{...req,opponent:opponent+2}),null);
    for(const address of [...q.rows.map(x=>x.address),q.category.cell])
        assert.equal(proveMusic(rom,req,p=>p===address),null);
    assert.equal(proveMusic(rom,{...req,ids:[7,7,7]}),null);
    assert.equal(proveMusic(rom,{...req,ids:[]}).rows.length,0);
    const bad=Buffer.from(rom);bad[z+table+40*ids[1]+2]=129;
    assert.equal(proveMusic(bad,req),null);
    for(const [pos,v] of [[a+34,0xf000],[a+50,0x6801],[c+14,0x78c9],[call+4,0xbc02]]){
        const copy=Buffer.from(rom);copy.writeUInt16LE(v,z+pos);assert.equal(proveMusic(copy,req),null);
    }
    const java=source({...q,dispatch,kind:"trainer-child-encounter-music",absent:{ctx:0x03000e80+z}},"exactOwner(g)");
    assert.match(java,/exactOwner\(g\)/);
    assert.match(java,/readProvedCartByte\(r\[1\]\+2,128\)/);
    assert.match(java,/copyStackWordAvailable\(4\)/);
}
console.log("trainer encounter music: two relocated native tables and rejected wrong caller, layout, class and ownership");
