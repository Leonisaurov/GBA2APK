"use strict";
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(a,n)=>(a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n);
// This is an atomic continuation, not a request to run the old context
// during a map load or to force its lock to clear. The original native
// scheduler witnesses authorize only these consecutive zero-operand rows.
function discover(rom,{warp,catalog}={}){
    if(!warp||!catalog?.opcodes?.get||!catalog?.kinds?.get)return null;
    const {base,end,runner,offset:from,frontier:offset,records:earlier}=warp;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const b=p=>rom.readUInt8(p-ROM),h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const eq=(p,v)=>!(p&1)&&fit(p,v.length*2)&&v.every((x,i)=>h(p+2*i)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,i)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|i<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,value:w(at)}:null;
    };
    if(!fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||
        !fit(runner-16,136)||offset!==from+8||!fit(from,11)||earlier?.length!==1||
        !eq(runner+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20])||
        !eq(bl(runner+106),[0x4708]))return null;
    const target=p=>base+4*b(p)<end?w(base+4*b(p)):0;
    const q=earlier[0];
    if(q?.kind!=="map-warp-explicit"||q.offset!==from||q.opcode!==b(from)||q.target!==target(from)||
        !(q.target&1)||q.params?.length!==5||q.params.some((x,i)=>x!==[1,1,1,2,2][i])||
        q.operands?.length!==5||q.operands.some((v,i)=>(i<3?(v&255):v)!==(i<3?b(from+1+i):h(from+4+2*(i-3)))))return null;
    const start=q.target-1,wait=target(offset)-1,rel=target(offset+1)-1,stop=target(offset+2)-1;
    if([wait,rel,stop].some(x=>x&1)||new Set([start,wait,rel,stop]).size!==4)return null;
    const relRole=catalog.kinds.get(b(offset+1)),stopRole=catalog.opcodes.get(b(offset+2));
    if(relRole?.kind!=="release"||relRole.target!==rel+1||relRole.params?.length!==0||
        stopRole?.kind!=="end"||stopRole.target!==stop+1||stopRole.arity!==0)return null;
    const mark=bl(wait+2),state=lit(mark,1),endNative=bl(stop+2);
    if(!eq(wait,[0xb500])||!eq(wait+6,[0x2001,0xbc02,0x4708])||
        !state||!ram(state.value,1)||!eq(mark+2,[0x2001,0x7008,0x4770])||
        !eq(stop,[0xb500])||!eq(stop+6,[0x2000,0xbc02,0x4708])||
        !eq(endNative,[0x2100,0x7041,0x6081,0x4770]))return null;
    // The script-wrapper scheduler is nearby, but not fixed at an offset.
    // Revalidate both of its literal RAM objects, real runner and resume.
    const scheds=[];
    for(let p=Math.max(ROM+0xc0,mark-0x200);p<=mark+0x200;p+=2){
        if(!eq(p,[0xb510])||lit(p+2,4)?.value!==state.value||
            !eq(p+4,[0x7820,0x2802,0xd014,0x2801,0xd012])||bl(p+20)!==runner||
            !eq(p+24,[0x0600,0x2800,0xd006,0x2001,0xe009])||
            !eq(p+44,[0x2002,0x7020])||!eq(p+52,[0x2000,0xbc10,0xbc02,0x4708]))continue;
        const set=bl(p+14),clear=bl(p+48),ctx=lit(p+18,0),lock=lit(set,1),lockClear=lit(clear,1);
        if(!ctx||!ram(ctx.value,100)||(ctx.value&3)||!lock||!ram(lock.value,1)||lock.value===state.value||
            over(ctx.value,100,state.value,1)||over(ctx.value,100,lock.value,1)||lockClear?.value!==lock.value||
            !eq(set+2,[0x2001,0x7008,0x4770])||!eq(clear+2,[0x2000,0x7008,0x4770]))continue;
        scheds.push({p,set,clear,ctx,lock,lockClear,slot:lit(p+2,4)});
    }
    if(scheds.length!==1)return null;
    const {p,set,clear,ctx,lock,lockClear,slot}=scheds[0];
    const switches=[];
    for(let q=mark+8;q<=mark+0x100;q+=2){
        if(eq(q,[0xb500])&&lit(q+2,1)?.value===state.value&&eq(q+4,[0x2000,0x7008])&&bl(q+8)===set&&
            eq(q+12,[0xbc01,0x4700]))switches.push(q);
    }
    if(switches.length!==1)return null;
    const resume=switches[0],unlock=bl(rel+2),reset=bl(rel+40),actorLit=lit(rel+28,1),actorReset=lit(reset+4,5);
    if(!eq(rel,[0xb500])||!eq(rel+6,[0x20ff,0x2100,0x2200])||!fit(bl(rel+12),2)||
        !eq(rel+16,[0x1c01,0x0609,0x0e09,0x00c8,0x1840,0x0080])||
        !actorLit||!ram(actorLit.value,576)||(actorLit.value&3)||actorReset?.value!==actorLit.value||
        !eq(rel+30,[0x1840])||!fit(bl(rel+32),2)||!fit(bl(rel+36),2)||
        !eq(rel+44,[0x2000,0xbc02,0x4708])||!eq(reset,[0xb530,0x2400])||
        !eq(reset+6,[0x00e0,0x1900,0x0080,0x1941,0x7808,0x07c0,0x2800,0xd002,0x1c08])||
        !fit(bl(reset+24),2)||!eq(reset+28,[0x1c60,0x0600,0x0e04,0x2c0f,0xd9ef,0xbc30,0xbc01,0x4700])||
        !eq(unlock,[0xb500])||!fit(bl(unlock+2),2)||!eq(unlock+6,[0x2000,0x2101])||!fit(bl(unlock+10),2)||
        !ram(lit(unlock+14,1)?.value,1)||!eq(unlock+16,[0x2000,0x7008,0xbc01,0x4700]))return null;
    // The warped path establishes the same lock in its original native
    // transition routine. This ties this tail to that exact scheduler.
    const transition=bl(start+110);
    if(!fit(start,128)||!eq(transition,[0xb500])||bl(transition+2)!==set)return null;
    if([[base,end-base],[runner-16,136],[start,128],[transition,42],[wait,12],[rel,50],[stop,12],
        [mark,8],[endNative,8],[resume,16],[p,60],[set,8],[clear,8],[reset,44],[unlock,24],
        ...[state,ctx,lock,lockClear,slot,actorLit,actorReset,lit(resume+2,1)].map(x=>[x.at,4])]
        .some(([a,n])=>over(from,11,a,n)))return null;
    const records=["wait-script-state","release-map-actors","end"].map((kind,i)=>({
        offset:offset+i,opcode:b(offset+i),target:target(offset+i),kind,params:[],operands:[]
    }));
    return {base,end,runner,offset,frontier:offset+3,records,targets:records.map(r=>r.target)};
}
module.exports={discover};
