"use strict";
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(n,z)=>Number.isInteger(n)&&((n>=0x02000000&&n<=0x02040000-z)||(n>=0x03000000&&n<=0x03008000-z));

// Only a caller that installed the original direct MESSAGE and its exact
// same-owner MESSAGE_WAIT may publish these two additional records.
function discover(rom,rows){
    const out=[],seen=new Set();
    if(!Array.isArray(rows)||rows.length>256)return out;
    const ok=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>=0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM),byte=p=>rom.readUInt8(p-ROM);
    const eq=(p,a)=>!(p&1)&&ok(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const call=p=>ok(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!ok(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return ok(at,4)?{at,v:w(at)}:null;
    };
    const halfReader=[0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770],
        wordReader=[0xb570,0x1c03,0x6898,0x7806,0x3001,0x6098,0x7805,0x1c42,0x609a,0x7844,0x1c51,
            0x6099,0x7850,0x3101,0x6099,0x0200,0x1900,0x0200,0x1940,0x0200,0x1980,0xbc70,0xbc02,0x4708];
    for(let i=0;i<rows.length;i++){
        const {direct,parent,source,handler,runner,base,end,wait,priorDelay}=rows[i],offset=parent+6;
        if(direct!==true||!ok(parent,10)||!ok(source,1)||source!==w(parent+1)||
            !wait||wait.offset!==parent+5||!priorDelay||priorDelay.kind!=="wait-frames"||
            !ok(priorDelay.offset,3)||priorDelay.offset>=parent||
            (base&3)||(end&3)||end-base<128||end-base>1024||!ok(base,end-base))continue;
        const rec=(p,kind,params,operands)=>{
            const opcode=byte(p),slot=base+4*opcode;
            if(slot>=end)return null;
            const target=w(slot);
            return target&1&&ok(target-1,2)?{offset:p,opcode,target,kind,params,operands}:null;
        };
        const msg=rec(parent,"direct-message",[4],[source]),waitRow=rec(wait.offset,"message-wait",[],[]),
            delay=rec(offset,"wait-frames",[2],[h(offset+1)]),release=rec(offset+3,"release-all",[],[]);
        if(msg?.target!==handler+1||waitRow?.target!==wait.target||waitRow?.opcode!==wait.opcode||
            delay?.target!==priorDelay.target||delay?.opcode!==priorDelay.opcode||
            byte(priorDelay.offset)!==delay.opcode||!release)continue;
        const d=delay.target-1,wf=waitRow.target-1,releaseWrapper=release.target-1,
            msgWord=call(handler+4),display=call(handler+14),busy=lit(display+4,4);
        if(!eq(handler,[0xb510,0x1c04])||!eq(msgWord,wordReader)||
            !eq(handler+8,[0x2800,0xd100,0x6e60])||!eq(handler+18,[0x2000,0xbc10,0xbc02,0x4708])||
            !eq(display,[0xb510,0x1c01])||!busy||!ram(busy.v,1)||busy.v!==wait.busy||
            !eq(display+6,[0x7820,0x2800,0xd109,0x1c08])||!ok(call(display+14),2)||
            !eq(display+18,[0x2002,0x7020,0x2001,0xe003])||!eq(display+32,[0x2000,0xbc10,0xbc02,0x4708]))continue;
        if(!eq(runner,[0xb510,0x1c04,0x7860,0x2801,0xd019])||
            !eq(runner+12,[0xdc02,0x2800,0xd00e,0xe030,0x2802,0xd12e,0x6860,0x2800,0xd00d])||
            !eq(call(runner+30),[0x4700])||!eq(runner+34,[0x0600,0x0e00,0x2801,0xd125,0x7060])||
            !eq(runner+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20])||
            !eq(call(runner+106),[0x4708])||!eq(runner-16,[0x2202,0x7042,0x6041,0x4770]))continue;
        const waitTag=lit(wf+2,1),native=waitTag?.v-1,nativeBusy=lit(native+2,0);
        if(!eq(wf,[0xb500])||waitTag?.v!==wait.yieldTarget||!(waitTag?.v&1)||
            call(wf+4)!==runner-16||!eq(wf+8,[0x2001,0xbc02,0x4708])||
            !eq(native,[0xb500])||nativeBusy?.v!==busy.v||
            !eq(native+4,[0x7800,0x2800,0xd004,0x2000,0xe003,0])||
            !eq(native+20,[0x2001,0xbc02,0x4708]))continue;
        const half=call(d+4),timer=lit(d+8,1),delayTag=lit(d+12,1),tick=delayTag?.v-1,tickTimer=lit(tick+2,1);
        if(!eq(d,[0xb510,0x1c04])||!eq(half,halfReader)||!timer||(timer.v&1)||!ram(timer.v,2)||
            over(timer.v,2,busy.v,1)||!eq(d+10,[0x8008])||!eq(d+14,[0x1c20])||
            call(d+16)!==runner-16||!eq(d+20,[0x2001,0xbc10,0xbc02,0x4708])||
            !(delayTag?.v&1)||tickTimer?.v!==timer.v||!eq(tick,[0xb500])||
            !eq(tick+4,[0x8808,0x3801,0x8008,0x0400,0x2800,0xd003,0x2000,0xe002])||
            !eq(tick+24,[0x2001,0xbc02,0x4708]))continue;
        const releaseBody=call(releaseWrapper+2),cleanup=call(releaseBody+2),restore=call(releaseBody+10),
            busyReset=lit(releaseBody+14,1),taskCallback=lit(cleanup+2,0),findTask=call(cleanup+4),
            destroyTask=call(cleanup+16),findArena=lit(findTask+6,1),destroyArena=lit(destroyTask+6,4);
        if(!eq(releaseWrapper,[0xb500])||!eq(releaseWrapper+6,[0x2000,0xbc02,0x4708])||
            !eq(releaseBody,[0xb500])||!eq(releaseBody+6,[0x2000,0x2101])||busyReset?.v!==busy.v||
            !eq(releaseBody+16,[0x2000,0x7008,0xbc01,0x4700])||
            !eq(restore,[0xb530,0x1c0c,0x0600,0x0e05,0x0624,0x0e24])||
            !eq(cleanup,[0xb500])||!(taskCallback?.v&1)||!ok(taskCallback.v-1,2)||
            !eq(cleanup+8,[0x0600,0x0e00,0x28ff,0xd001])||!eq(cleanup+20,[0xbc01,0x4700])||
            !findArena||!ram(findArena.v,640)||(findArena.v&3)||destroyArena?.v!==findArena.v||
            !eq(findTask,[0xb500,0x1c03,0x2200])||
            !eq(findTask+8,[0x7908,0x2801,0xd108,0x6808,0x4298,0xd105,0x0610,0x0e00,0xe007])||
            !eq(findTask+32,[0x3128,0x3201,0x2a0f,0xddef,0x20ff,0xbc02,0x4708])||
            !eq(destroyTask,[0xb510,0x0600,0x0e00])||
            !eq(destroyTask+8,[0x0081,0x1809,0x00c9,0x190a,0x7910,0x2800,0xd029,0x2000,0x7110]))continue;
        const forbidden=[[base,end-base],[runner-16,136],[handler,26],[display,40],[wf,14],[native,26],
            [d,28],[tick,30],[half,22],[msgWord,48],[releaseWrapper,12],[releaseBody,24],
            [cleanup,24],[restore,12],[findTask,46],[destroyTask,28],[taskCallback.v-1,2]];
        [busy,waitTag,nativeBusy,timer,delayTag,tickTimer,busyReset,taskCallback,findArena,destroyArena]
            .forEach(x=>forbidden.push([x.at,4]));
        if(forbidden.some(([p,n])=>over(parent,10,p,n)||over(source,1,p,n))||over(source,1,parent,10))continue;
        const proof={offset,predecessor:wait.offset,parent,runner,base,end,frontier:offset+4,
            records:[delay,release],targets:[delay.target,delayTag.v,release.target],busy:busy.v};
        const key=JSON.stringify(proof);
        if(!seen.has(key)){seen.add(key);out.push(proof);}
    }
    return out;
}
module.exports={discover};
