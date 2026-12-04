"use strict";
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;

// Extend the lifecycle walk's original same-map actor: remove the live
// object, then update its persistent template position and movement type.
// The following script action and all template/sprite assets remain raw.
function discover(rom,{walk,warp,previous,worldPlans}={}){
    if(!walk||!warp||previous?.kind!=="offline-structure-only"||
        !Array.isArray(worldPlans)||worldPlans.length>16)return null;
    const {base,end,runner,offset:walkStart,frontier:offset,proof,records:earlier}=walk,{destination:d}=warp;
    const actor=proof?.object,owner=proof?.owner,task=proof?.task;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM),b=p=>rom.readUInt8(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((x,i)=>a[i]===null||h(p+2*i)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,value:w(at)}:null;
    };
    const target=p=>{const slot=base+4*b(p);return slot<end?w(slot):0;};
    if(![warp,proof].every(q=>q?.base===base&&q.end===end&&q.runner===runner)||
        !d||![d.index,d.header,d.layout,d.group,d.number].every(Number.isInteger)||
        !actor||actor.id!==owner?.id||owner.kind!==2||owner.header!==d.header||
        actor.mapGroup!==d.group||actor.mapNumber!==d.number||actor.id<1||actor.id>254||
        actor.resolver!==previous.object?.resolver||actor.arena!==previous.object?.arena||
        task!==previous.task||!fit(d.header,28)||!fit(owner.events,20)||!fit(owner.objectRow,24)||
        w(d.header+4)!==owner.events||b(owner.objectRow)!==actor.id||
        (base&3)||(end&3)||end-base<128||end-base>1024||!fit(base,end-base)||!fit(runner-16,136)||
        !fit(walkStart,24)||offset!==walkStart+10||
        proof.apply!==walkStart||proof.wait!==walkStart+7||earlier?.length!==2||
        !earlier.every((r,i)=>r.offset===walkStart+7*i&&r.opcode===b(r.offset)&&r.target===target(r.offset))||
        earlier[0].target!==previous.apply?.handler||earlier[1].target!==previous.wait?.handler||
        h(walkStart+1)!==actor.id||h(walkStart+8)!==0||
        !fit(proof.movement?.start,proof.movement?.end-proof.movement?.start)||
        w(walkStart+3)!==proof.movement.start)return null;
    const matching=worldPlans.filter(p=>p?.headerBegin+28*d.index===d.header&&
        p?.records?.[d.index]?.[0]===d.layout&&p.records[d.index][1]===owner.events&&
        p.groups?.[d.group]+d.number===d.index&&p.objectRows?.get(owner.objectRow)?.localId===actor.id&&p.layouts?.has(d.layout));
    if(matching.length!==1)return null;
    const layout=matching[0].layouts.get(d.layout),x=h(offset+6),y=h(offset+8),type=b(offset+13);
    if(h(offset+1)!==actor.id||h(offset+4)!==actor.id||h(offset+11)!==actor.id||
        !fit(d.layout,28)||layout.width!==w(d.layout)||layout.height!==w(d.layout+4)||
        x>=layout.width||y>=layout.height||x>127||y>127)return null;
    const from=[offset,offset+3,offset+10], [remove,setXY,setType]=from.map(p=>target(p)-1),
        half=previous.readers?.half,variable=bl(previous.apply.handler-1+12);
    if(!fit(half,22)||!fit(variable,28)||new Set([remove,setXY,setType]).size!==3)return null;
    const removeCall=bl(remove+26),pos=bl(setXY+74),mtype=bl(setType+28),
        slot=lit(remove+18,1),posSlot=lit(pos+14,0),mtypeSlot=lit(mtype+10,0),
        resolver=bl(removeCall+18),flagId=bl(removeCall+32),flagSet=bl(removeCall+40),deleteEntry=bl(removeCall+58),
        arena=lit(removeCall+54,1),flagArena=lit(flagId+6,1);
    if(![slot,posSlot,mtypeSlot].every(l=>l&&l.value===actor.mapSlot)||!arena||arena.value!==actor.arena||
        flagArena?.value!==actor.arena||bl(remove+2)!==half||bl(remove+10)!==variable||
        !eq(remove,[0xb500,null,null,0x0400,0x0c00,null,null,0x0600,0x0e00,null,0x680a,0x7951,0x7912,null,null,
            0x2000,0xbc02,0x4708])||
        !eq(removeCall,[0xb500,0xb081,0x0600,0x0e00,0x0609,0x0e09,0x0612,0x0e12,0x466b,
            null,null,0x0600,0x2800,0xd110,0x4668,0x7800,null,null,0x0400,0x0c00,
            null,null,0x4668,0x7801,0x00c8,0x1840,0x0080,null,0x1840,null,null,0xb001,0xbc01,0x4700])||
        !eq(resolver,[0xb510,0x1c1c,0x0600,0x0e00,0x0609,0x0e09,0x0612,0x0e12])||
        bl(resolver+16)!==actor.resolver||
        !eq(resolver+20,[0x7020,0x0600,0x0e00,0x2810,0xd001,0x2000,0xe000,0x2001,0xbc10,0xbc02,0x4708])||
        !eq(flagId,[0xb500,0x0600,0x0e00,null,0x00c2,0x1812,0x0092,0x1852,0x7a10,0x7a51,0x7a92])||
        !fit(bl(flagId+22),2)||!eq(flagId+26,[0x0400,0x0c00,0xbc02,0x4708])||
        !eq(flagSet,[0xb510,0x0400,0x0c04,0x1c20])||!fit(bl(flagSet+8),2)||
        !eq(flagSet+12,[0x1c02,0x2a00,0xd006,0x2007,0x4020,0x2101,0x4081,0x7810,0x4301,0x7011,
            0x2000,0xbc10,0xbc02,0x4708])||
        !eq(deleteEntry,[0xb500,0x7802,0x2102,0x4249,0x4011,0x7001])||
        !fit(bl(deleteEntry+12),2)||!eq(deleteEntry+16,[0xbc01,0x4700]))return null;
    if(![4,24,44].every(o=>bl(setXY+o)===half&&bl(setXY+o+8)===variable)||
        !eq(setXY,[0xb570,0x1c06,null,null,0x0400,0x0c00,null,null,0x1c05,0x042d,0x0c2d,0x1c30,
            null,null,0x0400,0x0c00,null,null,0x1c04,0x0424,0x0c24,0x1c30,null,null,0x0400,0x0c00,null,null,
            0x1c02,0x062d,0x0e2d,0x0424,0x1424,0x0412,0x1412,0x1c28,0x1c21,null,null,0x2000,0xbc70,0xbc02,0x4708])||
        !eq(pos,[0xb570,0x0600,0x0e05,0x0409,0x0c0c,0x0412,0x0c12,null,0x6800,0x2100,0x268e,0x0136,
            0x1983,0x7818,0x42a8,0xd105,0x809c,0x80da,0xe006])||
        !eq(pos+44,[0x3318,0x3101,0x293f,0xddf2,0xbc70,0xbc01,0x4700])||
        bl(setType+4)!==half||bl(setType+12)!==variable||
        !eq(setType,[0xb510,0x1c04,null,null,0x0400,0x0c00,null,null,0x68a2,0x7811,0x3201,0x60a2,
            0x0600,0x0e00,null,null,0x2000,0xbc10,0xbc02,0x4708])||
        !eq(mtype,[0xb530,0x0600,0x0e04,0x0609,0x0e09,null,0x6800,0x2300,0x258e,0x012d,
            0x1942,0x7810,0x42a0,0xd103,0x7251,0xe005])||
        !eq(mtype+36,[0x3218,0x3301,0x2b3f,0xddf4,0xbc30,0xbc01,0x4700]))return null;
    const spans=[[base,end-base],[runner-16,136],[d.header,28],[d.layout,28],[owner.events,20],[owner.objectRow,24],
        [proof.movement.start,proof.movement.end-proof.movement.start],[half,22],[variable,28],
        [remove,36],[setXY,86],[setType,40],[removeCall,68],[resolver,42],[deleteEntry,20],[pos,58],[mtype,50],
        [flagId,34],[flagSet,40],...[slot,posSlot,mtypeSlot,arena,flagArena].map(x=>[x.at,4])];
    if(spans.some(([p,n])=>over(offset,14,p,n)))return null;
    const kinds=["remove-lifecycle-live-object","set-lifecycle-template-position","set-lifecycle-template-type"],
        params=[[2],[2,2,2],[2,1]],operands=[[actor.id],[actor.id,x,y],[actor.id,type]];
    return {base,end,runner,offset,frontier:offset+14,owner,half,reader:{at:setType+18,reg:1,src:2},
        records:from.map((p,i)=>({offset:p,kind:kinds[i],opcode:b(p),target:target(p),params:params[i],operands:operands[i]})),
        targets:from.map(target)};
}
module.exports={discover};
