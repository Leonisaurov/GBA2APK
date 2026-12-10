"use strict";
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;

// Identify only a paired comparison/native conditional call frontier after
// a committed map-owned spawn. Child records are witnesses, not admitted
// bytes or movement resources. Native push/return behavior stays original.
function discover(rom,{spawn,movement}={}){
    if(!spawn||movement?.kind!=="offline-structure-only")return null;
    const {frontier:from,runner,base,end}=spawn,setup=spawn.records?.at(-1),id=spawn.owner?.id;
    const ok=(p,n)=>Number.isInteger(p)&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM),b=p=>rom.readUInt8(p-ROM);
    const eq=(p,a)=>!(p&1)&&ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return -1;
        const q=((p+4)&~3)+4*(h(p)&255);
        return ok(q,4)?w(q):-1;
    };
    const cell=o=>base+4*o;
    const target=o=>cell(o)<end?w(cell(o)):-1;
    if(!ok(from,22)||(base&3)||(end&3)||end-base<128||end-base>1024||!ok(base,end-base)||
        setup?.kind!=="spawn-map-object"||setup.offset+3!==from||!Number.isInteger(id)||id<1||id>254||
        !ok(setup.offset,3)||b(setup.offset)!==setup.opcode||h(setup.offset+1)!==id||
        target(setup.opcode)!==setup.target||spawn.predecessor!==movement.wait.address||
        !eq(runner+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20])||
        !eq(bl(runner+106),[0x4708]))return null;
    const compareOp=b(from),callOp=b(from+5),cmp=target(compareOp)-1,call=target(callOp)-1;
    if(compareOp===callOp||!ok(cmp,46)||!ok(call,54)||
        b(from+11)!==compareOp||b(from+16)!==callOp)return null;
    const idVar=h(from+1),left=h(from+3),right=h(from+14);
    if(idVar<0x4000||idVar>=0x8000||h(from+12)!==idVar||left===right||
        b(from+6)!==1||b(from+17)!==1)return null;
    const half=movement.readers?.half,word=movement.readers?.word,varPtr=bl(cmp+12),cmp16=bl(cmp+32);
    if(!eq(half,[0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770])||
        !eq(word,[0xb570,0x1c03,0x6898,0x7806,0x3001,0x6098,0x7805,0x1c42,0x609a,0x7844,0x1c51,
            0x6099,0x7850,0x3101,0x6099,0x0200,0x1900,0x0200,0x1940,0x0200,0x1980,0xbc70,0xbc02,0x4708])||
        !eq(cmp,[0xb530,0x1c04])||bl(cmp+4)!==half||!eq(cmp+8,[0x0400,0x0c00])||
        !eq(varPtr,[0xb570,0x0400,0x0c04,0x1c26])||lit(varPtr+8,0)!==0x3fff||
        !eq(varPtr+10,[0x4284,0xd804,0x2000])||!eq(varPtr+24,[0x0420,0x2800])||
        !eq(cmp+16,[0x8805,0x1c20])||bl(cmp+20)!==half||
        !eq(cmp+24,[0x1c01,0x0409,0x0c09,0x1c28])||!eq(cmp+36,[0x70a0,0x2000,0xbc30,0xbc02,0x4708])||
        !eq(cmp16,[0xb500,0x0400,0x0c00,0x0409,0x0c09,0x4288,0xd201,0x2000,0xe004,
            0x4288,0xd001,0x2002,0xe000,0x2001,0xbc02,0x4708]))return null;
    const table=lit(call+20,1),push=bl(call+42),append=bl(push+8);
    if(!eq(call,[0xb530,0x1c05,0x68a8,0x7804,0x3001,0x60a8,0x1c28])||
        bl(call+14)!==word||!eq(call+18,[0x1c02])||
        !eq(call+22,[0x0060,0x1900,0x78ab,0x18c0,0x1840,0x7800,0x2801,0xd103,0x1c28,0x1c11])||
        !eq(call+46,[0x2000,0xbc30,0xbc02,0x4708])||!ok(table,18)||
        ![1,0,0,0,1,0,0,0,1,1,1,0,0,1,1,1,0,1].every((v,i)=>b(table+i)===v)||
        !eq(push,[0xb530,0x1c04,0x1c0d,0x68a1])||!eq(push+12,[0x60a5,0xbc30,0xbc01,0x4700])||
        !eq(append,[0xb500,0x1c02,0x1c0b,0x7811,0x1c48,0x2813,0xdc09,0x0088,0x1c11,0x310c,0x1809,
            0x600b,0x7810,0x3001,0x7010,0x2000,0xe000,0x2001,0xbc02,0x4708]))return null;
    const child1=w(from+7),child2=w(from+18);
    if(over(child1,11,child2,11))return null;
    const protectedSpans=[[base,end-base],[from,22],[cmp,46],[call,54],[half,22],[word,48],[table,18],[push,20],[append,40]];
    const children=[];
    for(const start of [child1,child2]){
        if(!ok(start,11)||Math.abs(start-from)>0x4000||protectedSpans.some(([p,n])=>over(start,11,p,n))||
            target(b(start))!==movement.apply.handler||h(start+1)!==id||
            target(b(start+7))!==movement.wait.handler||h(start+8)!==0) return null;
        const motion=w(start+3),r=target(b(start+10))-1,pop=bl(r+2),peek=bl(pop+4);
        if(!ok(motion,2)||over(motion,2,child1,11)||over(motion,2,child2,11)||
            protectedSpans.some(([p,n])=>over(motion,2,p,n))||
            !eq(r,[0xb500])||!eq(r+6,[0x2000,0xbc02,0x4708])||
            !eq(pop,[0xb510,0x1c04])||!eq(pop+8,[0x60a0,0xbc10,0xbc01,0x4700])||
            !eq(peek,[0xb500,0x1c02,0x7810,0x2800,0xd008,0x3801,0x7010,0x7811,0x0089,
                0x1c10,0x300c,0x1840,0x6800,0xe000,0x2000,0xbc02,0x4708]))return null;
        children.push({start,wait:start+7,returnAt:start+10,motion,actor:id,returnTarget:r|1});
    }
    if(children[0].motion===children[1].motion)return null;
    const record=(offset,kind,params,operands)=>({offset,opcode:b(offset),target:target(b(offset)),kind,params,operands});
    return {offset:from,frontier:from+22,base,end,runner,children,readers:{half,word},table,
        branchReader:call+6,predicateReader:call+32,
        records:[record(from,"compare-spawn-route",[2,2],[idVar,left]),
            record(from+5,"call-if-spawn-route",[1,4],[1,child1]),
            record(from+11,"compare-spawn-route",[2,2],[idVar,right]),
            record(from+16,"call-if-spawn-route",[1,4],[1,child2])],
        targets:[cmp|1,call|1]};
}
module.exports={discover};
