"use strict";
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(a,n)=>(a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n);

// Only the destination's guarded kind-2 lifecycle entry, selected by a
// normal variable established by the independently proved transition.
// Keep the original lock/callback and the paired state save/replace.
function discover(rom,{warp,state,engine,worldPlans}={}){
    if(!warp||!state||!engine?.catalog?.kinds?.get||!Array.isArray(worldPlans)||worldPlans.length>16)return null;
    const {base,end,runner,destination:d}=warp;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const b=p=>rom.readUInt8(p-ROM),h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,a.length*2)&&a.every((x,i)=>h(p+2*i)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,value:w(at)}:null;
    };
    const target=p=>{const c=base+4*b(p);return c<end?w(c):0;};
    if(![state,engine].every(q=>q.base===base&&q.end===end&&q.runner===runner)||
        !d||![d.group,d.number,d.index,d.header,d.layout].every(Number.isInteger)||
        d.group<0||d.number<0||d.index<0||!fit(d.header,28)||!fit(d.layout,28)||
        (base&3)||(end&3)||end-base<128||end-base>1024||!fit(base,end-base)||!fit(runner-16,136)||
        !fit(warp.offset,8)||state.frontier!==warp.offset||warp.records?.length!==1||
        warp.records[0].kind!=="map-warp-explicit"||warp.records[0].offset!==warp.offset||
        warp.records[0].opcode!==b(warp.offset)||warp.records[0].target!==target(warp.offset)||
        b(warp.offset+1)!==d.group||b(warp.offset+2)!==d.number||b(warp.offset+3)!==255||
        !eq(runner-16,[0x2202,0x7042,0x6041,0x4770])||
        !eq(runner+12,[0xdc02,0x2800,0xd00e,0xe030,0x2802,0xd12e,0x6860,0x2800,0xd00d])||
        !eq(bl(runner+30),[0x4700])||!eq(runner+34,[0x0600,0x0e00,0x2801,0xd125,0x7060]))return null;
    const maps=worldPlans.filter(p=>p?.records?.[d.index]?.[0]===d.layout&&p.headerBegin+28*d.index===d.header&&
        Number.isInteger(p.groups?.[d.group])&&p.groups[d.group]+d.number===d.index&&
        d.index<(p.groups[d.group+1]??p.records.length)&&p.layouts?.has(d.layout)&&p.triggers?.get&&p.predicates?.get);
    if(maps.length!==1)return null;
    const p=maps[0],row=p.records[d.index],head=row[2];
    if(!fit(head,1)||row.length!==7||row.some((n,i)=>n!==w(d.header+4*i))||
        !fit(p.base+4*d.group,4)||!fit(p.offsets?.[d.group]+4*d.number,4)||
        w(p.base+4*d.group)!==p.offsets[d.group]||w(p.offsets[d.group]+4*d.number)!==d.header)return null;
    let list=null,triggerAt=null,limit=null;
    for(let i=0;i<=7;i++){
        const a=head+5*i,r=p.triggers.get(a);
        if(!fit(a,1)||r?.addr!==a||b(a)!==r.tag)return null;
        if(r.tag===0){limit=a+1;break;}
        if(i===7||!fit(a,5)||r.target!==w(a+1)||!fit(r.target,1))return null;
        if(r.tag===2){if(list!==null)return null;list=r.target;triggerAt=a;}
    }
    if(!list||!limit||!Array.isArray(state.records)||state.records.length>32)return null;
    let selected=null,varId=null,listEnd=null;
    const values=new Set(),roots=[];
    for(let i=0;i<=32;i++){
        const addr=list+8*i,q=p.predicates.get(addr);
        if(!fit(addr,2)||q?.addr!==addr||q.lhs!==h(addr))return null;
        if(!q.lhs){listEnd=addr+2;break;}
        if(i===32||!fit(addr,8)||q.lhs<0x4000||q.lhs>=0x8000||
            q.rhs!==h(addr+2)||q.target!==w(addr+4)||!fit(q.target,1)||values.has(q.rhs))return null;
        values.add(q.rhs);roots.push(q.target);
        if(varId===null)varId=q.lhs;
        if(q.lhs!==varId)return null;
        const writers=state.records.filter(x=>x.kind==="var"&&x.operands?.[0]===q.lhs);
        if(writers.length!==1)return null;
        const set=writers[0];
        if(!fit(set.offset,5)||set.offset<state.offset||set.offset+5>state.frontier||set.opcode!==b(set.offset)||
            set.target!==target(set.offset)||set.operands[0]!==h(set.offset+1)||set.operands[1]!==h(set.offset+3))return null;
        if(set.operands[1]===q.rhs){if(selected)return null;selected=q;}
    }
    if(!selected||!listEnd||over(list,listEnd-list,head,limit-head)||
        roots.some(a=>over(a,1,list,listEnd-list)||over(a,1,head,limit-head)))return null;
    const offset=selected.target,op=b(offset),lock=engine.catalog.kinds.get(op);
    if(!fit(offset,3)||lock?.kind!=="lock"||lock.target!==target(offset)||
        lock.params?.length!==0||!(lock.target&1)||lock.nativeYield?.width!==34||
        !(lock.nativeYield.tag&1)||!fit(lock.nativeYield.tag-1,34))return null;
    const a=lock.target-1,ctxState=target(offset+1)-1,tag=lit(a+16,1),
        saved=lit(ctxState,2),live=lit(ctxState+2,3);
    if(!tag||tag.value!==lock.nativeYield.tag||bl(a+20)!==runner-16||
        !eq(a,[0xb510,0x1c04])||!eq(a+18,[0x1c20])||
        !eq(a+24,[0x2001,0xe002])||!eq(a+32,[0x2000,0xbc10,0xbc02,0x4708])||
        !saved||!live||saved.value!==live.value+2||(live.value&1)||!ram(live.value,4)||
        !eq(ctxState+4,[0x8819,0x8011,0x6881,0x780a,0x801a,0x3101,0x6081,0x2000,0x4770]))return null;
    if([[base,end-base],[runner-16,136],[head,limit-head],[list,listEnd-list],[d.header,28],[d.layout,28],
        [a,40],[ctxState,22],[tag.value-1,34],[saved.at,4],[live.at,4],[tag.at,4]]
        .some(([x,n])=>over(offset,3,x,n))||over(a,40,ctxState,22))return null;
    return {base,end,runner,offset,frontier:offset+3,reader:{at:ctxState+10,reg:2,src:1},
        records:[{offset,opcode:op,target:lock.target,kind:"lock",params:[],operands:[]},
            {offset:offset+1,opcode:b(offset+1),target:ctxState|1,kind:"save-replace-lifecycle-state",params:[1],operands:[b(offset+2)]}],
        targets:[lock.target,lock.nativeYield.tag,ctxState|1],
        owner:{kind:2,header:d.header,trigger:triggerAt,list,predicate:selected.addr,variable:selected.lhs,
            value:selected.rhs,root:offset}};
}
module.exports={discover};
