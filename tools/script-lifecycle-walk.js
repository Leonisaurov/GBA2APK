"use strict";
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(a,n)=>(a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n);

// Reuse the identical native APPLY/WAIT, direction-phase table and movement
// task already proved for a different map. Only the newly typed object row
// and one short, terminated direction stream are nominated here.
function discover(rom,{entry,warp,previous,priorMap,worldPlans}={},isProtected){
    if(!entry||!warp||previous?.kind!=="offline-structure-only"||
        priorMap?.kind!=="offline-map-movement-shape"||!Array.isArray(worldPlans)||
        worldPlans.length>16||typeof isProtected!=="function")return null;
    const {base,end,runner,offset:root,frontier:offset,owner:lifecycle}=entry,{destination:d}=warp;
    const prior=priorMap.object,player=previous.object,task=previous.task,ad=previous.action?.dispatcher;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM),b=p=>rom.readUInt8(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((x,i)=>h(p+2*i)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,value:w(at)}:null;
    };
    const target=p=>{const cell=base+4*b(p);return cell<end?w(cell):0;};
    if(![warp,priorMap].every(q=>q.base===base&&q.end===end&&q.runner===runner)||
        !d||![d.group,d.number,d.index,d.header].every(Number.isInteger)||
        d.group<0||d.group>255||d.number<0||d.number>255||d.index<0||
        !prior||!player||player.id!==255||!task||priorMap.task!==task||ad!==priorMap.action?.dispatcher||
        !(previous.wait?.continuation&1)||!fit(previous.wait.continuation-1,2)||
        prior.resolver!==player.resolver||prior.highResolver!==player.highResolver||prior.arena!==player.arena||
        prior.slots!==16||player.slots!==16||prior.stride!==36||player.stride!==36||
        lifecycle?.kind!==2||lifecycle.header!==d.header||lifecycle.root!==root||
        !fit(root,13)||offset!==root+3||!fit(d.header,28)||!fit(runner-16,136)||
        (base&3)||(end&3)||end-base<128||end-base>1024||!fit(base,end-base)||isProtected(offset,10)!==false||
        entry.records?.length!==2||entry.records[0].kind!=="lock"||entry.records[1].kind!=="save-replace-lifecycle-state"||
        !entry.records.every((r,i)=>r.offset===root+i&&r.opcode===b(r.offset)&&r.target===target(r.offset))||
        entry.records[1].operands?.[0]!==b(root+2))return null;
    const maps=worldPlans.filter(p=>p?.records?.[d.index]?.[0]===d.layout&&p.headerBegin+d.index*28===d.header&&
        p.groups?.[d.group]+d.number===d.index&&d.index<(p.groups[d.group+1]??p.records.length)&&
        p.events?.get&&p.objectRows?.get&&p.predicates?.get);
    if(maps.length!==1)return null;
    const p=maps[0],header=p.records[d.index],events=header[1],predicate=p.predicates.get(lifecycle.predicate),
        trigger=p.triggers?.get(lifecycle.trigger),descriptor=p.events.get(events);
    if(!fit(events,20)||w(d.header+4)!==events||!fit(lifecycle.trigger,5)||!fit(lifecycle.predicate,8)||
        trigger?.tag!==2||b(lifecycle.trigger)!==2||trigger.target!==lifecycle.list||trigger.target!==w(lifecycle.trigger+1)||
        predicate?.lhs!==lifecycle.variable||predicate?.rhs!==lifecycle.value||predicate?.target!==root||
        h(lifecycle.predicate)!==predicate.lhs||h(lifecycle.predicate+2)!==predicate.rhs||w(lifecycle.predicate+4)!==root||
        !descriptor||descriptor.counts?.[0]!==b(events)||descriptor.pointers?.[0]!==w(events+4))return null;
    const n=descriptor.counts[0],objects=descriptor.pointers[0],id=h(offset+1),q=offset+7,source=w(offset+3);
    if(n<1||n>128||id<1||id>254||h(q+1)!==0||
        target(offset)!==previous.apply?.handler||target(q)!==previous.wait?.handler||
        !fit(objects,n*24)||!fit(source,2))return null;
    const owners=[];
    for(let i=0;i<n;i++){const a=objects+24*i;if(b(a)===id)owners.push(a);}
    if(owners.length!==1||p.objectRows.get(owners[0])?.localId!==id)return null;
    const objectRow=owners[0],apply=previous.apply.handler-1,wait=previous.wait.handler-1,
        mapSlot=lit(apply+34,1),cellBank=lit(ad+4,2);
    if(!mapSlot||mapSlot.value!==prior.mapSlot||(mapSlot.value&3)||!ram(mapSlot.value,4)||
        !eq(apply+36,[0x680a,0x7951,0x7912])||!eq(ad,[0xb510,0x1c04])||
        !eq(ad+6,[0x7f20,0x0080,0x1880,0x2332,0x5eca,0x6800,0x0092,0x1812,0x6812,0x1c20])||
        !eq(bl(ad+26),[0x4710])||!cellBank||(cellBank.value&3))return null;
    const action=b(source),known=priorMap.action.handlers?.filter(x=>x.action===action);
    if(known?.length!==1)return null;
    const turn=known[0],cell=cellBank.value+4*action;
    if(turn.cell!==cell||!fit(cell,4)||w(cell)!==turn.row||!fit(turn.row,12)||
        turn.entries?.length!==3||!turn.entries.every((x,i)=>(x&1)&&fit(x-1,2)&&x===w(turn.row+4*i))||
        !Number.isInteger(turn.direction)||turn.direction<1||turn.direction>4||
        !eq(turn.entries[0]-1+6,[0x2200|turn.direction])||bl(turn.entries[0]-1+10)!==turn.init||
        bl(turn.entries[1]-1+4)!==turn.tick)return null;
    // The existing worker proof allows <=16 bytes. Same-direction runs
    // admit only already-owned phases; all other movement kinds stay raw.
    let length=1;
    while(length<16&&fit(source+length,1)&&b(source+length)===action)length++;
    if(action===0xfe||length===16||!fit(source,length+1)||b(source+length)!==0xfe||
        isProtected(source,length+1)!==false)return null;
    const spans=[[base,end-base],[runner-16,136],[root,13],[d.header,28],[events,20],[objects,24*n],
        [lifecycle.trigger,5],[lifecycle.predicate,8],[apply,58],[wait,64],[ad,32],
        [cell,4],[turn.row,12],[turn.entries[0]-1,32],[turn.entries[1]-1,30],[turn.entries[2]-1,14],
        [turn.init,24],[turn.tick,56],[mapSlot.at,4],[cellBank.at,4]];
    for(const row of [previous.movement,priorMap.movement]){
        if(!row||!fit(row.start,row.end-row.start))return null;
        spans.push([row.start,row.end-row.start]);
    }
    if(spans.some(([a,n])=>over(source,length+1,a,n)))return null;
    const movement={start:source,end:source+length+1,count:length,bytes:Array(length).fill(action).concat(0xfe),
        role:"bounded-map-walk-then-terminal"};
    const owner={...lifecycle,objectRow,events,id};
    const object={...prior,id,mapNumber:d.number,mapGroup:d.group};
    const proof={kind:"offline-map-movement-shape",base,end,runner,apply:offset,wait:q,owner,object,task,movement,
        action:{dispatcher:ad,handlers:[turn]}};
    const rec=(offset,kind,params,operands)=>({offset,opcode:b(offset),target:target(offset),kind,params,operands});
    return {base,end,runner,offset,frontier:offset+10,owner,proof,
        records:[rec(offset,"apply-lifecycle-movement",[2,4],[id,source]),rec(q,"wait-lifecycle-movement",[2],[0])],
        targets:[...new Set([target(offset),target(q),previous.wait.continuation,...turn.entries,turn.init|1,turn.tick|1])]};
}
module.exports={discover};
