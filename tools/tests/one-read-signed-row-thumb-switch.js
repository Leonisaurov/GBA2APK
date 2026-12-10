"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs");
const {inspect}=require("../local-thumb-dispatch");
const dir=process.argv[2],ROM=0x08000000;
for(const [id,q,n,base,idx,row,temp,scaled,baseReg,offReg,selector,tableReg,field,alias] of [
    [0,0x264,9,0x03002200,2,4,0,0,1,1,0,1,8,5],
    [1,0x2c2,7,0x02005100,3,6,1,1,0,0,2,1,18,2]
]){
    const rom=Buffer.alloc(0x1000),w=(p,x)=>rom.writeUInt32LE(x>>>0,p),h=(p,x)=>rom.writeUInt16LE(x,p);
    const add=(x,y,d)=>0x1800|x<<6|y<<3|d;
    const lit=(p,r,at,x)=>{const t=(at-((p+4)&~3))/4;assert.ok(Number.isInteger(t)&&t>=0&&t<256);h(p,0x4800|r<<8|t);w(at,x);};
    const cmp=q+20,p=cmp+12,slot=(p+7)&~3,pool=slot+4,table=pool+4,
        first=table+4*n,fall=first+0x180;
    w(0,0xea00007e);rom[0xb2]=0x96;
    w(0x200,0xe59fd004);w(0x204,0xe59fc004);w(0x208,0xe12fff1c);w(0x20c,0x03007000);w(0x210,ROM+q+1);
    h(q,0xb500|1<<row|1<<5);
    h(q+2,0x0600|temp);h(q+4,0x0e00|temp<<3|idx);
    h(q+6,0x0080|idx<<3|scaled);h(q+8,add(idx,scaled,scaled));h(q+10,0x00c0|scaled<<3|scaled);
    lit(q+12,baseReg,slot,base);h(q+14,add(scaled,baseReg,row));
    h(q+16,0x2000|offReg<<8|field);h(q+18,0x5e00|offReg<<6|row<<3|selector);
    h(cmp,0x2800|selector<<8|n-1);h(cmp+2,0xd900);h(cmp+4,0xe000|((fall-cmp-8)/2));
    h(p-6,0x0080|selector<<3|selector);lit(p-4,tableReg,pool,ROM+table);
    h(p-2,add(tableReg,selector,selector));h(p,0x6800|selector<<3|selector);h(p+2,0x4687|selector<<3);
    const targets=[];
    for(let i=0;i<n;i++){const addr=first+4*i,t=i===alias?fall:addr;targets.push(ROM+t);w(table+4*i,ROM+t);h(addr,0x2344+i);h(addr+2,0xe7fe);}
    h(fall,0x237f);h(fall+2,0xe7fe);
    assert.deepEqual(inspect(rom,p),{rd:selector,table:ROM+table,targets,fallback:ROM+fall,
        unprovedTransferEntry:true,effectiveReadOnMiss:true});
    for(const [at,val,word] of [
        [q,0xb500|1<<((row+1)&7)], [q+2,0x05c0|temp], [q+4,0x0dc0|temp<<3|idx],
        [q+8,add(7,scaled,scaled)], [q+10,0x0080|scaled<<3|scaled],
        [q+12,rom.readUInt16LE(q+12)+1], [q+14,add(scaled,baseReg,0)],
        [q+16,0x2000|offReg<<8|field+1], [q+18,0x5600|offReg<<6|row<<3|selector],
        [cmp+2,0xda00], [p+2,0x4700|selector<<3],
        [slot,0x03008000,true], [slot,0x03007000,true], [slot,base+2,true],
        [pool,ROM+table+4,true], [table+4,targets[1]|1,true]
    ]){
        const bad=Buffer.from(rom);
        if(word)bad.writeUInt32LE(val>>>0,at);else bad.writeUInt16LE(val,at);
        assert.equal(inspect(bad,p),null,`layout ${id}: mutant at ${at.toString(16)}`);
    }
    fs.writeFileSync(`${dir}/one-read-${id}.gba`,rom);
    fs.writeFileSync(`${dir}/one-read-${id}.expect`,[base,selector,n,ROM+first,ROM+fall,ROM+table,field,alias].join(" ")+"\n");
}
console.log("PASS two relocated one-read signed-row switches and 32 refusing mutations");
