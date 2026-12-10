"use strict";
const t=require("node:assert/strict"),{discover,prepare,sites,source}=require("../battle-bg-textbox-proof"),R=0x08000000;
function fixture(z,rooted=false){
    const rom=Buffer.alloc(0x3600),at=p=>p+z+R,B=(p,...v)=>v.forEach((x,i)=>rom.writeUInt8(x,p+z+i)),
        H=(p,...v)=>v.forEach((x,i)=>rom.writeUInt16LE(x,p+z+2*i)),W=(p,v)=>rom.writeUInt32LE(v,p+z),
        L=(p,q)=>{const d=(q-p-4)>>1;H(p,0xf000|(d>>11&2047),0xf800|(d&2047));},
        J=(p,q)=>H(p,0xe000|((q-p-4)>>1&2047)),
        lit=(p,j,q,v)=>{H(p,0x4800|j<<8|((q-((p+4)&~3))/4));W(q,v);};
    const full=0x200,staged=0x400,
        [shift,v,m,p,menuStage,exit]=rooted?[0x41c,0x438,0x448,0x460,0x4a0,0x4e0]:[0x500,0x520,0x550,0x580,0x5a0,0x600],

        vramRelay=0x640,palRelay=0x660,vramSwi=0x680,palSwi=0x6a0,palLoader=0x700,mapCopy=0x780,mapFlush=0x7a0,
        menu=0x7c0,terrain=0x7d0,copy=0x7e0,tiles=0x1200,palette=0x1300,map=0x1400;
    H(full,0xb500);lit(full+2,0,full+52,at(tiles));H(full+4,0x21c0,0x04c9);L(full+8,vramRelay);
    lit(full+12,1,full+56,at(map));H(full+14,0x2000,0x2200,0x2300);L(full+20,mapCopy);
    H(full+24,0x2000);L(full+26,mapFlush);lit(full+30,0,full+60,at(palette));H(full+32,0x2100,0x2240);
    L(full+36,palLoader);L(full+40,menu);L(full+44,terrain);H(full+48,0xbc01,0x4700);
    H(staged,0xb510,0x0600,0x0e00,0x2400,0x2806,0xd868,0x0080);lit(staged+14,1,staged+24,at(shift));
    H(staged+16,0x1840,0x6800,0x4687);
    for(const [i,q] of [[0,v],[1,m],[2,p],[6,menuStage]])W(shift+4*i,at(q));
    if(rooted)for(const [i,q] of [[3,0x470],[4,0x47e],[5,0x48c]]){W(shift+4*i,at(q));J(q,exit);}
    lit(v,0,v+12,at(tiles));H(v+2,0x21c0,0x04c9);L(v+6,vramRelay);J(v+10,exit);
    lit(m,1,m+20,at(map));H(m+2,0x2000,0x2200,0x2300);L(m+8,mapCopy);H(m+12,0x2000);L(m+14,mapFlush);J(m+18,exit);
    lit(p,0,p+12,at(palette));H(p+2,0x2100,0x2240);L(p+6,palLoader);J(p+10,exit);
    L(menuStage,menu);
    for(const [relay,swi,service] of [[vramRelay,vramSwi,0xdf12],[palRelay,palSwi,0xdf11]]){
        H(relay,0xb500);L(relay+2,swi);H(relay+6,0xbc01,0x4700);H(swi,service,0x4770);
    }
    H(palLoader,0xb570,0x1c0c,0x1c15,0x0424,0x0c24,0x042d);lit(palLoader+12,6,palLoader+56,0x02002800+z);
    H(palLoader+14,0x1c31);L(palLoader+16,palRelay);H(palLoader+20,0x0064);
    lit(palLoader+22,1,palLoader+60,0x02002000+z);H(palLoader+24,0x1861,0x0c6d,0x1c30,0x1c2a);L(palLoader+32,copy);
    lit(palLoader+36,0,palLoader+64,0x02002400+z);H(palLoader+38,0x1824,0x1c30,0x1c21,0x1c2a);L(palLoader+46,copy);
    H(palLoader+50,0xbc70,0xbc01,0x4700);H(copy,0xdf0b,0x4770);
    function encode(where,data){
        W(where,0x10|(data.length<<8));let dst=where+4;
        for(let i=0;i<data.length;i+=8)B(dst++,0),B(dst,...data.slice(i,i+8)),dst+=Math.min(8,data.length-i);
    }
    const pixels=Array.from({length:32},(_,i)=>i*8),colors=Array.from({length:32},(_,i)=>i|(i<<5)|(i<<10));
    encode(tiles,pixels);encode(palette,colors.flatMap(x=>[x&255,x>>>8]));
    const entry=exit+8,boot=0x840,outer=0xa20,relay=0xa80,init=0xb00,main=0x03002000+z;
    const scan={kind:"native-battle-scanline-descriptor",entry:at(entry)|1,main,link:at(entry+64)|1};
    const windows={kind:"native-battle-window-layout",entry:scan.entry,main,
        links:[[36,at(relay+24)|1],[40,at(outer+12)|1],[44,at(boot+204)|1],[60,scan.link]]};
    if(rooted){
        H(exit-2,0x2401,0x1c20,0xbc10,0xbc02,0x4708);
        H(entry,0xb510);L(entry+60,boot);
        H(boot,0xb530,0xb081,0x2000);H(boot+198,0x7008);L(boot+200,outer);L(boot+204,full);
        H(outer,0xb500,0x20c5);L(outer+8,relay);
        H(relay,0xb500,0x2000);L(relay+20,init);H(init,0x4770);
    }
    return {rom,at,B,H,W,J,L,entry,boot,outer,relay,scan,windows,full,staged,shift,v,m,p,exit,vramRelay,palRelay,vramSwi,palSwi,palLoader,copy,
        tiles,palette,map,pixels,colors,options:{full:at(full),staged:at(staged)}};
}
let denied=0;
for(const z of [0,0x400]){
    const f=fixture(z);
    for(const method of ["readUInt8","readUInt16LE","readUInt32LE"]){
        f.rom[method]=function(p){
            const n=method==="readUInt8"?1:method==="readUInt16LE"?2:4;
            t.ok(!(p<=f.map+z&&f.map+z<p+n),"do not touch existing tilemap data");
            return Buffer.prototype[method].call(this,p);
        };
    }
    const q=discover(f.rom,f.options);
    t.deepEqual(q.video.bytes,f.pixels);t.deepEqual(q.palette.words,f.colors);
    t.equal(q.video.end,0x06000020);t.equal(q.palette.end-q.palette.dest,64);
    t.equal(q.tilemap,f.at(f.map));t.equal(sites(q).size,2);
    t.match(source(q),/false,true,true,TILES/);t.match(source(q),/word\(g,16,/);
    for(const edit of [
        f=>f.H(f.full+34,0x2260),f=>f.W(f.shift,f.at(f.m)),f=>f.J(f.p+10,f.exit+2),
        f=>f.H(f.vramSwi,0xdf11),f=>f.H(f.palSwi,0xdf12),f=>f.H(f.copy,0xdf0c),
        f=>f.H(f.palLoader+38,0x1864),f=>f.W(f.tiles,(0x4020<<8)|0x10),
        f=>f.W(f.tiles,(33<<8)|0x10),f=>f.W(f.palette,(62<<8)|0x10),
        f=>f.B(f.palette+6,0x80),f=>f.B(f.tiles+4,0x60,0x80,0xf0,0,0xa0,0)]){
        const m=fixture(z);edit(m);t.equal(discover(m.rom,m.options),null,edit.toString());denied++;
    }
    t.equal(discover(f.rom,f.options,p=>p===f.at(f.palette)),null);denied++;
    const m=fixture(z);
    // A literal-only oversized declared length that would extend into
    // the separately owned tilemap is rejected before that bank is touched.
    m.W(m.palette,(65<<8)|0x10);
    t.equal(discover(m.rom,m.options),null);denied++;
}
console.log(`native battle textbox: two relocations, ${denied} denials; tilemap outside scope`);

let rootedDenials=0;
for(const z of [0,0x400]){
    const f=fixture(z,true);
    const q=prepare(f.rom,f);
    t.ok(q);
    t.deepEqual(q.origin,{boot:f.at(f.boot),entry:f.at(f.entry),windowCall:f.at(f.boot+200),fullCall:f.at(f.boot+204),
        stagedTransfer:f.at(f.staged+20),stagedEntryReachability:"unproved"});
    t.deepEqual(q.video.bytes,f.pixels);t.deepEqual(q.palette.words,f.colors);
    t.equal(q.tilemap,f.at(f.map));
    t.deepEqual(sites(q),sites(discover(f.rom,f.options)));
    t.equal(source(q),source(discover(f.rom,f.options)));
    for(const edit of [
        x=>x.windows.entry+=2,x=>x.windows.main+=4,x=>x.windows.links[2][1]+=2,
        x=>x.L(x.entry+60,x.outer),x=>x.L(x.boot+200,x.relay),x=>x.L(x.boot+204,x.staged),
        x=>x.H(x.entry-2,0x4700),x=>x.W(x.shift+16,x.at(x.p)),x=>x.H(x.staged+10,0xd867),
        x=>x.J(x.v+10,x.exit+2),
    ]){
        const bad=fixture(z,true);edit(bad);t.equal(prepare(bad.rom,bad),null,edit.toString());rootedDenials++;
    }
    t.equal(prepare(f.rom,f,p=>p===f.at(f.tiles)),null);rootedDenials++;
}
console.log(`rooted battle textbox nomination: two relocations, ${rootedDenials} denials; stage is not an executable grant`);
