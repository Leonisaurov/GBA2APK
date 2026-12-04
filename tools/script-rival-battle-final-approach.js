"use strict";
const R=0x08000000,worker=require("./script-movement-read"),over=(a,n,b,m)=>a<b+m&&b<a+n;

// Only the native APPLY/WAIT/GOTO before each proved trainer entry.
// No terminal, trainer parser bytes, or battle implementation is admitted.
function discover(rom,{dispatches,worldPlans}={},fence=()=>false){
    const first=dispatches?.[0],q=first?.q,{base,end,runner}=q??{},m=first?.face?.compact?.motion,
        peer=m?.streams?.[0],role=peer?.object,task=peer?.task,ad=peer?.action?.dispatcher,
        id=q?.release?.dialogue?.approach?.id,apply=peer?.apply?.handler,wait=peer?.wait?.handler,
        go=q?.tiles?.[0]?.records?.[2]?.target,stop=q?.release?.records?.[4]?.target;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=R+0xc0&&p<=R+rom.length-n;
    const b=p=>rom.readUInt8(p-R),h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R);
    const target=p=>fit(p,1)&&base+4*b(p)<end?w(base+4*b(p)):0;
    const eq=(p,v)=>!(p&1)&&fit(p,v.length*2)&&v.every((x,i)=>h(p+2*i)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,i)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|i<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);return fit(at,4)?{at,v:w(at)}:null;
    };
    if(!Array.isArray(dispatches)||dispatches.length!==3||!Array.isArray(worldPlans)||worldPlans.length>16||
        typeof fence!=="function"||q?.kind!=="rival-battle-coordinate-trigger"||q.entries?.length!==3||
        new Set(q.entries).size!==3||q.tiles?.length!==3||!fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||
        !fit(runner-16,136)||!Number.isInteger(id)||id<1||id>254||role?.id!==id||
        role?.slots!==16||role.stride!==36||role.mapGroup!==q.group||role.mapNumber!==q.number||
        !task||peer.owner?.id!==id||peer.owner.events!==q.events||peer.owner.header!==q.header||
        peer.owner.objectRow===undefined||!fit(q.header,28)||w(q.header+4)!==q.events||!fit(q.events,20)||
        ![apply,wait,go,stop,peer.wait.continuation].every(p=>(p&1)&&fit(p-1,2)))return null;
    const mapSlot=lit(apply-1+34,1);
    if(!mapSlot||mapSlot.v!==role.mapSlot||mapSlot.v!==q.release.removal?.n?.save||
        !eq(apply-1+36,[0x680a,0x7951,0x7912])||
        !eq(go-1,[0xb510,0x1c04])||bl(go-1+4)!==q.release.dialogue.reward?.word||
        !eq(go-1+8,[0x1c01,0x1c20])||!eq(bl(go-1+12),[0x6081,0x4770])||
        !eq(go-1+16,[0x2000,0xbc10,0xbc02,0x4708]))return null;
    const maps=worldPlans.filter(p=>{
        if(!Array.isArray(p?.groups)||!Array.isArray(p.records)||!Number.isInteger(p.groups[q.group])||
            !Number.isInteger(q.number)||q.number<0)return false;
        const i=p.groups[q.group]+q.number;
        return i<(p.groups[q.group+1]??p.records.length)&&p.headerBegin+28*i===q.header&&p.records[i]?.[1]===q.events;
    });
    if(maps.length!==1)return null;
    const map=maps[0],info=map.events?.get(q.events),objects=info?.pointers?.[0],count=info?.counts?.[0],
        coords=info?.pointers?.[2],nc=info?.counts?.[2];
    if(!Number.isInteger(count)||count<1||count>64||!fit(objects,24*count)||b(q.events)!==count||w(q.events+4)!==objects||
        !Number.isInteger(nc)||nc<3||nc>64||!fit(coords,16*nc)||b(q.events+2)!==nc||w(q.events+12)!==coords)return null;
    const rows=Array.from({length:count},(_,i)=>objects+24*i).filter(p=>b(p)===id);
    if(rows.length!==1||rows[0]!==peer.owner.objectRow||map.objectRows?.get(rows[0])?.localId!==id)return null;
    const selectors=new Set(),out=[],ranges=[],scriptRanges=[],dispatchRanges=new Map(),
        excluded=[[base,end-base],[runner-16,136],[q.header,28],[q.events,20],[objects,count*24],[coords,nc*16],
            [q.common,79],...q.tiles.map(t=>[t.entry,12])];
    for(const d of dispatches){
        const p=d?.q,face=d?.face,mm=face?.compact?.motion,ss=mm?.streams?.[0],select=p?.release?.removal?.custody?.selector,
            path=p?.branches?.filter(x=>x.selector===select);
        if(d?.kind!=="rival-battle-post-oak-dispatch"||p?.kind!=="rival-battle-coordinate-trigger"||
            face?.kind!=="rival-battle-oak-face"||face.frontier!==p.selectorAt||p!==mm?.trigger||
            !["base","end","runner","header","events","group","number","common","selectorAt","permanent","scratch"].every(k=>p[k]===q[k])||
            p.entries?.join()!==q.entries.join()||path?.length!==1||!q.entries.includes(path[0].trainerEntry)||
            !Number.isInteger(select)||selectors.has(select)||d.lanes?.length!==3||
            !ss||ss.object?.id!==id||ss.owner?.objectRow!==rows[0]||ss.action?.dispatcher!==ad||
            !Object.keys(task).every(k=>task[k]===ss.task?.[k]))return null;
        selectors.add(select);dispatchRanges.set(path[0].root,[path[0].root,34]);
        const signs=new Set(),lengths=new Map();
        for(const lane of d.lanes){
            const tile=lane?.tile,n=tile?.lane,route=path[0].lanes?.filter(r=>r.value===n),
                x=lane?.landing,trainer=lane?.trainer,last=lane?.second?.records?.at(-1),firstEdge=lane?.first?.records?.at(-1);
            if(lane?.kind!=="rival-battle-dispatch-lane"||lane.q!==p||lane.face!==face||!p.tiles.includes(tile)||
                !Number.isInteger(n)||n<1||n>3||signs.has(n)||route?.length!==1||route[0].target!==x||
                lane.first?.start!==q.selectorAt||lane.second?.start!==path[0].root||
                lane.first?.end!==firstEdge?.offset+6||lane.second?.end!==last?.offset+6||
                firstEdge?.offset<q.selectorAt+5||firstEdge?.offset>q.selectorAt+27||
                last?.offset<path[0].root+5||last?.offset>path[0].root+27||
                firstEdge?.kind!=="goto-if"||firstEdge.operands?.join()!==[1,path[0].root].join()||
                last?.kind!=="goto-if"||last.operands?.join()!==[1,x].join()||
                ![last,firstEdge].every(r=>fit(r.offset,6)&&r.opcode===b(r.offset)&&r.target===target(r.offset)&&
                    b(r.offset+1)===1&&w(r.offset+2)===r.operands[1])||
                trainer!==path[0].trainerEntry||!fit(trainer,1)||!fit(x,16)||fence(x,15)!==false||
                target(x)!==apply||h(x+1)!==id||target(x+7)!==wait||h(x+8)!==0||
                target(x+10)!==go||w(x+11)!==trainer||target(x+15)!==stop)return null;
            const from=w(x+3);
            let nLeft=0;
            while(nLeft<6&&fit(from+nLeft,1)&&b(from+nLeft)===0x12)nLeft++;
            const width=nLeft+3;
            if(nLeft<1||nLeft>5||!fit(from,width)||b(from+nLeft)!==0x10||b(from+nLeft+1)!==0x10||
                b(from+nLeft+2)!==254||fence(from,width)!==false)return null;
            signs.add(n);lengths.set(n,nLeft);ranges.push([from,width]);scriptRanges.push([x,16]);
            out.push({dispatcher:d,lane,selector:select,index:n,trainer,offset:x,frontier:x+15,
                source:from,width,bytes:Array.from({length:width},(_,i)=>b(from+i))});
        }
        if(lengths.get(1)!==lengths.get(2)+1||lengths.get(2)!==lengths.get(3)+1)return null;
    }
    const used=[...dispatchRanges.values()];
    if(used.some(([a,n],i)=>!fit(a,n)||[...excluded,...used.slice(0,i)].some(([b,m])=>over(a,n,b,m))))return null;
    const protectedSpans=[...excluded,...used,...q.entries.map(p=>[p,1])];
    if(dispatchRanges.size!==3||scriptRanges.some(([a,n],i)=>[...protectedSpans,...scriptRanges.slice(0,i)].some(([b,m])=>over(a,n,b,m)))||
        ranges.some(([a,n],i)=>[...protectedSpans,...ranges.slice(0,i),...scriptRanges].some(([b,m])=>over(a,n,b,m))))return null;
    const bank=lit(ad+4,2);
    if(!bank||(bank.v&3)||!eq(ad,[0xb510,0x1c04])||!eq(ad+6,[0x7f20,0x0080,0x1880,0x2332,0x5eca,0x6800,
        0x0092,0x1812,0x6812,0x1c20])||!eq(bl(ad+26),[0x4710]))return null;
    const handlers=[],data=[[bank.at,4],[ad,32],...protectedSpans,...scriptRanges,...ranges];
    for(const [op,dir] of [[0x12,3],[0x10,1]]){
        const cell=bank.v+4*op,row=fit(cell,4)?w(cell):0;
        if((row&3)||!fit(row,12)||fence(cell,4)!==false||fence(row,12)!==false||
            over(row,12,cell,4)||data.some(([p,n])=>over(p,n,cell,4)||over(p,n,row,12)))return null;
        const entries=[w(row),w(row+4),w(row+8)],[a,k,d]=entries.map(v=>v-1);
        if(new Set(entries).size!==3||!entries.every(v=>(v&1)&&fit(v-1,2))||
            !eq(a,[0xb530,0x1c04,0x1c0d,0x2200|dir,0x2300])||
            !eq(a+14,[0x1c20,0x1c29])||bl(a+18)!==k||!eq(a+22,[0x0600,0x0e00,0xbc30,0xbc02,0x4708])||
            !eq(k,[0xb510,0x1c0c])||!eq(k+8,[0x0600,0x2800,0xd101,0x2000,0xe002,0x2002,0x8660,0x2001,0xbc10,0xbc02,0x4708])||
            !eq(d,[0x312c,0x7808,0x2240,0x4310,0x7008,0x2001,0x4770]))return null;
        const init=bl(a+10),tick=bl(k+4);
        if(!eq(init,[0xb5f0,0x4647,0xb480,0xb085,0x1c05,0x4688,0x1c1c,0x0612,0x0e12,0x0624,0x0e24,0x4669])||
            !eq(tick,[0xb530,0x1c04,0x1c0d,0x1c28])||!fit(bl(tick+8),2)||
            !eq(tick+12,[0x0600,0x2800,0xd101,0x2000,0xe00d,0x1c20])||!fit(bl(tick+24),2)||
            !eq(tick+28,[0x7820,0x2108,0x4308,0x7020,0x1c2a,0x322c,0x7810,0x2140,0x4308,0x7010,
                0x2001,0xbc30,0xbc02,0x4708])||
            [[a,32],[k,30],[d,14],[init,24],[tick,56]].some(([p,n])=>over(p,n,cell,4)||over(p,n,row,12)||
                data.some(([x,m])=>over(p,n,x,m))))return null;
        data.push([cell,4],[row,12]);
        handlers.push({kind:"direction",action:op,cell,row,entries,init,tick,direction:dir});
    }
    if(handlers[0].init!==handlers[1].init||handlers[0].tick!==handlers[1].tick||
        handlers[0].entries[2]!==handlers[1].entries[2])return null;
    const rec=(offset,kind,params,operands)=>({offset,opcode:b(offset),target:target(offset),kind,params,operands});
    for(const lane of out){
        const x=lane.offset,from=lane.source;
        lane.records=[rec(x,"apply-lifecycle-followup",[2,4],[id,from]),rec(x+7,"wait-lifecycle-followup",[2],[0]),
            rec(x+10,"goto",[4],[lane.trainer])];
        lane.stream={...peer,apply:{address:x,handler:apply},wait:{address:x+7,handler:wait,continuation:peer.wait.continuation},
            movement:{start:from,end:from+lane.width,role:"bounded-map-walk-then-terminal",count:lane.width-1,bytes:lane.bytes},
            action:{dispatcher:ad,handlers}};
    }
    return {kind:"rival-battle-final-approach",base,end,runner,dispatches,lanes:out,handlers,
        targets:[...new Set([apply,wait,go,peer.wait.continuation,task.callback,...handlers.flatMap(h=>[...h.entries,h.init|1,h.tick|1])])]};
}
function candidates(rom,q){
    if(q?.kind!=="rival-battle-final-approach"||q.lanes?.length!==9)return [];
    return worker.prove(rom,q.lanes.map(r=>r.stream));
}
module.exports={discover,candidates};
