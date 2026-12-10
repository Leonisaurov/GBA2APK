"use strict";
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(a,n)=>(a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n);

// The preceding, independently proved dual-actor fork is the script owner.
// Certify the original door-start and scheduler-wait operations only. The
// adjacent movement pair is a witness, not commands, task data or tile grants.
function discover(rom,{fork,prior,movement=prior}={}){
    if(!fork||movement?.kind!=="offline-structure-only")return null;
    const {base,end,runner,frontier:offset,readers}=fork;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM),b=p=>rom.readUInt8(p-ROM);
    const eq=(p,ops)=>!(p&1)&&fit(p,ops.length*2)&&ops.every((x,i)=>x===null||h(p+i*2)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,j)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|j<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,value:w(at)}:null;
    };
    const target=p=>{const cell=base+4*b(p);return cell<end?w(cell):0;};
    if((base&3)||(end&3)||end-base<128||end-base>1024||!fit(base,end-base)||
        !fit(fork.offset,45)||offset!==fork.offset+22||!fit(runner-16,136)||
        !fit(readers?.half,22)||!fit(readers?.word,48)||
        fork.records?.length!==4||fork.children?.length!==2||
        !fork.records.every((r,i)=>r.offset===fork.offset+[0,5,11,16][i]&&r.opcode===b(r.offset)&&r.target===target(r.offset))||
        fork.children.some(c=>!fit(c.start,18)||c.applies?.length!==2))return null;
    const start=target(offset)-1,wait=target(offset+5)-1;
    if(!fit(start,86)||!fit(wait,14)||start===wait||over(start,86,wait,14))return null;
    const v=bl(start+12),sound=bl(start+58),play=bl(start+66),open=bl(start+74),yieldTag=lit(wait+2,1),y=yieldTag?.value-1;
    if(!eq(start,[0xb530,0x1c04,null,null,0x0400,0x0c00,null,null,0x1c05,0x042d,0x0c2d,0x1c20,
        null,null,0x0400,0x0c00,null,null,0x1c04,0x0424,0x3507,0x042d,0x0c2d,0x20e0,0x02c0,0x1824,0x0c24,0x1c28,0x1c21])||
        !eq(start+62,[0x0400,0x0c00,null,null,0x1c28,0x1c21,null,null,0x2000,0xbc30,0xbc02,0x4708])||
        bl(start+4)!==readers.half||bl(start+24)!==readers.half||bl(start+32)!==v||
        !eq(v,[0xb510,0x0400,0x0c04,0x1c20])||!fit(bl(v+8),2)||
        !eq(v+12,[0x2800,0xd001,0x8800,0xe000,0x1c20,0xbc10,0xbc02,0x4708])||
        !eq(wait,[0xb500])||bl(wait+4)!==runner-16||!eq(wait+8,[0x2001,0xbc02,0x4708])||
        !eq(runner-16,[0x2202,0x7042,0x6041,0x4770])||
        !eq(runner+12,[0xdc02,0x2800,0xd00e,0xe030,0x2802,0xd12e,0x6860,0x2800,0xd00d])||
        !eq(bl(runner+30),[0x4700])||!eq(runner+34,[0x0600,0x0e00,0x2801,0xd125,0x7060])||
        !eq(y,[0xb500])||!eq(y+6,[0x0600,0x2800,0xd001,0x2000,0xe000,0x2001,0xbc02,0x4708]))return null;
    const active=bl(y+2),running=lit(active+2,0),isTask=bl(active+4),data=lit(sound+6,0),
        soundEntry=bl(sound+10),lookup=bl(soundEntry+20),setup=bl(open+38),newTask=bl(setup+68),
        doorTile=bl(soundEntry+8),create=bl(newTask+34),arena=lit(isTask+6,4),
        createArena=lit(create+10,7),taskData=lit(newTask+48,2);
    if(!eq(active,[0xb500])||!eq(active+8,[0x0600,0x0e00,0xbc02,0x4708])||!fit(isTask,2)||
        !running||!(running.value&1)||!fit(running.value-1,44)||
        !data||(data.value&3)||!fit(data.value,12)||
        !eq(sound,[0xb500,0x1c03,0x1c0a,null,0x1c19])||
        !eq(sound+14,[0x0600,0x2800,0xd003,0x2012,0xe002])||
        !eq(sound+28,[0x20f1,0xbc02,0x4708])||
        !eq(soundEntry,[0xb510,0x1c04,0x1c08,0x1c11,null,null,0x1c01,0x0409,0x0c09,0x1c20])||
        !eq(soundEntry+24,[0x2800,0xd003,0x7880,0x0600,0x1600,0xe001,0x2001,0x4240,0xbc10,0xbc02,0x4708])||
        !eq(lookup,[0xb500,0x1c02,0x0409,0x0c09,0xe005,0x8810,0x4288,0xd101,0x1c10,0xe004,0x320c,0x6850,
            0x2800,0xd1f6,0x2000,0xbc02,0x4708])||
        !eq(play,[0xb500,0x0400,0x0c01])||
        !eq(open,[0xb530,0x1c04,0x1c0d,0x0420,0x1400,0x0429,0x1409])||
        !eq(open+18,[0x0600,0x0e00,null,null,0x0600,0x2800,0xd009])||
        lit(open+32,0)?.value!==data.value||!eq(open+34,[0x1c21,0x1c2a])||
        !eq(open+42,[0x0600,0x1600,0xe003])||!eq(open+52,[0x2001,0x4240,0xbc30,0xbc02,0x4708])||
        !eq(setup,[0xb570,0x1c04,0x1c0d,0x1c16,0x1c28,0x1c31])||bl(setup+12)!==doorTile||bl(setup+24)!==lookup||
        !eq(setup+60,[null,0x1c20,0x1c2a,0x1c33])||
        !eq(newTask,[0xb5f0,0x4647,0xb480,0x1c06,0x1c0d,0x1c17,0x4698])||
        lit(newTask+14,4)?.value!==running.value||bl(newTask+18)!==isTask||
        !arena||(arena.value&3)||!ram(arena.value,640)||createArena?.value!==arena.value||taskData?.value!==arena.value+8||
        !eq(isTask,[0xb510,0x1c03,0x2200])||
        !eq(isTask+8,[0x0090,0x1880,0x00c0,0x1901,0x7908,0x2801,0xd106,0x6808])||
        !eq(newTask+22,[0x0600,0x0e00,0x2801,0xd01a,0x1c20,0x2150])||
        !eq(newTask+38,[0x0600,0x0e00,0x0081,0x1809,0x00c9,null,0x1889,0x818f,0x4642,0x81ca,0x804d,
            0x0c2a,0x800a,0x80ce,0x0c32,0x808a])||
        !eq(create,[0xb5f0,0x1c02,0x0609,0x0e09,0x2600,null,0x00b0,0x1980,0x00c5,0x19ec,0x7920,0x2800,0xd112,
            0x6022,0x71e1]))return null;
    const mapActor=fork.children[0].applies[0].actor,coord=[h(offset+1),h(offset+3)],a=offset+6;
    if(coord.some(n=>n>255)||!Number.isInteger(mapActor)||mapActor<1||mapActor>254||
        target(a)!==movement.apply?.handler||target(a+7)!==movement.apply?.handler||
        target(a+14)!==movement.wait?.handler||h(a+1)!==mapActor||h(a+8)!==255||h(a+15)!==0)return null;
    const motions=[w(a+3),w(a+10)],spans=[[base,end-base],[runner-16,136],[readers.half,22],[readers.word,48],
        [start,86],[wait,14],[y,22],[v,28],[sound,34],[open,62],[setup,82],[newTask,70],[data.value,12],
        [active,16],[isTask,24],[create,30],[lookup,34],
        ...[yieldTag,running,data,lit(open+32,0),lit(newTask+14,4),arena,createArena,taskData].map(x=>[x.at,4]),[soundEntry,44],[running.value-1,44],
        [fork.offset,22],...fork.children.map(c=>[c.start,18])];
    if(motions[0]===motions[1]||spans.some(([p,n])=>over(offset,23,p,n))||
        motions.some(m=>!fit(m,2)||over(m,2,offset,23)||spans.some(([p,n])=>over(m,2,p,n))))return null;
    const rec=(p,kind,params,operands)=>({offset:p,opcode:b(p),target:target(p),kind,params,operands});
    return {base,end,runner,offset,frontier:a,records:[
        rec(offset,"animated-door-open",[2,2],coord),rec(offset+5,"animated-door-wait",[],[])],
        targets:[start|1,wait|1,y|1],door:{task:running.value,definitions:data.value},
        child:{start:a,wait:a+14,continuation:a+17,applies:[{address:a,actor:mapActor,motion:motions[0]},
            {address:a+7,actor:255,motion:motions[1]}]}};
}

