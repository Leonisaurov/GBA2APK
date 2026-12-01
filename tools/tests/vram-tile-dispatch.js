"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),ROM=0x08000000,out=process.argv[2],
    crt=require("../crt-resource-audit"),model=require("../vram-tile-uploads").vramTileUploads;
for(const count of [18,31]){
    const b=Buffer.alloc(0x8000);
    fs.readFileSync(`${out}/decimal-0.gba`).copy(b);
    const p=0x2500,table=0x2b00,cell=0x27a0,tail=0x2640,v=0x750,slot=0x02000900,
        firstDst=0x06002000,next=tail+20,nextDst=0x06002500,src=0x3300,n=96,off=36,base=0x03002800;
    const h=(q,v)=>b.writeUInt16LE(v,q),w=(q,v)=>b.writeUInt32LE(v>>>0,q),
        lit=(q,r,k,v)=>{h(q,0x4800|r<<8|((k-((q+4)&~3))>>2));w(k,v);},
        jump=(q,t)=>h(q,0xe000|(((t-q-4)>>1)&2047)),
        bl=(q,t)=>{const d=(t-q-4)>>1;h(q,0xf000|((d>>11)&2047));h(q+2,0xf800|(d&2047));};
    w(0x2f0,ROM+p-1);w(v+8,base+56);
    h(p-2,0x2000);h(p,0x2800|count);h(p+2,0xd900);jump(p+4,p+16);
    lit(p+6,2,cell,ROM+table);h(p+8,0x0080);h(p+10,0x5810);h(p+12,0x4687);h(p+16,0xe7fe);
    const producers=[];
    for(let i=0;i<count;i++){
        const row=p+24+8*i,a=src+i*128;
        producers.push(row);
        lit(row,3,cell+4+8*i,slot);lit(row+2,1,cell+8+8*i,ROM+a+off);
        h(row+4,0x469a);jump(row+6,tail);w(table+4*i,ROM+row);
        for(let j=0;j<n;j++)b[a+j]=(37*i+13*j)&255;
    }
    w(table+4*count,ROM+p+16);
    h(tail,0x2218);h(tail+2,0x6019);h(tail+4,0x3910);
    const destPool=cell+8*count+4;
    lit(tail+6,0,destPool,firstDst);h(tail+8,0x3914);h(tail+10,0x0092);
    bl(tail+12,v);jump(tail+16,next);
    const groups=count===18?1:4;
    for(let i=0;i<groups;i++){
        const q=next+i*12;
        h(q,0x4653);h(q+2,0x2220);h(q+4,0x6819);
        lit(q+6,0,destPool+4+4*i,nextDst+i*32);bl(q+8,v);
    }
    h(next+groups*12,0xe7fe);
    const bank=x=>crt.closedPlans(x,true).flatMap(g=>g.rows.flatMap(r=>r.bank?[r.bank]:[]));
    const inspect=x=>model(x,bank(x));
    const rows=inspect(b).dispatches[0];
    assert.equal(rows.length,count===18?36:124);
    const admitted=rows.reduce((m,r)=>m.set(r.link,(m.get(r.link)??0)+1),new Map());
    assert.equal(admitted.size,count===18?2:4);
    assert.ok([...admitted.values()].every(n=>n===count),"no partial group at the representation limit");
    const bad=Buffer.from(b);bad.writeUInt32LE(ROM+table+off,cell+8);
    assert.equal(inspect(bad).dispatches.length,0,"overlap invalidates the selected source group");
    const badRoute=Buffer.from(b);badRoute.writeUInt16LE(0x6849,next+4);
    assert.equal(inspect(badRoute).dispatches[0].length,count===18?18:124,"incorrect RAM member is not inferred");
    if(count!==18){fs.writeFileSync(`${out}/wide-limit.gba`,b);continue;}
    fs.writeFileSync(`${out}/wide.profile`,JSON.stringify({seeds:producers.map(q=>(ROM+q)|1),relocations:[]}));
    for(const i of [0,count-1]){
        const a=src+i*128;
        fs.writeFileSync(`${out}/wide-${i}.gba`,b);
        fs.writeFileSync(`${out}/wide-${i}.expect`,[ROM+next+12,firstDst,ROM+a,n,37*i,ROM+p-2,ROM+producers[i],
            nextDst,off,slot,ROM+next].join(" ")+"\n");
        const attached=Buffer.from(b);attached.writeUInt32LE(ROM+0xa00+56,v+8);
        fs.writeFileSync(`${out}/wide-${i}.ref`,attached);
    }
}
console.log("PASS 36 valid rows; 124 of 155 retained in whole groups; incorrect pointer routes rejected");
