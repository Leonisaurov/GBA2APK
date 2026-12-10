"use strict";
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;

// Only the one-action face request shared by the three original checked
// choice roots. Keep the portrait, native operands and following stage raw.
function discover(rom,{choice,oak,prior,previous,world,directions}={},isProtected){
    const old=prior?.stream??prior;
    if(choice?.kind!=="offline-object-choice-proof"||oak?.kind!=="offline-map-movement-shape"||
        old?.kind!=="offline-paired-movement-shape"||previous?.kind!=="offline-structure-only"||
        !Array.isArray(world?.plans)||world.plans.length>4||typeof isProtected!=="function")return null;
    const {base,end,runner,header,group,number,events,rows,native,shared}=choice,
        offset=shared?.confirm,object=oak.object,task=previous.task,ad=previous.action?.dispatcher;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM),b=p=>rom.readUInt8(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((v,i)=>v===null||h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,value:w(at)}:null;
    };
    const target=p=>base+4*b(p)<end?w(base+4*b(p)):0;
    if(![oak,old].every(q=>q.base===base&&q.end===end&&q.runner===runner&&q.task===task&&q.action?.dispatcher===ad)||
        !native||!object||!task||object.id!==shared.confirmActor||object.id<1||object.id>254||
        object.mapSlot!==native.save||object.arena!==native.arena||object.mapGroup!==group||object.mapNumber!==number||
        previous.object?.resolver!==object.resolver||previous.object?.arena!==object.arena||
        !fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||
        !fit(header,28)||w(header+4)!==events||!fit(events,20)||!fit(offset,10)||
        shared.afterConfirmMovement!==offset+10||!fit(runner-16,136)||isProtected(offset,10)!==false||
        rows?.length!==3||new Set(rows.map(q=>q.localId)).size!==3||
        rows.some(q=>{
            const cmp=q.records?.[8],jump=q.records?.[9];
            return q.records?.length!==10||q.records[0].offset!==q.root||!fit(cmp?.offset,5)||!fit(jump?.offset,6)||
                cmp.kind!=="compare"||jump.kind!=="goto-if"||cmp.offset+5!==jump.offset||jump.offset+6!==q.frontier||
                cmp.opcode!==b(cmp.offset)||cmp.target!==target(cmp.offset)||cmp.operands?.[0]!==h(cmp.offset+1)||
                cmp.operands?.[1]!==h(cmp.offset+3)||jump.opcode!==b(jump.offset)||jump.target!==target(jump.offset)||
                jump.operands?.[0]!==1||b(jump.offset+1)!==1||jump.operands?.[1]!==offset||w(jump.offset+2)!==offset;
        }))return null;
    const maps=world.plans.filter(p=>Number.isInteger(p.groups?.[group])&&Number.isInteger(number)&&number>=0&&
        p.groups[group]+number<(p.groups[group+1]??p.records.length)&&p.headerBegin+28*(p.groups[group]+number)===header&&
        p.records?.[p.groups[group]+number]?.[1]===events&&p.objectRows?.get&&p.events?.get);
    if(maps.length!==1)return null;
    const plan=maps[0],descriptor=plan.events.get(events),n=descriptor?.counts?.[0],at=descriptor?.pointers?.[0];
    if(!Number.isInteger(n)||n!==native.objectCount||n<4||n>64||!fit(at,24*n)||n!==b(events)||at!==w(events+4))return null;
    const matches=[];
    for(let i=0;i<n;i++){const a=at+24*i;if(b(a)===object.id)matches.push(a);}
    if(matches.length!==1||matches[0]!==oak.owner?.objectRow||oak.owner?.events!==events||
        plan.objectRows.get(matches[0])?.localId!==object.id||
        rows.some(q=>q.row<at||q.row>=at+24*n||(q.row-at)%24!==0||b(q.row)!==q.localId||
            plan.objectRows.get(q.row)?.script!==q.root||w(q.row+16)!==q.root))return null;
    const wait=offset+7,source=w(offset+3),bank=lit(ad+4,2),
        cleanup=oak.action.handlers?.[0]?.entries?.[2],counted=old.action.handlers?.[0];
    if(target(offset)!==previous.apply?.handler||target(wait)!==previous.wait?.handler||
        h(offset+1)!==object.id||h(wait+1)!==0||!(previous.wait.continuation&1)||
        !fit(source,2)||b(source+1)!==0xfe||isProtected(source,2)!==false||
        !bank||(bank.value&3)||!eq(ad,[0xb510,0x1c04])||
        !eq(ad+6,[0x7f20,0x0080,0x1880,0x2332,0x5eca,0x6800,0x0092,0x1812,0x6812,0x1c20])||
        !eq(bl(ad+26),[0x4710])||counted?.kind!=="counted-tail"||!fit(counted.init,72)||
        !(cleanup&1)||cleanup!==counted.entries?.[2])return null;
    const action=b(source),cell=bank.value+4*action;
    if(action===0xfe||!fit(cell,8))return null;
    const row=w(cell),start=fit(row,8)?w(row)-1:-1,face=bl(start+4);
    if((row&3)||!fit(row,8)||over(cell,4,row,8)||w(row+4)!==cleanup||
        !eq(start,[0xb500])||!fit(start+2,2)||(h(start+2)&0xff00)!==0x2200||
        !eq(start+8,[0x2001,0xbc02,0x4708])||
        !eq(cleanup-1,[0x312c,0x7808,0x2240,0x4310,0x7008,0x2001,0x4770])||
        !eq(face,[0xb530,0x1c04,0x1c0d,0x0611,0x0e09])||!fit(bl(counted.init+28),2)||
        bl(face+10)!==bl(counted.init+28)||!eq(face+14,[0x1c20])||
        !eq(face+20,[0x7e20,0x0700,0x0f00])||
        !eq(face+30,[0x1c02,0x0612,0x0e12,0x1c20,0x1c29])||
        !eq(face+44,[0x1c2a,0x322c,0x7810,0x2140,0x4308,0x7010,0x2001,0x8668,0xbc30,0xbc01,0x4700]))return null;
    const direction=h(start+2)&255,lookup=bl(face+26),mapper=bl(face+16),sprite=bl(face+40),data=lit(lookup+4,1),
        typed=(directions?.directions??directions?.rows)?.get(data?.value),
        code=data?"R[0]=NativeSpriteAnimations.direction(g,R[0],"+data.value+");":null;
    if(direction<1||direction>4||lookup!==counted.directionLookup||
        !eq(lookup,[0x0600,0x0e00,0x4901,0x1840,0x7800,0x4770])||
        !Array.isArray(typed)||typed.length<4||typed.length>16||!fit(data?.value,typed.length)||
        typed.some((v,i)=>v!==b(data.value+i))||directions.sites?.get(lookup+8)!==code||
        !eq(mapper,[0xb500,0x2210,0x5e81,0x2312,0x5ec2])||!fit(bl(mapper+10),2)||!eq(mapper+14,[0xbc01,0x4700])||
        !eq(sprite,[0xb510,0x1c0c,0x0612,0x0e12,0x7840,0x06c0,0x2800,0xdb13,0x1c20,0x302a,0x7002])||
        !fit(bl(sprite+24),2))return null;
    const structural=[[base,end-base],[runner-16,136],[header,28],[events,20],[at,n*24],[ad,32],
        [offset,10],[cell,4],[row,8],[start,14],[face,66],[cleanup-1,14],[lookup,12],[data.at,4],[data.value,typed.length],
        [mapper,18],[sprite,28],[previous.apply.handler-1,58],[previous.wait.handler-1,64],
        ...rows.map(q=>[q.root,q.frontier-q.root]),...[old.movement,oak.movement].map(m=>[m.start,m.end-m.start])];
    if(structural.some(([a,n])=>over(source,2,a,n)))return null;
    const stream={...oak,apply:offset,wait,movement:{start:source,end:source+2,count:1,
        role:"bounded-map-walk-then-terminal",bytes:[action,0xfe]},action:{dispatcher:ad,
        handlers:[{kind:"face-direction",action,cell,row,entries:[start|1,cleanup],direction}]}};
    const record=(offset,kind,params,operands)=>({offset,opcode:b(offset),target:target(offset),kind,params,operands});
    return {base,end,runner,offset,frontier:offset+10,choice,stream,
        directionReader:{site:lookup+8,body:code,table:data.value},
        targets:[...new Set([target(offset),target(wait),previous.wait.continuation,start|1,cleanup,face|1,lookup|1])],
        records:[record(offset,"apply-starter-confirmation-face",[2,4],[object.id,source]),
            record(wait,"wait-starter-confirmation-face",[2],[0])]};
}

function emitGate(receipt,emitOwner){
    if(receipt?.choice?.kind!=="offline-object-choice-proof"||receipt.choice.rows?.length!==3||typeof emitOwner!=="function")return null;
    const renders=receipt.choice.rows.map(q=>emitOwner(receipt.choice,q));
    if(renders.some(r=>typeof r!=="function"))return null;
    return name=>{
        if(!/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(name))throw new TypeError("invalid starter confirmation owner");
        const arms=renders.map((r,i)=>r(name+"_arm"+i));
        return [...arms,"private static boolean "+name+"(Game g){return "+name+"_arm0(g)||"+name+"_arm1(g)||"+name+"_arm2(g);}"].join("\n");
    };
}
module.exports={discover,emitGate};
