"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs");
const {inspect}=require("../local-thumb-dispatch");
const dir=process.argv[2],ROM=0x08000000;
for(const [id,q,n,base,idx,row,left,right,input,scaled,poolReg,old,newReg,sel,tmp,field,seed] of [
    [0,0x288,6,0x03002400,5,4,6,7,0,0,1,2,1,0,1,8,4],
    [1,0x2e2,8,0x02006100,7,6,4,5,1,1,3,0,3,2,0,18,5]
]){
    const rom=Buffer.alloc(0x1000),w=(p,x)=>rom.writeUInt32LE(x>>>0,p),h=(p,x)=>rom.writeUInt16LE(x,p);
    const add=(x,y,d)=>0x1800|x<<6|y<<3|d,copy=(s,d)=>0x1c00|s<<3|d;
    const lit=(p,r,at,x)=>{const n=(at-((p+4)&~3))/4;assert.ok(Number.isInteger(n)&&n>=0&&n<256);h(p,0x4800|r<<8|n);w(at,x);};
    const cmp=q+42,p=cmp+12,next=p+4,slot=(next+3)&~3,pool=slot+4,table=pool+4,
        first=table+4*n,fall=first+0x1a0;
    w(0,0xea00007e);rom[0xb2]=0x96;
    w(0x200,0xe59fd004);w(0x204,0xe59fc004);w(0x208,0xe12fff1c);w(0x20c,0x03007000);w(0x210,ROM+q+1);
    h(q,0xb5f0);
    h(q+2,0x0600|input<<3|scaled);h(q+4,0x0e00|scaled<<3|idx);
    h(q+6,0x0080|idx<<3|scaled);h(q+8,add(idx,scaled,scaled));h(q+10,0x00c0|scaled<<3|scaled);
    lit(q+12,poolReg,slot,base);h(q+14,add(scaled,poolReg,row));
    h(q+16,copy(row,left));h(q+18,0x3000|left<<8|12);
    h(q+20,copy(row,right));h(q+22,0x3000|right<<8|14);
    h(q+24,0x2000|old<<8|field);h(q+26,0x5e00|old<<6|row<<3|sel);
    h(q+28,copy(poolReg,old));h(q+30,0x2800|sel<<8);h(q+32,0xd101);
    h(q+34,0x2000|sel<<8|seed);h(q+36,0x8000|field<<5|row<<3|sel);
    h(q+38,0x2000|newReg<<8|field);h(q+40,0x5e00|newReg<<6|row<<3|sel);
    h(cmp,0x2800|sel<<8|n-1);h(cmp+2,0xd900);h(cmp+4,0xe000|((fall-cmp-8)/2));
    h(p-6,0x0080|sel<<3|sel);lit(p-4,tmp,pool,ROM+table);
    h(p-2,add(tmp,sel,sel));h(p,0x6800|sel<<3|sel);h(p+2,0x4687|sel<<3);
    const targets=[];
    for(let i=0;i<n;i++){const t=first+i*4;targets.push(ROM+t);w(table+4*i,ROM+t);h(t,0x2344+i);h(t+2,0xe7fe);}
    h(fall,0x237f);h(fall+2,0xe7fe);
    assert.deepEqual(inspect(rom,p),{rd:sel,table:ROM+table,targets,fallback:ROM+fall,
        unprovedTransferEntry:true,effectiveReadOnMiss:true});
    for(const [at,val,word] of [
        [q+8,add(row,scaled,scaled)], [q+10,0x0080|scaled<<3|scaled],
        [q+12,rom.readUInt16LE(q+12)+1], [q+18,0x3000|left<<8|13],
        [q+26,0x5600|old<<6|row<<3|sel], [q+32,0xd100],
        [q+36,0x8000|(field+2)<<5|row<<3|sel], [q+38,0x2000|newReg<<8|field+2],
        [q+40,0x5e00|newReg<<6|idx<<3|sel], [cmp+2,0xda00],
        [slot,0x03008000,true], [slot,0x03007000,true], [slot,base+2,true],
        [pool,ROM+table+4,true], [table+4,targets[1]|1,true]
    ]){
        const bad=Buffer.from(rom);
        if(word)bad.writeUInt32LE(val>>>0,at);else bad.writeUInt16LE(val,at);
        assert.equal(inspect(bad,p),null,`layout ${id}: mutant at ${at.toString(16)}`);
    }
    fs.writeFileSync(`${dir}/separated-${id}.gba`,rom);
    fs.writeFileSync(`${dir}/separated-${id}.expect`,[base,input,sel,n,ROM+first,ROM+fall,ROM+table,field,seed].join(" ")+"\n");
}
console.log("PASS separated signed-row switch, two relocated layouts and 30 refusing mutations");
