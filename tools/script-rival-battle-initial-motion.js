"use strict";
const R=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;

function discover(rom,{trigger:q,previous,worldPlans,witnessRow,witnessDirection}={},isProtected=()=>false){
    const {base,end,runner,common,opening,release}=q??{},rival=release?.dialogue?.approach?.id;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=R+0xc0&&p<=R+rom.length-n;
    const b=p=>rom.readUInt8(p-R),h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((v,i)=>v===null||h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,j)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|j<<8))return null;
        const a=((p+4)&~3)+4*(h(p)&255);
        return fit(a,4)?{a,v:w(a)}:null;
    };
    const target=p=>fit(p,1)&&base+4*b(p)<end?w(base+4*b(p)):0;
    const live=(p,n)=>isProtected(p,n)===false;
    const start=opening?.frontier,old=previous?.object,task=previous?.task,ad=previous?.action?.dispatcher;
    if(q?.kind!=="rival-battle-coordinate-trigger"||release?.kind!=="starter-rival-field-release"||
        previous?.kind!=="offline-structure-only"||
        release.base!==base||release.end!==end||release.runner!==runner||
        !fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||!fit(runner-16,136)||
        !fit(common,26)||opening?.offset!==common||start!==common+6||opening.records?.length!==2||
        !Number.isInteger(rival)||rival<1||rival>=255||old?.id!==255||old.slots!==16||old.stride!==36||
        task?.slots!==16||task.stride!==4||!(task.callback&1)||task.read!==task.worker+72||
        !Array.isArray(worldPlans)||worldPlans.length>16||!Array.isArray(q.tiles)||q.tiles.length!==3||
        !Number.isInteger(q.group)||q.group<0||q.group>255||!Number.isInteger(q.number)||q.number<0||q.number>255||
        typeof isProtected!=="function")return null;
    const [state,song]=opening.records;
    if(state?.kind!=="save-replace-lifecycle-state"||state.offset!==common||state.opcode!==b(common)||
        state.target!==target(common)||state.operands?.join()!=="0"||b(common+1)!==0||
        song?.kind!=="queue-original-scene-song"||song.offset!==common+2||song.opcode!==b(common+2)||
        song.target!==target(common+2)||song.operands?.join()!==[h(common+3),b(common+5)].join()||
        h(common+3)===0||b(common+5)!==0||
        !q.tiles.every(t=>t&&fit(t.entry,12)&&b(t.entry+6)===5&&w(t.entry+7)===common))return null;
    const wp=worldPlans.filter(p=>Array.isArray(p?.groups)&&Array.isArray(p.records)&&
        p.headerBegin+28*(p.groups[q.group]+q.number)===q.header&&p.events?.has(q.events));
    if(wp.length!==1||!fit(q.header,28)||w(q.header+4)!==q.events||!fit(q.events,20))return null;
    const event=wp[0].events.get(q.events),objects=event.pointers?.[0],num=event.counts?.[0],
        coord=event.pointers?.[2],cn=event.counts?.[2];
    const ix=wp[0].groups[q.group]+q.number;
    if(ix>=(wp[0].groups[q.group+1]??wp[0].records.length)||wp[0].records[ix]?.[1]!==q.events||
        !Number.isInteger(num)||num<1||num>64||!fit(objects,24*num)||b(q.events)!==num||w(q.events+4)!==objects||
        !Number.isInteger(cn)||cn<3||cn>64||!fit(coord,16*cn)||b(q.events+2)!==cn||w(q.events+12)!==coord||
        new Set(q.tiles.map(t=>t.addr)).size!==3||
        !q.tiles.every(t=>Number.isInteger(t.addr)&&t.addr>=coord&&t.addr<coord+16*cn&&
            (t.addr-coord)%16===0&&w(t.addr+12)===t.entry&&wp[0].coordinates?.has(t.addr)))return null;
    const rows=Array.from({length:num},(_,i)=>objects+24*i).filter(p=>b(p)===rival&&wp[0].objectRows?.has(p));
    if(rows.length!==1||Array.from({length:num},(_,i)=>objects+24*i).filter(p=>b(p)===rival).length!==1)return null;
    const apply=previous.apply?.handler,wait=previous.wait?.handler,waitNative=previous.wait?.continuation;
    const mapSlot=lit(apply-1+34,1),payload=[start,start+10].map((at,i)=>({
        at,after:at+7,id:i?255:rival,source:w(at+3)}));
    if(!mapSlot||(mapSlot.v&3)||mapSlot.v<0x03000000||mapSlot.v>0x03007ffc||
        !eq(apply-1+36,[0x680a,0x7951,0x7912])||
        ![apply,wait,waitNative].every(p=>(p&1)&&fit(p-1,2))||
        target(previous.apply.address)!==apply||target(previous.wait.address)!==wait||
        !payload.every(p=>target(p.at)===apply&&target(p.after)===wait&&h(p.at+1)===p.id&&h(p.after+1)===0&&
            live(p.at,10)&&fit(p.source,2)&&b(p.source)!==0xfe&&b(p.source+1)===0xfe&&live(p.source,2))||
        over(payload[0].source,2,payload[1].source,2)||
        !eq(ad,[0xb510,0x1c04])||!eq(ad+6,[0x7f20,0x0080,0x1880,0x2332,0x5eca,0x6800,0x0092,0x1812,0x6812,0x1c20])||
        !eq(bl(ad+26),[0x4710]))return null;
    const bank=lit(ad+4,2);
    if(!bank||(bank.v&3)||!fit(bank.v,4))return null;
    const spans=[[base,end-base],[runner-16,136],[q.header,28],[q.events,20],[objects,24*num],[coord,16*cn],
        [common,26],[ad,32],[bank.a,4],[mapSlot.a,4],...q.tiles.map(t=>[t.entry,12])];
    const data=payload.map(p=>[p.source,2]);
    if(data.some(([p,n])=>spans.some(([x,m])=>over(p,n,x,m))))return null;

    const witnesses=[], lookups=[];
    for(const [i,p] of payload.entries()){
        const direction=i+1,action=b(p.source),cell=bank.v+4*action;
        if(!fit(cell,4))return null;
        const row=w(cell);
        if((row&3)||!fit(row,12))return null;
        const entries=Array.from({length:3},(_,j)=>w(row+4*j));
        if(new Set(entries).size!==3||!entries.every(t=>(t&1)&&fit(t-1,2))||
            ((!live(cell,4)||!live(row,12))&&witnessRow?.({dispatcher:ad,bank:bank.v,cell,row,entries})!==true))return null;
        const [a,k,d]=entries.map(t=>t-1),lookup=bl(a+10),init=bl(a+30),lut=lit(lookup+4,1);
        if(!eq(a,[0xb530,0xb081,0x1c04,0x1c0d,0x2000|direction])||
            !eq(a+14,[0x1c03,0x061b,0x0e1b,0x2004,0x9000,0x1c20,0x1c29,0x2200|direction])||
            !eq(a+34,[0x1c20,0x1c29])||bl(a+38)!==k||!eq(a+42,[0x0600,0x0e00,0xb001,0xbc30,0xbc02,0x4708])||
            !eq(init,[0xb570,0x4646,0xb440,0x4680,0x1c0e,0x1c11,0x1c1c,0x9d05,0x0609,0x0e09,0x0624,0x0e24,0x042d,0x0c2d])||
            !fit(bl(init+28),2)||!eq(init+32,[0x4640,0x1c31,0x1c22])||!fit(bl(init+38),2)||
            !eq(init+42,[0x1c32,0x322c,0x7811,0x2041,0x4240,0x4008,0x7010,0x2001,0x8670,0x86b5,0xbc08,0x4698,0xbc70,0xbc01,0x4700])||
            !eq(k,[0xb500,0x8e88,0x3801,0x8688,0x0400,0x2800,0xd001,0x2000,0xe008,
                0x2002,0x8648,0x1c0a,0x322c,0x7810,0x2140,0x4308,0x7010,0x2001,0xbc02,0x4708])||
            !eq(d,[0x312c,0x7808,0x2240,0x4310,0x7008,0x2001,0x4770])||
            !eq(lookup,[0x0600,0x0e00,null,0x1840,0x7800,0x4770])||!lut||!fit(lut.v,direction+1))return null;
        const address=lut.v+direction;
        if(!live(address,1)&&witnessDirection?.({site:lookup+8,table:lut.v,address,value:b(address)})!==true)return null;
        const newData=[[cell,4],[row,12],[address,1]],code=[[a,54],[k,40],[d,14],[lookup,12],[lut.a,4],[init,72]];
        if(newData.some(([x,n],j)=>[...spans,...data,...code,...newData.slice(0,j)].some(([y,m])=>over(x,n,y,m)))||
            code.some(([x,n])=>data.some(([y,m])=>over(x,n,y,m))))return null;
        data.push(...newData);
        witnesses.push({kind:"counted-tail",action,cell,row,entries,init,tick:k,direction,directionLookup:lookup});
        lookups.push({site:lookup+8,opcode:0x7800,table:lut.v,address,direction,value:b(address),link:(a+14)|1});
    }
    const [a,z]=witnesses,[u,v]=lookups;
    if(a.action===z.action||a.entries[0]===z.entries[0]||a.entries[1]!==z.entries[1]||a.entries[2]!==z.entries[2]||
        a.init!==z.init||a.directionLookup!==z.directionLookup||u.table!==v.table||u.link===v.link||
        u.value>=255||v.value>=255||u.value===v.value)return null;
    const record=(offset,kind,params,operands)=>({offset,opcode:b(offset),target:target(offset),kind,params,operands});
    const streams=payload.map(({at,after,id,source},i)=>({
        kind:i===0?"offline-map-movement-shape":"offline-structure-only",base,end,runner,
        apply:{address:at,handler:apply},wait:{address:after,handler:wait,continuation:waitNative},
        owner:{id,header:q.header,events:q.events,...(i?{}:{objectRow:rows[0]})},
        object:{...old,id,...(i?{}:{mapGroup:q.group,mapNumber:q.number,mapSlot:mapSlot.v})},
        task,movement:{role:i===0?"bounded-map-walk-then-terminal":"single-counted-sprite-action-then-terminal",
            start:source,end:source+2,count:1,action:b(source),bytes:[b(source),0xfe]},
        action:{dispatcher:ad,handlers:[witnesses[i]]},
    }));
    return {kind:"rival-battle-initial-motion",trigger:q,base,end,runner,offset:start,frontier:start+20,streams,lookups,
        records:payload.flatMap(p=>[record(p.at,"apply-lifecycle-followup",[2,4],[p.id,p.source]),
            record(p.after,"wait-lifecycle-followup",[2],[0])]),
        targets:[...new Set([apply,wait,waitNative,task.callback,ad|1,...witnesses.flatMap(p=>
            [...p.entries,p.init|1,p.directionLookup|1])])]};
}

// Only the original unsigned direction byte and exact native wrapper links.
// Cannot read adjacent directions, and the initializers/flags remain stock.
function lookupBody(q){
    const hx=n=>"0x"+n.toString(16);
    if(q?.kind!=="rival-battle-initial-motion"||q.lookups?.length!==2)return null;
    return "R[0]="+q.lookups.map(p=>"R[0]=="+hx(p.address)+"&&R[1]=="+hx(p.table)+"&&R[14]=="+hx(p.link)+
        "?g.readProvedCartByte(R[0],"+p.value+"):").join("")+"g.rb(R[0]);";
}
module.exports={discover,lookupBody};
