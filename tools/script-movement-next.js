"use strict";
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(p,n)=>(p>=0x02000000&&p<=0x02040000-n)||(p>=0x03000000&&p<=0x03008000-n);

// A completed, independently proved APPLY/WAIT pair may lead to a
// scoped sound command. Its successor is only a fresh movement request:
// do not recycle the preceding actor action or grant native audio data.
function discover(rom,rows){
    const out=[];
    if(!Array.isArray(rows)||rows.length>256)return out;
    const ok=(p,n)=>Number.isInteger(p)&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM),byte=p=>rom.readUInt8(p-ROM);
    const eq=(p,a)=>!(p&1)&&ok(p,a.length*2)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return ok(at,4)?{at,v:w(at)}:null;
    };
    for(let i=0;i<rows.length;i++){
        const {previous,runner,base,end,next}=rows[i]??{};
        const apply=previous?.apply?.address,wait=previous?.wait?.address,sound=wait+3;
        if(previous?.kind!=="offline-structure-only"||previous.object?.id!==255||
            previous.movement?.role!=="single-counted-sprite-action-then-terminal"||
            wait!==apply+7||!ok(apply,13)||(base&3)||(end&3)||!ok(base,end-base)||end-base<128||end-base>1024||
            !eq(runner,[0xb510,0x1c04,0x7860,0x2801,0xd019])||
            !eq(runner+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20])||
            !eq(bl(runner+106),[0x4708]))continue;
        const handler=p=>{
            const slot=base+4*byte(p);
            if(slot>=end)return -1;
            const v=w(slot);
            return v&1&&ok(v-1,2)?v:-1;
        };
        if(handler(apply)!==previous.apply.handler||handler(wait)!==previous.wait.handler||
            h(apply+1)!==previous.object.id||w(apply+3)!==previous.movement.start||h(wait+1)!==0)continue;
        const half=previous.readers?.half,opcode=byte(sound),target=handler(sound),a=target-1,
            play=bl(a+10),driver=bl(play+24),mode=lit(play+6,0),status=lit(play+14,0),
            songs=lit(driver+4,2),players=lit(driver+6,1),id=h(sound+1);
        if(!eq(half,[0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770])||
            !eq(a,[0xb500])||bl(a+2)!==half||!eq(a+6,[0x0400,0x0c00])||
            !eq(a+14,[0x2000,0xbc02,0x4708])||
            !eq(play,[0xb500,0x0400,0x0c01])||
            !mode||!status||!ram(mode.v,1)||!ram(status.v,1)||mode.v===status.v||
            !eq(play+8,[0x7800,0x2800,0xd106])||!eq(play+16,[0x7800,0x2802,0xd002,0x1c08])||
            !eq(play+28,[0xbc01,0x4700])||!eq(driver,[0xb500,0x0400])||
            !eq(driver+8,[0x0b40,0x1840,0x8883,0x0059,0x18c9,0x0089,0x1889,0x680a,0x6801,0x1c10])||
            !ok(bl(driver+28),2)||!eq(driver+32,[0xbc01,0x4700])||
            !songs||!players||(songs.v&3)||(players.v&3)||!ok(songs.v,8)||!ok(players.v,12)||songs.v===players.v||
            !ok(songs.v+8*id,8))continue;
        const code=[[runner,120],[half,22],[a,20],[play,32],[driver,36],[base,end-base]];
        if(code.some(([p,n])=>over(sound,3,p,n)||over(songs.v+8*id,8,p,n))||
            [mode,status,songs,players].some(x=>over(sound,3,x.at,4)||over(songs.v+8*id,8,x.at,4))||
            over(sound,3,songs.v+8*id,8)||over(sound,3,previous.movement.start,2))continue;
        const entry={offset:sound,predecessor:wait,runner,base,end,frontier:sound+3,
            records:[{offset:sound,opcode,target,kind:"sound-effect",params:[2],operands:[id]}],targets:[target]};
        const a2=sound+3,w2=a2+7;
        if(ok(a2,10)&&handler(a2)===previous.apply.handler&&handler(w2)===previous.wait.handler&&
            h(a2+1)===previous.object.id&&h(w2+1)===0){
            const candidate=w(a2+3);
            if(ok(candidate,2)&&!over(candidate,2,a2,10)&&!over(candidate,2,sound,3)&&
                !over(candidate,2,previous.movement.start,2)){
                entry.movementRequest={apply:a2,wait:w2,runner,base,end};
                if(next?.kind==="offline-structure-only"&&next.apply?.address===a2&&next.wait?.address===w2&&
                    next.apply.handler===previous.apply.handler&&next.wait.handler===previous.wait.handler&&
                    next.object?.id===previous.object.id&&next.movement?.start===candidate&&next.movement.end===candidate+2&&
                    ["single-counted-sprite-action-then-terminal","single-native-effect-action-then-terminal"].includes(next.movement.role)&&
                    next.task?.callback===previous.task.callback&&next.action?.staticCallers)
                    entry.next=next;
            }
        }
        out.push(entry);
    }
    return out;
}
module.exports={discover};
