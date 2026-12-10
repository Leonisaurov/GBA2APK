"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),ROM=0x08000000,out=process.argv[2],
    crt=require("../crt-resource-audit"),model=require("../vram-tile-uploads").vramTileUploads;
for(const [id,reset,p,dest,v,bankSrc,index,tr,temp,n,sourceOffset] of [
    [0,0x240,0x4a6,0x03002800,0x750,0xa00,0,1,3,96,32],
    [1,0x2b0,0x568,0x02001100,0x820,0xbf0,3,5,6,160,116],
]){
    const b=fs.readFileSync(`${out}/decimal-${id}.gba`),table=0x1260,all=[0x1400,0x1680],
        target=0x06001000+id*0x200,tail=p+60,producers=[p+28,p+40],filler=p+20,slot=0x02000800,
        next=tail+20,nextDst=target+0x140;
    const h=(q,v)=>b.writeUInt16LE(v,q),w=(q,v)=>b.writeUInt32LE(v>>>0,q),
        lit=(q,r,k,v)=>{h(q,0x4800|r<<8|((k-((q+4)&~3))>>2));w(k,v);},
        jump=(q,t)=>h(q,0xe000|(((t-q-4)>>1)&2047)),
        bl=(q,t)=>{const d=(t-q-4)>>1;h(q,0xf000|((d>>11)&2047));h(q+2,0xf800|(d&2047));};
    // Use a nearby literal pool for the table switch and each setup.
    const cell=(p+0x152)&~3;
    w(v+8,dest+56);
    // The base decimal fixture may have a Thumb setup prefix before p-2.
    // Enter the new selected-page initializer directly after the shared DMA.
    w(reset+0xb0,(ROM+p-2)|1);
    h(p-2,0x2000|index<<8);h(p,0x2802|index<<8);h(p+2,0xd900);jump(p+4,filler);
    lit(p+6,tr,cell,ROM+table);
    h(p+8,0x0080|index<<3|index);h(p+10,0x5800|index<<6|tr<<3|index);h(p+12,0x4687|index<<3);
    h(filler,0xe7fe);
    producers.forEach((q,i)=>{
        lit(q,temp,cell+4+8*i,slot);lit(q+2,1,cell+8+8*i,ROM+all[i]+sourceOffset);
        h(q+4,0x4682|temp<<3);jump(q+6,tail);w(table+4*i,ROM+q);
        for(let j=0;j<n;j++)b[all[i]+j]=(id+37*i+13*j)&255;
    });
    w(table+8,ROM+filler);
    h(tail,0x2200|(n>>2));h(tail+2,0x6001|temp<<3);h(tail+4,0x3900|(sourceOffset>>1));
    lit(tail+6,0,cell+20,target);h(tail+8,0x3900|(sourceOffset-(sourceOffset>>1)));h(tail+10,0x0092);
    bl(tail+12,v);jump(tail+16,next);
    h(next,0x4650|temp);h(next+2,0x2220);h(next+4,0x6801|temp<<3);
    lit(next+6,0,cell+24,nextDst);bl(next+8,v);h(next+12,0xe7fe);
    const banks=x=>crt.closedPlans(x,true).flatMap(g=>g.rows.flatMap(r=>r.bank?[r.bank]:[]));
    const inspect=x=>model(x,banks(x));
    const expected=all.map(s=>({link:(ROM+tail+16)|1,source:ROM+s,dst:target,n}));
    const reused=all.map(s=>({link:(ROM+next+12)|1,source:ROM+s+sourceOffset,dst:nextDst,n:32}));
    assert.deepEqual(inspect(b).plans[0]?.copies,[...expected,...reused]);
    for(const edit of [
        x=>x.writeUInt16LE(0x4648|temp,next),x=>x.writeUInt16LE(0x2221,next+2),
        x=>x.writeUInt16LE(0x6841|temp<<3,next+4),x=>x.writeUInt32LE(0x06010000,cell+24),
    ]){
        const bad=Buffer.from(b);edit(bad);assert.deepEqual(inspect(bad).plans[0]?.copies,expected);
    }
    for(const edit of [
        x=>x.writeUInt16LE(0xd800,p+2),x=>x.writeUInt16LE(0x6801,producers[0]+2),
        x=>x.writeUInt16LE(0x6000|temp<<3,tail+2),x=>x.writeUInt16LE(0x0091,tail+10),
        x=>x.writeUInt32LE(0x0600ffe0,cell+20),x=>x.writeUInt32LE(ROM+table+sourceOffset,cell+8),
        x=>x.writeUInt32LE(dest+60,v+8),x=>x.writeUInt32LE(0xa8b10778,bankSrc+72),
    ]){
        const bad=Buffer.from(b);edit(bad);assert.equal(inspect(bad).plans.length,0);
    }
    fs.writeFileSync(`${out}/selected-page-${id}.profile`,JSON.stringify({seeds:producers.map(q=>(ROM+q)|1),relocations:[]}));
    for(let i=0;i<2;i++){
        h(p-2,0x2000|index<<8|i);fs.writeFileSync(`${out}/selected-page-${id}-${i}.gba`,b);
        fs.writeFileSync(`${out}/selected-page-${id}-${i}.expect`,[ROM+next+12,target,ROM+all[i],n,id+37*i].concat(ROM+p-2,ROM+producers[i],
            nextDst,sourceOffset,slot,ROM+next).join(" ")+"\n");
        const attached=Buffer.from(b);attached.writeUInt32LE(ROM+bankSrc+56,v+8);
        fs.writeFileSync(`${out}/selected-page-${id}-${i}.ref`,attached);
    }
}
console.log("PASS two relocated tile-page switches and sixteen negative provenance witnesses");
