"use strict";
const ROM=0x08000000, overlap=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(p,n)=>(p>=0x02000000&&p<=0x02040000-n)||(p>=0x03000000&&p<=0x03008000-n);

// Re-admit the same timed native yield, at the exact continuation of an
// independently matched spawn fork. Never guess where the next command ends.
function discover(rom,{fork,spawn}={}){
    if(!fork||!spawn||fork.base!==spawn.base||fork.end!==spawn.end||fork.runner!==spawn.runner)return null;
    const {base,end,runner,frontier:offset,readers}=fork,half=readers?.half;
    const ok=(p,n)=>Number.isInteger(p)&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM),b=p=>rom.readUInt8(p-ROM);
    const eq=(p,a)=>!(p&1)&&ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return ok(at,4)?{at,v:w(at)}:null;
    };
    const old=spawn.records?.[0];
    if(old?.kind!=="wait-frames"||!ok(old.offset,3)||old.offset>=fork.offset||
        fork.offset!==spawn.frontier||offset!==fork.offset+22||!ok(fork.offset,25)||
        fork.records?.length!==4||fork.children?.length!==2||
        (base&3)||(end&3)||end-base<128||end-base>1024||!ok(base,end-base)||
        old.opcode!==b(old.offset)||old.opcode!==b(offset)||base+4*old.opcode>=end||
        old.target!==w(base+4*old.opcode)||!(old.target&1))return null;
    if(!fork.records.every((r,i)=>r.offset===fork.offset+[0,5,11,16][i]&&
        r.opcode===b(r.offset)&&base+4*r.opcode<end&&r.target===w(base+4*r.opcode))||
        fork.children.some(c=>!ok(c.start,11)||!ok(c.motion,1)||overlap(offset,3,c.start,11)))return null;
    const a=old.target-1,timer=lit(a+8,1),resume=lit(a+12,1),tick=resume?.v-1,tickTimer=lit(tick+2,1);
    if(!eq(runner-16,[0x2202,0x7042,0x6041,0x4770])||
        !eq(runner+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20])||
        !eq(bl(runner+106),[0x4708])||
        !eq(half,[0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770])||
        !eq(a,[0xb510,0x1c04])||bl(a+4)!==half||!timer||(timer.v&1)||!ram(timer.v,2)||
        !eq(a+10,[0x8008])||!eq(a+14,[0x1c20])||bl(a+16)!==runner-16||
        !eq(a+20,[0x2001,0xbc10,0xbc02,0x4708])||!(resume?.v&1)||!spawn.targets?.includes(resume.v)||
        tickTimer?.v!==timer.v||!eq(tick,[0xb500])||
        !eq(tick+4,[0x8808,0x3801,0x8008,0x0400,0x2800,0xd003,0x2000,0xe002])||
        !eq(tick+24,[0x2001,0xbc02,0x4708]))return null;
    if([[base,end-base],[runner-16,136],[a,28],[tick,30],[half,22],[timer.at,4],[resume.at,4],[tickTimer.at,4]]
        .some(([p,n])=>overlap(offset,3,p,n)))return null;
    return {offset,frontier:offset+3,base,end,runner,half,
        records:[{offset,opcode:old.opcode,target:old.target,kind:"wait-frames",params:[2],operands:[h(offset+1)]}],
        targets:[old.target,resume.v]};
}
// Continue only into another command using the same fully proved
// timed native handler; the compact CALLSTD push returns to this byte.
function afterCompact(rom,{compact,wait}={}){
    if(!compact||!wait||wait.records?.length!==1||compact.parent!==wait.frontier||
        compact.base!==wait.base||compact.end!==wait.end||compact.runner!==wait.runner||
        compact.continuation!==compact.parent+8)return null;
    const old=wait.records[0],offset=compact.continuation,off=offset-ROM;
    if(old.kind!=="wait-frames"||!Number.isInteger(off)||off<0xc0||off+3>rom.length||
        rom.readUInt8(off)!==old.opcode||
        [[compact.child,8],[compact.cart,4],[compact.source,1],[wait.base,wait.end-wait.base]]
            .some(([p,n])=>overlap(offset,3,p,n)))return null;
    return {offset,opcode:old.opcode,target:old.target,kind:old.kind,params:[2],
        operands:[rom.readUInt16LE(off+1)]};
}
module.exports={discover,afterCompact};
