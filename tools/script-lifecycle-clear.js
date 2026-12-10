"use strict";
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;

// Inherit the native clear operation established before the map transfer.
// Afterwards, two distinct APPLY/WAIT pairs may obtain separate leases.
// None of these receipts owns the command after the second wait.
function discover(rom,{placement,walk,warp,state,previous,paired,worldPlans}={},isProtected){
    if(!placement||!walk||!warp||!state||previous?.kind!=="offline-structure-only"||
        !Array.isArray(worldPlans)||worldPlans.length>16||typeof isProtected!=="function")return null;
    const {base,end,runner,offset:placementAt,frontier:offset,half}=placement,{destination:d}=warp;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM),b=p=>rom.readUInt8(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((x,i)=>h(p+2*i)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,j)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|j<<8))return null;
        const a=((p+4)&~3)+4*(h(p)&255);
        return fit(a,4)?w(a):null;
    };
    const target=p=>base+4*b(p)<end?w(base+4*b(p)):0;
    if(![walk,warp,state].every(q=>q.base===base&&q.end===end&&q.runner===runner)||
        !d||walk.frontier!==placementAt||offset!==placementAt+14||state.frontier!==warp.offset||
        !fit(placementAt,17)||!fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||
        half!==state.half||half!==previous.readers?.half||!fit(half,22)||
        placement.owner!==walk.owner||placement.owner?.kind!==2||placement.owner.header!==d.header||
        placement.records?.length!==3||!placement.records.every((r,i)=>
            r.kind===["remove-lifecycle-live-object","set-lifecycle-template-position","set-lifecycle-template-type"][i]&&
            r.offset===placementAt+[0,3,10][i]&&
            r.opcode===b(r.offset)&&r.target===target(r.offset)))return null;
    const old=(state.records??[]).filter(q=>q.kind==="bit-clear");
    if(old.length!==1||!fit(old[0].offset,3)||old[0].offset<state.offset||old[0].offset+3>state.frontier||
        old[0].opcode!==b(old[0].offset)||old[0].opcode!==b(offset)||old[0].target!==target(offset)||
        old[0].target!==target(old[0].offset)||h(old[0].offset+1)!==h(offset+1)||
        old[0].operands?.[0]!==h(offset+1)||isProtected(offset,3)!==false)return null;
    const native=old[0].target-1,mask=bl(native+10);
    if(!eq(native,[0xb500])||bl(native+2)!==half||!eq(native+6,[0x0400,0x0c00])||
        !eq(native+14,[0x2000,0xbc02,0x4708])||
        !eq(mask,[0xb510,0x0400,0x0c04,0x1c20])||
        !eq(mask+12,[0x1c02,0x2a00,0xd006,0x2007,0x4020,0x2101,0x4081,0x7810,0x4388,0x7010,
            0x2000,0xbc10,0xbc02,0x4708]))return null;
    if([[base,end-base],[runner-16,136],[half,22],[native,20],[mask,40],[d.header,28],[d.layout,28]]
        .some(([p,n])=>over(offset,3,p,n)))return null;
    const clear={base,end,runner,offset,frontier:offset+3,half,targets:[native|1],
        records:[{offset,opcode:b(offset),target:native|1,kind:"bit-clear",params:[2],operands:[h(offset+1)]}]};
    const result={clear,walks:[]};
    const owner=walk.owner,last=walk.proof,player=previous.object,ad=previous.action?.dispatcher,task=previous.task;
    if(!fit(d.header,28)||!fit(owner.events,20)||w(d.header+4)!==owner.events||
        !last?.object||last.task!==task||last.owner!==owner||last.action?.dispatcher!==ad||!player||player.id!==255||
        last.object.mapGroup!==d.group||last.object.mapNumber!==d.number||
        last.object.arena!==player.arena||last.object.highResolver!==player.highResolver||
        last.object.resolver!==player.resolver||!Array.isArray(paired)||paired.length>8||
        !eq(ad,[0xb510,0x1c04])||!eq(ad+6,[0x7f20,0x0080,0x1880,0x2332,0x5eca,0x6800,0x0092,0x1812,0x6812,0x1c20])||
        !eq(bl(ad+26),[0x4710])||!(previous.wait?.continuation&1))return result;
    const bank=lit(ad+4,2);
    const maps=worldPlans.filter(p=>p?.headerBegin+28*d.index===d.header&&p.records?.[d.index]?.[1]===owner.events&&
        p.groups?.[d.group]+d.number===d.index&&p.events?.get&&p.objectRows?.get);
    const descriptor=maps.length===1?maps[0].events.get(owner.events):null,
        n=descriptor?.counts?.[0],objects=descriptor?.pointers?.[0];
    if(!fit(bank,4)||!Number.isInteger(n)||n<1||n>128||!fit(objects,n*24)||
        n!==b(owner.events)||objects!==w(owner.events+4))return result;
    const forbidden=[[base,end-base],[runner-16,136],[half,22],[placementAt,17],[native,20],[mask,40],
        [d.header,28],[d.layout,28],[owner.events,20],[objects,n*24],[ad,32],
        [last.movement.start,last.movement.end-last.movement.start],
        ...placement.records.map((q,i)=>[q.target-1,[36,86,40][i]])];
    let from=clear.frontier;
    for(let lane=0;lane<2;lane++){
        if(!fit(from,10)||isProtected(from,10)!==false)break;
        const id=h(from+1),wait=from+7,source=w(from+3);
        if((lane===0?id!==255:id<1||id>254||id===owner.id)||
            target(from)!==previous.apply?.handler||target(wait)!==previous.wait?.handler||
            h(wait+1)!==0||!fit(source,2))break;
        const owners=[];
        if(lane){
            for(let i=0;i<n;i++)if(b(objects+24*i)===id)owners.push(objects+24*i);
            if(owners.length!==1||maps[0].objectRows.get(owners[0])?.localId!==id)break;
        }
        const selector=b(source),all=lane===0?last.action.handlers:paired.flatMap(q=>(q?.streams??[])
            .filter(s=>s.task===task&&s.action?.dispatcher===ad)
            .flatMap(s=>s.action.handlers.filter(h=>h.kind==="counted-tail")));
        const candidates=all.filter(q=>q.action===selector),action=candidates[0],cell=bank+4*selector;
        if(!action||candidates.some(q=>["cell","row","init","tick","direction","directionLookup"].some(k=>q[k]!==action[k])||
            q.entries?.length!==3||q.entries.some((v,i)=>v!==action.entries[i]))||
            action.cell!==cell||!fit(cell,4)||w(cell)!==action.row||!fit(action.row,12)||
            !action.entries.every((v,i)=>(v&1)&&fit(v-1,2)&&v===w(action.row+4*i))||
            !fit(action.init,2)||!fit(action.tick,2))break;
        let count=1;
        if(lane===0)while(count<16&&fit(source+count,1)&&b(source+count)===selector)count++;
        if(count===16||selector===0xfe||!fit(source,count+1)||b(source+count)!==0xfe||
            isProtected(source,count+1)!==false||
            [...forbidden,[from,10],[cell,4],[action.row,12],...action.entries.map(x=>[x-1,2]),[action.init,2],[action.tick,2]]
                .some(([p,n])=>over(source,count+1,p,n)))break;
        const end=source+count+1,object=lane?{...last.object,id}:player,
            stream={kind:"offline-paired-movement-shape",base,end:clear.end,runner,apply:from,wait,
                owner:lane?{...owner,id,objectRow:owners[0]}:owner,object,task,
                movement:{start:source,end,count,bytes:Array(count).fill(selector).concat(0xfe),role:"bounded-paired-walk-then-terminal"},
                action:{dispatcher:ad,handlers:[action]}};
        const rec=(offset,kind,params,operands)=>({offset,opcode:b(offset),target:target(offset),kind,params,operands});
        result.walks.push({base,end:clear.end,runner,offset:from,frontier:wait+3,stream,
            records:[rec(from,"apply-lifecycle-followup",[2,4],[id,source]),rec(wait,"wait-lifecycle-followup",[2],[0])],
            targets:[...new Set([target(from),target(wait),previous.wait.continuation,...action.entries,action.init|1,
                action.tick|1,...(action.directionLookup?[action.directionLookup|1]:[])])]});
        forbidden.push([source,count+1],[from,10]);
        from=wait+3;
    }
    return result;
}
module.exports={discover};
