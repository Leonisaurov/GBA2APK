"use strict";
const movement=require("./script-object-movement-proof"),
    worker=require("./script-movement-read"),R=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;

// Structural-only third pair, strictly after the retained compact CLOSE.
// Nothing here publishes interpreter commands or nominates trainer code.
function discover(rom,{compact,worldPlans}={},isProtected=()=>false){
    const m=compact?.motion,t=m?.trigger,rel=t?.release,choice=rel?.dialogue?.reward?.give?.choice,
        {base,end,runner}=compact??{},id=choice?.shared?.confirmActor,apply=compact?.frontier,wait=apply+7;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=R+0xc0&&p<=R+rom.length-n;
    const b=p=>rom.readUInt8(p-R),h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R);
    const target=p=>fit(p,1)&&base+4*b(p)<end?w(base+4*b(p)):0;
    const lit=(p,i)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|i<<8))return -1;
        const cell=((p+4)&~3)+4*(h(p)&255);return fit(cell,4)?w(cell):-1;
    };
    if(compact?.kind!=="rival-battle-compact-owner"||m?.kind!=="rival-battle-initial-motion"||
        t?.kind!=="rival-battle-coordinate-trigger"||choice?.kind!=="offline-object-choice-proof"||
        compact.offset!==m.frontier||compact.offset!==t.common+26||apply!==t.common+35||
        compact.close?.kind!=="close-message"||compact.close!==compact.records?.[2]||
        compact.close.offset!==apply-1||!fit(apply-1,11)||compact.close.opcode!==b(apply-1)||
        !fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||
        compact.close.target!==target(apply-1)||
        ![m,t,choice].every(x=>x.base===base&&x.end===end&&x.runner===runner)||
        !["header","events","group","number"].every(k=>choice[k]===t[k])||
        !Number.isInteger(id)||id<1||id>254||id===rel.dialogue.approach?.id||
        m.streams?.length!==2||m.records?.length!==4||
        typeof isProtected!=="function"||!Array.isArray(worldPlans)||worldPlans.length>16||
        isProtected(apply,10)!==false)return null;
    const [peer,player]=m.streams,ad=peer?.action?.dispatcher;
    if(!Number.isInteger(ad)||player?.action?.dispatcher!==ad||!peer?.task||!player?.task||
        peer.apply?.handler!==target(apply)||player.apply?.handler!==target(apply)||
        peer.wait?.handler!==target(wait)||player.wait?.handler!==target(wait)||
        peer.object?.mapNumber!==t.number||peer.object?.mapGroup!==t.group||
        peer.object?.mapSlot!==choice.native?.save||peer.object?.arena!==choice.native?.arena||
        player.object?.id!==255||peer.object?.id!==rel.dialogue.approach.id||
        h(apply+1)!==id||h(wait+1)!==0)return null;
    const mapSlot=lit(target(apply)-1+34,1);
    if(mapSlot!==peer.object.mapSlot||mapSlot<0x03000000||mapSlot>0x03007ffc||(mapSlot&3)||
        !fit(t.header,28)||w(t.header+4)!==t.events||!fit(t.events,20))return null;
    const maps=worldPlans.filter(p=>{
        if(!Array.isArray(p?.groups)||!Array.isArray(p.records)||!Number.isInteger(p.groups[t.group])||
            !Number.isInteger(t.number)||t.number<0)return false;
        const i=p.groups[t.group]+t.number;
        return i<(p.groups[t.group+1]??p.records.length)&&p.headerBegin+28*i===t.header&&p.records[i]?.[1]===t.events;
    });
    if(maps.length!==1)return null;
    const map=maps[0],event=map.events?.get(t.events),objects=event?.pointers?.[0],count=event?.counts?.[0];
    if(!Number.isInteger(count)||count<1||count>64||count!==b(t.events)||objects!==w(t.events+4)||
        !fit(objects,24*count))return null;
    const rows=Array.from({length:count},(_,i)=>objects+24*i).filter(p=>b(p)===id);
    const objectRow=rows[0],objectInfo=map.objectRows?.get(objectRow);
    if(rows.length!==1||objectInfo?.localId!==id||objectInfo.script!==w(objectRow+16))return null;
    const p=movement.prove(rom,{apply,wait,base,end,runner,actionDispatch:ad},isProtected);
    if(!p||p.object.id!==id||p.movement.role!=="single-facing-action-then-terminal"||
        !["arena","resolver","highResolver","slots","stride"].every(k=>p.object[k]===peer.object[k]&&p.object[k]===player.object[k])||
        !Object.keys(p.task).every(k=>p.task[k]===peer.task[k]&&p.task[k]===player.task[k])||
        p.wait.continuation!==peer.wait.continuation||p.wait.continuation!==player.wait.continuation||
        p.action.states.length!==2||p.movement.action!==0)return null;
    const from=p.movement.start,face=p.action.states[0]-1,row=fit(p.action.selectorCell,4)?w(p.action.selectorCell):0;
    if(!fit(from,2)||p.movement.end!==from+2||b(from)!==0||b(from+1)!==254||
        !fit(face,14)||h(face+2)!==0x2201||!fit(row,8)||w(row)!==p.action.states[0]||w(row+4)!==p.action.states[1]||
        [[t.header,28],[t.events,20],[objects,24*count],[compact.offset,compact.frontier-compact.offset],
            [compact.text?.source,compact.text?.width],[compact.compact?.child,8],[compact.compact?.cart,4],
            [m.offset,m.frontier-m.offset],...[peer,player].map(s=>[s.movement?.start,s.movement?.end-s.movement?.start])]
            .some(([a,n])=>!fit(a,n)||over(from,2,a,n)))return null;
    const record=(offset,kind,params,operands)=>({offset,opcode:b(offset),target:target(offset),kind,params,operands});
    const stream={...p,kind:"offline-map-movement-shape",base,end,runner,
        owner:{id,header:t.header,events:t.events,objectRow},
        object:{...p.object,mapNumber:t.number,mapGroup:t.group,mapSlot},
        movement:{start:from,end:from+2,count:1,role:"bounded-map-walk-then-terminal",bytes:[0,254]},
        action:{...p.action,handlers:[{kind:"face-direction",action:0,cell:p.action.selectorCell,row,entries:[...p.action.states],direction:1}]}};
    return {kind:"rival-battle-oak-face",compact,base,end,runner,offset:apply,frontier:apply+10,
        stream,records:[record(apply,"apply-lifecycle-followup",[2,4],[id,from]),
            record(wait,"wait-lifecycle-followup",[2],[0])],
        targets:[...new Set([p.apply.handler,p.wait.handler,p.wait.continuation,p.task.callback,...p.action.states])]};
}
function candidates(rom,q){
    const s=q?.stream;
    if(q?.kind!=="rival-battle-oak-face"||s?.movement?.bytes?.join()!=="0,254")return [];
    return worker.prove(rom,[s]);
}
module.exports={discover,candidates};
