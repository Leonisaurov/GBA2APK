"use strict";
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(a,n)=>(a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n);

// After the two separately scoped movement waits, clear one already
// matched flag, remove the native music override and let the game's own
// mixer decide whether to schedule a fade. No string or song-table reads.
function discover(rom,{stages,state,warp}={}){
    const {clear,walks}=stages??{};
    if(!clear||walks?.length!==2||!state||!warp)return null;
    const {base,end,runner,half}=clear,[first,last]=walks,{frontier:offset}=last;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM),b=p=>rom.readUInt8(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((x,i)=>x===null||h(p+i*2)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,value:w(at)}:null;
    };
    const target=p=>{const s=base+4*b(p);return s<end?w(s):0;};
    const match=(p,r)=>r?.offset===p&&r.opcode===b(p)&&r.target===target(p)&&(r.target&1);
    const scripts=[first,last];
    if(![first,last,state,warp].every(q=>q.base===base&&q.end===end&&q.runner===runner)||
        !fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||
        !fit(runner-16,136)||half!==state.half||!fit(half,22)||
        !fit(clear.offset,30)||first.offset!==clear.offset+3||first.offset!==clear.frontier||last.offset!==first.frontier||
        !scripts.every(q=>q.frontier===q.offset+10&&q.records?.length===2&&
            match(q.offset,q.records[0])&&match(q.offset+7,q.records[1])&&h(q.offset+8)===0&&
            q.records[0].kind==="apply-lifecycle-followup"&&q.records[1].kind==="wait-lifecycle-followup")||
        !fit(warp.offset,8)||warp.offset!==state.frontier||warp.records?.length!==1||!match(warp.offset,warp.records[0])||
        warp.records[0].kind!=="map-warp-explicit"||
        !match(clear.offset,clear.records?.[0])||clear.records[0].kind!=="bit-clear"||
        target(offset)!==clear.records[0].target||b(offset)!==clear.records[0].opcode)return null;
    const map=last.stream?.object,id=h(last.offset+1);
    if(!map||id<1||id>254||map.id!==id||h(first.offset+1)!==255||
        map.mapGroup!==warp.destination?.group||map.mapNumber!==warp.destination?.number||
        !ram(map.mapSlot,4)||(map.mapSlot&3))return null;
    const flag=h(offset+1),old=state.records?.filter(q=>q.kind==="bit-set"&&q.operands?.[0]===flag);
    if(old?.length!==1||!fit(old[0].offset,3)||old[0].offset<state.offset||old[0].offset+3>state.frontier||
        !match(old[0].offset,old[0])||h(old[0].offset+1)!==flag||flag===h(clear.offset+1))return null;
    const a=target(offset)-1,setFlag=old[0].target-1,andMask=bl(a+10),orMask=bl(setFlag+10);
    if(![a,setFlag].every(p=>eq(p,[0xb500])&&bl(p+2)===half&&eq(p+6,[0x0400,0x0c00])&&
            eq(p+14,[0x2000,0xbc02,0x4708]))||
        !fit(bl(andMask+8),2)||bl(andMask+8)!==bl(orMask+8)||![andMask,orMask].every(p=>
            eq(p,[0xb510,0x0400,0x0c04,0x1c20])&&eq(p+12,[0x1c02,0x2a00,0xd006,0x2007,0x4020,0x2101,0x4081,0x7810])&&
            eq(p+32,[0x2000,0xbc10,0xbc02,0x4708]))||
        !eq(andMask+28,[0x4388,0x7010])||!eq(orMask+28,[0x4301,0x7011]))return null;
    const songAt=offset+3,resumeAt=offset+6,song=target(songAt)-1,r=target(resumeAt)-1,
        persist=bl(song+10),save=lit(persist,1),mode=lit(r+2,0),resume=bl(r+16);
    if(new Set([a,song,r]).size!==3||h(songAt+1)!==0||
        !eq(song,[0xb500])||bl(song+2)!==half||!eq(song+6,[0x0400,0x0c00])||
        !eq(song+14,[0x2000,0xbc02,0x4708])||!save||save.value!==map.mapSlot||
        !eq(persist+2,[0x6809,0x8588,0x4770])||
        !mode||!ram(mode.value,1)||!eq(r,[0xb500])||
        !eq(r+4,[0x7800,0x3802,0x0600,0x0e00,0x2801,0xd901])||
        !eq(r+20,[0x2000,0xbc02,0x4708]))return null;
    const cur=bl(resume+2),mapSong=bl(resume+12),fade=bl(resume+34),current=lit(cur,0),mapSlot=lit(mapSong+2,0),
        adapt=bl(mapSong+8),world=bl(adapt+22),transition=bl(warp.records[0].target-1+110),
        checker=bl(transition+6),core=bl(checker+2),warpAdapt=bl(core+4),
        fadeReset=bl(fade+14),songSlot=lit(fade+18,1),ticks=lit(fade+24,0),stateSlot=lit(fade+28,1);
    if(!eq(resume,[0xb510,null,null,0x1c04,0x0424,0x0c24,null,null,0x0400,0x0c00,0x4284,0xd006,
            null,null,0x0400,0x0c00,0x2108,null,null,0xbc10,0xbc01,0x4700])||bl(resume+24)!==mapSong||
        !current||(current.value&1)||!ram(current.value,5)||!eq(cur+2,[0x8800,0x4770])||
        mapSlot?.value!==save.value||!eq(mapSong,[0xb500])||!eq(mapSong+4,[0x6800,0x3004])||
        !eq(mapSong+12,[0x0400,0x0c00,0xbc02,0x4708])||adapt!==warpAdapt||
        !eq(adapt,[0xb500,0x1c01,0x2000,0x5608,0x0400,0x0c00,0x7849,0x0609,0x1609,0x0409,0x0c09])||
        !eq(adapt+26,[0x8a00,0xbc02,0x4708])||!eq(world,[0x0400,0x0409])||
        !eq(world+6,[0x0b80,0x1880,0x6800,0x0b89,0x1809,0x6808,0x4770])||
        songSlot?.value!==current.value||ticks?.value!==current.value+2||stateSlot?.value!==current.value+4||
        lit(fadeReset+22,0)?.value!==current.value||lit(fadeReset+28,0)?.value!==ticks.value||
        lit(fadeReset+32,1)?.value!==stateSlot.value||
        !eq(fade,[0xb510,0x1c04,0x1c08,0x0424,0x0c24,0x0600,0x0e00])||
        !eq(fade+20,[0x2000,0x8008])||!eq(fade+26,[0x8004])||
        !eq(fade+30,[0x2006,0x7008,0xbc10,0xbc01,0x4700])||
        !eq(fadeReset+24,[0x2100,0x8001])||!eq(fadeReset+30,[0x8001])||
        !eq(fadeReset+34,[0x2005,0x7008,0xbc10,0xbc01,0x4700]))return null;
    if([[base,end-base],[runner-16,136],[half,22],[first.offset,10],[last.offset,10],
        [a,20],[setFlag,20],[andMask,40],[orMask,40],[song,20],[r,26],[persist,8],[resume,44],[cur,6],
        [mapSong,20],[adapt,32],[world,20],[fade,40],[fadeReset,44],...[save,mode,current,mapSlot,songSlot,ticks,stateSlot].map(x=>[x.at,4])]
        .some(([p,n])=>over(offset,7,p,n)))return null;
    const rec=(offset,kind,params,operands)=>({offset,opcode:b(offset),target:target(offset),kind,params,operands});
    return {base,end,runner,offset,frontier:resumeAt+1,half,targets:[a|1,song|1,r|1],
        records:[rec(offset,"bit-clear",[2],[flag]),rec(songAt,"set-map-music-override",[2],[0]),
            rec(resumeAt,"resume-native-map-music",[],[])]};
}
module.exports={discover};
