"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),{inspect}=require("../local-thumb-dispatch"),ROM=0x08000000;
const dir=process.argv[2];
for(const [id,fn,width,count] of [[0,0x240,16,5],[1,0x2b8,12,7]]){
    const b=Buffer.alloc(2048),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p),
        seq=(p,a)=>a.forEach((x,j)=>h(p+2*j,x));
    const move=fn+16,slot=fn+20,pool=slot+4,table=pool+4,case0=table+4*count,fallback=case0+4*count+4;
    const lit=(p,r,a)=>h(p,0x4800|(r<<8)|((a-((p+4)&~3))/4));
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+fn+1);
    lit(fn,3,slot);w(slot,-(1<<width));
    seq(fn+2,[0x18c0,0x0807|(width<<6),0x2a00|count-1,0xd800|((fallback-(fn+12))/2),
        0x0090,0,0x1840,0x6800,0x4687]);
    lit(fn+12,1,pool);w(pool,ROM+table);
    const targets=[];
    for(let i=0;i<count;i++){
        const a=case0+i*4;targets.push(ROM+a);w(table+4*i,ROM+a);seq(a,[0x2750+i,0xe7fe]);
    }
    seq(fallback,[0x277f,0xe7fe]);
    assert.deepEqual(inspect(b,move),{rd:0,table:ROM+table,targets,fallback:ROM+fallback});
    for(const m of [
        x=>x.writeUInt32LE(-(1<<(width+1))>>>0,slot),
        x=>x.writeUInt16LE(0x1800,fn+2),x=>x.writeUInt16LE(0x1007|(width<<6),fn+4),
        x=>x.writeUInt16LE(0xd900,fn+8),x=>x.writeUInt32LE(ROM+case0+1,table)
    ]){const x=Buffer.from(b);m(x);assert.equal(inspect(x,move),null);}
    fs.writeFileSync(`${dir}/thumb-mask-switch-${id}.gba`,b);
    fs.writeFileSync(`${dir}/thumb-mask-switch-${id}.expect`,[count,ROM+case0].join(" ")+"\n");
}
console.log("PASS two bounded Thumb switches with proven neighboring sign constants");
{
    const b=Buffer.alloc(2048),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p),
        seq=(p,a)=>a.forEach((x,j)=>h(p+2*j,x));
    const fn=0x360,count=6,root=0x03002604,field=root+31*8,p=fn+22,
        slot=fn+28,pool=fn+32,table=fn+36,first=table+count*4,fallback=first+4*count+4;
    const lit=(p,r,a)=>h(p,0x4800|(r<<8)|((a-((p+4)&~3))/4));
    w(0,0xea00007e);b[0xb2]=0x96;w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+fn+1);
    lit(fn,0,slot);w(slot,root);
    seq(fn+2,[0x211f,0x00c9,0x1840,0x7800,0x2800|count-1,0xd900,0xe000|((fallback-(fn+18))>>1),
        0x0080,0,0x1840,0x6800,0x4687]);
    lit(fn+18,1,pool);w(pool,ROM+table);
    const targets=[];
    for(let i=0;i<count;i++){const a=first+4*i;targets.push(ROM+a);w(table+i*4,ROM+a);seq(a,[0x2750+i,0xe7fe]);}
    seq(fallback,[0x277f,0xe7fe]);
    assert.deepEqual(inspect(b,p),{rd:0,table:ROM+table,targets,fallback:ROM+fallback});
    for(const m of [x=>x.writeUInt32LE(0x03007f80,slot),x=>x.writeUInt32LE(0x04000000,slot),
        x=>x.writeUInt16LE(0x00c8,fn+4),x=>x.writeUInt16LE(0x8800,fn+8)]){
        const x=Buffer.from(b);m(x);assert.equal(inspect(x,p),null);
    }
    fs.writeFileSync(dir+"/thumb-mask-switch-2.gba",b);
    fs.writeFileSync(dir+"/thumb-mask-switch-2.expect",[count,ROM+first,field].join(" ")+"\n");
}
console.log("PASS bounded Thumb switch with a validated shift-derived RAM byte and four rejecting mutations");
