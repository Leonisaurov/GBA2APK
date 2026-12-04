"use strict";
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(a,n)=>(a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n);
// Authorize only the short original map-entry orientation then END.
// No writes synthesized: the actor resolver and Sprite update stay native.
function discover(rom,{warp,state,engine,worldPlans,previous}={}){
    if(!warp||!state||!engine?.catalog?.opcodes?.get||!Array.isArray(worldPlans)||
        previous?.kind!=="offline-structure-only"||previous.object?.id!==255)return null;
    const {base,end,runner,half,destination:d}=warp;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const b=p=>rom.readUInt8(p-ROM),h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const eq=(p,v)=>!(p&1)&&fit(p,v.length*2)&&v.every((x,i)=>h(p+2*i)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,i)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|i<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    if(!d||!fit(d.header,28)||d.selector!==-1||!Number.isInteger(d.index)||d.index<0||
        !fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||
        engine.base!==base||engine.end!==end||engine.runner!==runner||
        state.base!==base||state.end!==end||state.runner!==runner||state.half!==half||
        state.frontier!==warp.offset||previous.readers?.half!==half||
        !eq(half,[0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770]))return null;
    const plans=worldPlans.filter(p=>p.headerBegin+28*d.index===d.header&&
        p.records?.[d.index]?.[0]===d.layout&&p.groups?.[d.group]+d.number===d.index&&
        p.triggers instanceof Map&&p.predicates instanceof Map);
    if(plans.length!==1)return null;
    const p=plans[0],entry=p.records[d.index],vector=entry[2];
    if(!fit(vector,1)||entry.length!==7||entry.some((v,i)=>(v>>>0)!==w(d.header+4*i)))return null;
    const descriptors=[],rows=[],matches=[];
    let table=0,closed=false;
    for(let i=0;i<=7;i++){
        const a=vector+5*i;if(!fit(a,1))return null;
        const row=p.triggers.get(a);
        if(!row||row.addr!==a||row.tag!==b(a))return null;
        if(!row.tag){closed=row.target===0;descriptors.push([a,1]);break;}
        if(!fit(a,5)||row.target!==w(a+1)||!fit(row.target,1))return null;
        descriptors.push([a,5]);
        if(row.tag===4){if(table)return null;table=row.target;}
    }
    if(!closed||!table)return null;
    closed=false;
    const priorVars=(state.records??[]).filter(r=>r.kind==="var");
    for(let i=0;i<=32;i++){
        const a=table+8*i;if(!fit(a,2))return null;
        const row=p.predicates.get(a);
        if(!row||row.addr!==a||row.lhs!==h(a))return null;
        if(!row.lhs){closed=row.rhs===0&&row.target===0;rows.push([a,2]);break;}
        if(!fit(a,8)||row.rhs!==h(a+2)||row.target!==w(a+4)||!fit(row.target,5))return null;
        rows.push([a,8]);
        if(priorVars.some(v=>v.operands?.length===2&&v.operands[0]===row.lhs&&v.operands[1]===row.rhs))matches.push(row);
    }
    if(!closed||matches.length!==1)return null;
    const from=matches[0].target,at=p=>base+4*b(p)<end?w(base+4*b(p)):0;
    const face=at(from),endHandler=at(from+4),a=face-1,e=endHandler-1;
    const endKind=engine.catalog.opcodes.get(b(from+4)),direction=b(from+3);
    if(!(face&1)||!(endHandler&1)||face===endHandler||h(from+1)!==255||direction<1||direction>4||
        endKind?.kind!=="end"||endKind.arity!==0||endKind.target!==endHandler||
        !eq(e,[0xb500])||!eq(e+6,[0x2000,0xbc02,0x4708])||
        !eq(bl(e+2),[0x2100,0x7041,0x6081,0x4770])||
        !eq(a,[0xb510,0x1c04])||bl(a+4)!==half||!eq(a+8,[0x0400,0x0c00])||
        !eq(a+16,[0x68a1,0x780b,0x3101,0x60a1,0x0600,0x0e00])||
        !eq(a+30,[0x680a,0x7951,0x7912])||!eq(a+40,[0x2000,0xbc10,0xbc02,0x4708]))return null;
    const varGet=bl(a+12),vptr=bl(varGet+8),slot=lit(a+28,1),body=bl(a+36),lookup=bl(body+22),orient=bl(body+48),
        arena=lit(body+42,1),sprites=lit(orient+28,5),field=bl(orient+8);
    if(!eq(varGet,[0xb510,0x0400,0x0c04,0x1c20])||!fit(vptr,2)||
        !eq(varGet+12,[0x2800,0xd001,0x8800,0xe000,0x1c20,0xbc10,0xbc02,0x4708])||
        !slot||!ram(slot.v,4)||(slot.v&3)||slot.v!==lit(previous.apply?.handler+33,1)?.v||
        !arena||!ram(arena.v,576)||arena.v!==previous.object.arena||
        !eq(body,[0xb510,0xb081,0x0600,0x0e00,0x0609,0x0e09,0x0612,0x0e12,0x061b,0x0e1c,0x466b])||
        !eq(body+26,[0x0600,0x2800,0xd109,0x4668,0x7801,0x00c8,0x1840,0x0080])||
        !eq(body+44,[0x1840,0x1c21])||!eq(body+52,[0xb001,0xbc10,0xbc01,0x4700])||
        !eq(lookup,[0xb510,0x1c1c,0x0600,0x0e00,0x0609,0x0e09,0x0612,0x0e12])||
        bl(lookup+16)!==previous.object.resolver||
        !eq(lookup+20,[0x7020,0x0600,0x0e00,0x2810,0xd001,0x2000,0xe000,0x2001,0xbc10,0xbc02,0x4708])||
        !sprites||!ram(sprites.v,64*68)||(sprites.v&3)||
        !eq(orient,[0xb570,0x1c06,0x0609,0x0e09])||
        !eq(orient+12,[0x7870,0x06c0,0x2800,0xdb18,0x7930,0x0104,0x1824,0x00a4])||
        !eq(orient+30,[0x1964,0x7e30,0x0700,0x0f00])||!fit(bl(orient+38),2)||
        !eq(orient+42,[0x1c01,0x0609,0x0e09,0x1c20])||!fit(bl(orient+50),2)||
        !eq(orient+54,[0x7931,0x0108,0x1840,0x0080,0x1940,0x2100])||!fit(bl(orient+66),2)||
        !eq(orient+70,[0xbc70,0xbc01,0x4700])||
        !eq(field,[0xb510,0x1c03,0x0609,0x0e0a,0x1c14,0x7e18,0x0700,0x0f00,0x1c19,0x3120,0x7008,
            0x7858,0x0780,0x2800,0xdb08,0x200f,0x1c11,0x4001,0x7e1a,0x2010,0x4240,0x4010,0x4308,0x7618,
            0x0122,0x7e19,0x200f,0x4008,0x4310,0x7618,0xbc10,0xbc01,0x4700]))return null;
    if([[base,end-base],[runner-16,136],[half,22],[d.header,28],[a,52],[e,12],
        [varGet,28],[vptr,2],[body,64],[lookup,42],[orient,80],[field,66],
        [slot.at,4],[arena.at,4],[sprites.at,4],...rows,...descriptors].some(([q,n])=>over(from,5,q,n)))return null;
    return {base,end,runner,offset:from,frontier:from+5,half,readers:[{at:a+18,reg:3,src:1,plus:0}],records:[
        {offset:from,opcode:b(from),target:face,kind:"orient-live-map-player",params:[2,1],operands:[255,direction]},
        {offset:from+4,opcode:b(from+4),target:endHandler,kind:"end",params:[],operands:[]}],
        targets:[face,endHandler]};
}
module.exports={discover};