// Nominate the mirrored close only behind the exact doorstep receipt and
// its original map witness. Actual publication waits for that walk's
// runtime command/resource admission. No door table or phase is exported.
function discoverClose(rom,{opening,walk,priorMap,readers}={}){
    if(!opening||!walk||priorMap?.kind!=="offline-map-movement-shape")return null;
    const {base,end,runner,offset,frontier:from}=walk,{child,door}=opening;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM),b=p=>rom.readUInt8(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,a.length*2)&&a.every((x,i)=>x===null||h(p+2*i)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,j)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|j<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,value:w(at)}:null;
    };
    const target=p=>{const cell=base+4*b(p);return cell<end?w(cell):0;};
    if(!child||!door||![opening,priorMap].every(q=>q.base===base&&q.end===end&&q.runner===runner)||
        !fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||
        !fit(opening.offset,29)||opening.offset+6!==offset||opening.frontier!==offset||
        child.start!==offset||child.wait!==offset+14||child.continuation!==from||from!==offset+17||
        !fit(readers?.half,22)||child.applies?.length!==2||walk.streams?.length!==2||walk.records?.length!==3||
        opening.records?.length!==2||opening.targets?.length!==3)return null;
    const [openRecord,waitRecord]=opening.records,[first,second,yielding]=walk.records;
    if(![openRecord,waitRecord,first,second,yielding].every((q,i)=>{
        const off=opening.offset+[0,5,6,13,20][i];
        return q.offset===off&&q.opcode===b(off)&&q.target===target(off);
    })||openRecord.kind!=="animated-door-open"||waitRecord.kind!=="animated-door-wait"||
        first.kind!=="apply-paired-movement"||second.kind!==first.kind||yielding.kind!=="wait-last-paired-movement"||
        h(yielding.offset+1)!==0||first.target!==second.target||
        opening.targets[0]!==openRecord.target||opening.targets[1]!==waitRecord.target)return null;
    const map=priorMap.object;
    if(!Number.isInteger(map?.id)||map.id<1||map.id>254||map.id!==priorMap.owner?.id||
        !walk.streams.every((m,i)=>{
            const q=child.applies[i],r=walk.records[i],actor=i===0?map.id:255;
            return q.address===r.offset&&q.actor===actor&&q.motion===w(q.address+3)&&h(q.address+1)===actor&&
                r.operands?.length===2&&r.operands[0]===actor&&r.operands[1]===q.motion&&
                fit(q.motion,m.movement?.end-q.motion)&&m.apply===q.address&&m.owner===priorMap.owner&&
                m.object?.id===actor&&m.movement?.start===q.motion&&m.task===priorMap.task&&
                (i!==0||["arena","mapSlot","mapNumber","mapGroup"].every(k=>m.object[k]===map[k]));
        }))return null;
    const start=target(from)-1,open=openRecord.target-1,wait=waitRecord.target-1;
    const coords=[h(from+1),h(from+3)],poll=lit(wait+2,1);
    if(!(target(from)&1)||start===open||b(from+5)!==waitRecord.opcode||target(from+5)!==waitRecord.target||
        coords.some((n,i)=>n>255||n!==openRecord.operands?.[i]||n!==h(opening.offset+1+2*i))||
        !(poll?.value&1)||poll.value!==opening.targets[2]||
        !eq(start,[0xb530,0x1c05,null,null,0x0400,0x0c00,null,null,0x1c04,0x0424,0x0c24,0x1c28,
            null,null,0x0400,0x0c00,null,null,0x1c01,0x0409,0x3407,0x0424,0x0c24,0x20e0,0x02c0,0x1809,0x0c09,0x1c20,
            null,null,0x2000,0xbc30,0xbc02,0x4708])||
        bl(start+4)!==readers.half||bl(start+24)!==readers.half||bl(open+4)!==readers.half||
        !fit(bl(open+12),28)||bl(start+12)!==bl(open+12)||bl(start+32)!==bl(open+12))return null;
    const closeBody=bl(start+56),openBody=bl(open+74),
        closeSetup=bl(closeBody+38),openSetup=bl(openBody+38),scheduler=bl(openSetup+68);
    const reverseA=lit(closeSetup+48,1),reverseB=lit(closeSetup+60,1),
        forwardA=lit(openSetup+48,1),forwardB=lit(openSetup+60,1),table=lit(closeBody+32,0);
    if(closeBody===openBody||closeSetup===openSetup||!table||table.value!==door.definitions||!fit(table.value,12)||
        !eq(closeBody,[0xb530,0x1c04,0x1c0d,0x0420,0x1400,0x0429,0x1409])||
        !eq(closeBody+18,[0x0600,0x0e00,null,null,0x0600,0x2800,0xd009])||
        !eq(closeBody+34,[0x1c21,0x1c2a,null,null,0x0600,0x1600,0xe003])||
        !eq(closeBody+52,[0x2001,0x4240,0xbc30,0xbc02,0x4708])||
        !fit(bl(openBody+14),2)||!fit(bl(openBody+22),2)||
        bl(closeBody+14)!==bl(openBody+14)||bl(closeBody+22)!==bl(openBody+22)||
        !eq(closeSetup,[0xb570,0x1c04,0x1c0d,0x1c16,0x1c28,0x1c31,null,null,0x1c01,0x0409,0x0c09,0x1c20,null,null,
            0x1c02,0x1c14,0x2a00,0xd102,0x2001,0x4240,0xe010,0x78d0,0x2800,0xd005,null,0x1c10,0xe004])||
        !eq(closeSetup+62,[0x1c20,0x1c2a,0x1c33,null,null,0x0600,0x1600,0xbc70,0xbc02,0x4708])||
        !fit(bl(openSetup+12),2)||!fit(bl(openSetup+24),2)||
        bl(closeSetup+12)!==bl(openSetup+12)||bl(closeSetup+24)!==bl(openSetup+24)||
        !fit(scheduler,22)||bl(closeSetup+68)!==scheduler||lit(scheduler+14,4)?.value!==door.task||
        [reverseA,reverseB,forwardA,forwardB].some(x=>!x||(x.value&3)||!fit(x.value,4))||
        new Set([reverseA.value,reverseB.value,forwardA.value,forwardB.value]).size!==4)return null;
    const spans=[[base,end-base],[runner-16,136],[readers.half,22],[open,86],[wait,14],[start,68],
        [openBody,62],[closeBody,62],[openSetup,82],[closeSetup,82],[scheduler,70],[table.value,12],
        ...walk.streams.map(m=>[m.movement.start,m.movement.end-m.movement.start]),
        ...[reverseA,reverseB,forwardA,forwardB].flatMap(x=>[[x.at,4],[x.value,4]])];
    if(spans.some(([p,n])=>over(from,6,p,n)))return null;
    return {base,end,runner,offset:from,frontier:from+6,records:[
        {offset:from,opcode:b(from),target:start|1,kind:"animated-door-close",params:[2,2],operands:coords},
        {...waitRecord,offset:from+5}],targets:[start|1,waitRecord.target,poll.value]};
}
module.exports={discover,discoverClose};
