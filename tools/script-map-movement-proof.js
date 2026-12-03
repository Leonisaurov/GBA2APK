"use strict";
// Offline witness for one map-owned pair of short directional programs.
// Does not authorize the native table reads or confer any runtime lease.
const ROM=0x08000000;
function prove(rom,request,isProtected){
    if(!request||typeof isProtected!=="function")return null;
    const {apply,wait,runner,base,end,previous,owner,worldPlans}=request;
    const id=owner?.id;
    const ok=(p,n)=>Number.isInteger(p)&&n>0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM),b=p=>rom.readUInt8(p-ROM);
    const eq=(p,x)=>!(p&1)&&ok(p,2*x.length)&&x.every((v,i)=>h(p+2*i)===v);
    const bl=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return -1;
        const slot=((p+4)&~3)+4*(h(p)&255);
        return ok(slot,4)?w(slot):-1;
    };
    const overlap=(a,n,c,m)=>a<c+m&&c<a+n;
    const role=previous?.object,t=previous?.task,ad=previous?.action?.dispatcher;
    if(previous?.kind!=="offline-structure-only"||role?.id!==255||role.stride!==36||role.slots!==16||
        !t||!Number.isInteger(id)||id<1||id>254||!ok(owner.objectRow,24)||b(owner.objectRow)!==id||
        !ok(owner.events,20)||!ok(owner.coordinateRow,16)||wait!==apply+7||!ok(apply,10)||
        (base&3)||(end&3)||end-base<128||end-base>1024||!ok(base,end-base)||
        !ok(previous.apply?.address,7)||!ok(previous.wait?.address,3)||
        !eq(runner+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20])||
        !eq(bl(runner+106),[0x4708])||h(apply+1)!==id||h(wait+1)!==0||
        b(apply)!==b(previous.apply.address)||b(wait)!==b(previous.wait.address))return null;
    const objects=w(owner.events+4),coords=w(owner.events+12);
    const n=b(owner.events),c=b(owner.events+2);
    if(!ok(objects,n*24)||!ok(coords,c*16)||
        owner.objectRow<objects||owner.objectRow>=objects+n*24||(owner.objectRow-objects)%24||
        owner.coordinateRow<coords||owner.coordinateRow>=coords+c*16||(owner.coordinateRow-coords)%16||
        overlap(objects,n*24,coords,c*16)||overlap(owner.events,20,objects,n*24)||
        overlap(owner.events,20,coords,c*16))return null;
    for(let i=0;i<n;i++)if(objects+24*i!==owner.objectRow&&b(objects+24*i)===id)return null;
    const ac=base+4*b(apply),wc=base+4*b(wait);
    if(ac>=end||wc>=end||ac===wc||w(ac)!==previous.apply.handler||w(wc)!==previous.wait.handler)return null;
    const nativeApply=previous.apply.handler-1,mapSlot=lit(nativeApply+34,1);
    if((mapSlot&3)||mapSlot<0x03000000||mapSlot>0x03007ffc||
        !eq(nativeApply+36,[0x680a,0x7951,0x7912]))return null;
    if(!Array.isArray(worldPlans)||worldPlans.length>16)return null;
    let mapNumber=-1,mapGroup=-1,matches=0;
    for(let p=0;p<worldPlans.length;p++){
        const plan=worldPlans[p], groups=plan?.groups,records=plan?.records;
        if(!Array.isArray(groups)||!Array.isArray(records)||groups.length>128||records.length>4096||
            !plan.events?.has(owner.events)||!plan.objectRows?.has(owner.objectRow)||
            !plan.coordinates?.has(owner.coordinateRow))continue;
        for(let g=0;g<groups.length;g++){
            const first=groups[g],last=groups[g+1]??records.length;
            if(!Number.isInteger(first)||first<0||!Number.isInteger(last)||last>records.length||
                last<=first||last-first>128)return null;
            for(let i=first;i<last;i++){
                if(records[i]?.[1]!==owner.events)continue;
                const header=plan.headerBegin+28*i;
                if(!ok(header,28)||w(header+4)!==owner.events)return null;
                matches++;mapGroup=g;mapNumber=i-first;
            }
        }
    }
    if(matches!==1)return null;
    const resolver=role.resolver, low=bl(resolver+24);
    if(!eq(resolver,[0xb500,0x0600,0x0e00,0x0609,0x0e09,0x0612,0x0e12,0x28fe,0xd902])||
        bl(resolver+18)!==role.highResolver||!eq(resolver+22,[0xe001])||
        !eq(low,[0xb570,0x0600,0x0e05,0x0609,0x0e0c,0x0612,0x0e12,0x2100])||lit(low+16,6)!==role.arena||
        !eq(low+18,[0x00c8,0x1840,0x0080,0x1983,0x7818,0x07c0,0x2800,0xd00c,
            0x7a18,0x42a8,0xd109,0x7a58,0x42a0,0xd106,0x7a98,0x4290,0xd103,
            0x1c08,0xe007,0x6e38,0x0203,0x1c48,0x0600,0x0e01,0x290f,0xd9e5,
            0x2010,0xbc70,0xbc02,0x4708]))return null;
    if(!eq(ad,[0xb510,0x1c04])||!eq(ad+6,[0x7f20,0x0080,0x1880,0x2332,0x5eca,0x6800,
        0x0092,0x1812,0x6812,0x1c20])||!eq(bl(ad+26),[0x4710]))return null;
    const bank=lit(ad+4,2),source=w(apply+3);
    if((bank&3)||!ok(bank,4)||!ok(source,9))return null;
    let count=b(source+8)===254?8:9;
    if(!ok(source,count+1)||b(source+count)!==254||
        isProtected(source,count+1)!==false||
        overlap(source,count+1,apply,10)||overlap(source,count+1,base,end-base)||
        overlap(source,count+1,owner.events,20)||overlap(source,count+1,owner.coordinateRow,16)||
        overlap(source,count+1,owner.objectRow,24))return null;
    const pattern=[b(source),b(source+1),b(source+2)];
    if(new Set(pattern).size!==2||pattern.includes(254))return null;
    for(let i=0;i<count;i++)if(b(source+i)!==pattern[i%3])return null;
    const handlers=[],seen=new Set();
    for(let i=0;i<3;i++){
        const action=pattern[i];
        if(seen.has(action))continue; seen.add(action);
        const cell=bank+4*action;
        if(!ok(cell,4)||isProtected(cell,4)!==false||overlap(cell,4,source,count+1))return null;
        const row=w(cell);
        if((row&3)||!ok(row,12)||isProtected(row,12)!==false||overlap(row,12,source,count+1)||
            overlap(row,12,cell,4))return null;
        const entries=[w(row),w(row+4),w(row+8)];
        if(!entries.every(v=>(v&1)&&ok(v-1,4))||new Set(entries).size!==3)return null;
        const a=entries[0]-1,k=entries[1]-1,d=entries[2]-1;
        if(!eq(a,[0xb530,0x1c04,0x1c0d])||!ok(a+6,2)||
            (h(a+6)&0xff00)!==0x2200||!(h(a+6)&255)||(h(a+6)&255)>4||
            !eq(a+8,[0x2300])||!eq(a+14,[0x1c20,0x1c29])||bl(a+18)!==k||
            !eq(a+22,[0x0600,0x0e00,0xbc30,0xbc02,0x4708])||
            !eq(k,[0xb510,0x1c0c])||
            !eq(k+8,[0x0600,0x2800,0xd101,0x2000,0xe002,0x2002,0x8660,0x2001,0xbc10,0xbc02,0x4708])||
            !eq(d,[0x312c,0x7808,0x2240,0x4310,0x7008,0x2001,0x4770]))return null;
        const init=bl(a+10),tick=bl(k+4);
        if(!eq(init,[0xb5f0,0x4647,0xb480,0xb085,0x1c05,0x4688,0x1c1c,0x0612,0x0e12,0x0624,0x0e24,0x4669])||
            !eq(tick,[0xb530,0x1c04,0x1c0d,0x1c28])||!ok(bl(tick+8),2)||
            !eq(tick+12,[0x0600,0x2800,0xd101,0x2000,0xe00d,0x1c20])||!ok(bl(tick+24),2)||
            !eq(tick+28,[0x7820,0x2108,0x4308,0x7020,0x1c2a,0x322c,0x7810,0x2140,0x4308,0x7010,
                0x2001,0xbc30,0xbc02,0x4708]))return null;
        handlers.push({action,cell,row,entries,init,tick,direction:h(a+6)&255});
    }
    const [x,y]=handlers;
    if(!x||!y||x.init!==y.init||x.tick!==y.tick||x.entries[2]!==y.entries[2]||
        x.direction===y.direction||overlap(x.row,12,y.row,12)||overlap(x.row,12,y.cell,4)||
        overlap(y.row,12,x.cell,4))return null;
    return {kind:"offline-map-movement-shape",apply,wait,runner,base,end,
        owner,object:{...role,id,lowResolver:low,mapSlot,mapNumber,mapGroup},task:t,
        movement:{start:source,end:source+count+1,count,bytes:Array.from({length:count+1},(_,i)=>b(source+i)),period:pattern,role:"bounded-map-walk-then-terminal"},
        action:{dispatcher:ad,handlers},pending:["live map/actor/task and unique slot binding","original native phase tables and subordinate assets"]};
}
module.exports={prove};
