"use strict";
const find=require("./halfword-candidates"),ROM=0x08000000;
const ram=(n,z)=>Number.isInteger(n)&&((n>=0x02000000&&n<=0x02040000-z)||(n>=0x03000000&&n<=0x03008000-z));
const over=(a,n,b,m)=>a<b+m&&b<a+n;

// The caller supplies only frontiers of coordinate-owned SPECIAL commands.
// This scanner identifies the following bounded native effects, but does
// not grant script bytes or message data before the caller installs that
// predecessor's actual original-site guard.
function discover(rom,rows){
    const found=[];
    if(!Array.isArray(rows)||!rows.length||rows.length>256)return found;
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
    let modePairs=null;
    function modeOwners(previous,current){
        if(modePairs===null){
            modePairs=new Set();
            const stores=find(rom,0xffff,0x800d,0xc0+8,rom.length-8);
            for(let i=0;i<stores.length;i++){
                const a=ROM+stores[i]-8;
                const old=lit(a,2),now=lit(a+2,1);
                if(!old||!now||!eq(a+4,[0x8808,0x8010,0x800d,0xbc30,0xbc01,0x4700])||
                    !ram(now.v,4)||(now.v&1)||old.v!==now.v+2||
                    over(old.at,4,a,16)||over(now.at,4,a,16))continue;
                modePairs.add(old.v+":"+now.v);
            }
        }
        return modePairs.has(previous+":"+current);
    }
    for(let i=0;i<rows.length;i++){
        const {offset,runner,base,end}=rows[i];
        if(!ok(offset,14)||(base&3)||(end&3)||end-base<128||end-base>1024||!ok(base,end-base)||
            !eq(runner,[0xb510,0x1c04,0x7860,0x2801,0xd019])||
            !eq(runner+12,[0xdc02,0x2800,0xd00e,0xe030,0x2802,0xd12e,0x6860,0x2800,0xd00d])||
            !eq(call(runner+30),[0x4700])||!eq(runner+34,[0x0600,0x0e00,0x2801,0xd125,0x7060])||
            !eq(runner+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20])||
            !eq(call(runner+106),[0x4708])||!eq(runner-16,[0x2202,0x7042,0x6041,0x4770]))continue;
        const record=(p,kind,params,operands)=>{
            const opcode=byte(p),slot=base+4*opcode;
            if(slot>=end)return null;
            const target=w(slot);
            return target&1&&ok(target-1,2)?{offset:p,opcode,target,kind,params,operands}:null;
        };
        const mode=record(offset,"mode-history",[1],[byte(offset+1)]),
            wait=record(offset+2,"wait-frames",[2],[h(offset+3)]),
            music=record(offset+5,"song-request",[2,1],[h(offset+6),byte(offset+8)]),
            message=record(offset+9,"direct-message",[4],[w(offset+10)]);
        if(!mode||!wait||!music||!message||music.operands[1]>1)continue;
        const a=mode.target-1,b=wait.target-1,c=music.target-1,d=message.target-1,
            prev=lit(a,2),cur=lit(a+2,3);
        if(!prev||!cur||(cur.v&1)||!ram(cur.v,4)||prev.v!==cur.v+2||
            !eq(a+4,[0x8819,0x8011,0x6881,0x780a,0x801a,0x3101,0x6081,0x2000,0x4770])||
            !modeOwners(prev.v,cur.v))continue;
        const half=call(b+4),delay=lit(b+8,1),yieldTag=lit(b+12,1),native=yieldTag?.v-1,nativeDelay=lit(native+2,1);
        if(!eq(b,[0xb510,0x1c04])||!eq(half,halfReader)||!delay||(delay.v&1)||!ram(delay.v,2)||
            delay.v===prev.v||delay.v===cur.v||!eq(b+10,[0x8008])||!eq(b+14,[0x1c20])||
            call(b+16)!==runner-16||!eq(b+20,[0x2001,0xbc10,0xbc02,0x4708])||
            !(yieldTag?.v&1)||nativeDelay?.v!==delay.v||!eq(native,[0xb500])||
            !eq(native+4,[0x8808,0x3801,0x8008,0x0400,0x2800,0xd003,0x2000,0xe002])||
            !eq(native+24,[0x2001,0xbc02,0x4708]))continue;
        const modeState=lit(c+22,0),persist=call(c+42),request=call(c+48),
            save=lit(persist,1),song=lit(request,1),ticks=lit(request+4,1),pending=lit(request+10,1);
        if(!eq(c,[0xb530,0x1c04])||call(c+4)!==half||
            !eq(c+8,[0x0400,0x0c01,0x1c0d,0x68a0,0x7802,0x3001,0x60a0])||!modeState||!ram(modeState.v,1)||
            !eq(c+24,[0x7800,0x3802,0x0600,0x0e00,0x2801,0xd907,0x2a01,0xd102,0x1c08])||
            !eq(c+46,[0x1c28])||!eq(c+52,[0x2000,0xbc30,0xbc02,0x4708])||
            !save||(save.v&3)||!ram(save.v,4)||!eq(persist+2,[0x6809,0x8588,0x4770])||
            !song||(song.v&1)||!ram(song.v,5)||ticks?.v!==song.v+2||pending?.v!==song.v+4||
            !eq(request+2,[0x8008])||!eq(request+6,[0x2000,0x8008])||
            !eq(request+12,[0x2001,0x7008,0x4770]))continue;
        const word=call(d+4),text=message.operands[0],display=call(d+14);
        if(!eq(d,[0xb510,0x1c04])||!eq(word,wordReader)||
            !eq(d+8,[0x2800,0xd100,0x6e60])||!ok(display,2)||
            !eq(d+18,[0x2000,0xbc10,0xbc02,0x4708])||!ok(text,1))continue;
        const code=[[a,22],[b,28],[c,60],[d,26],[native,20],[native+24,6],[half,22],[word,48],
            [persist,8],[request,18],[runner-16,136]];
        const pools=[prev,cur,delay,yieldTag,nativeDelay,modeState,save,song,ticks,pending];
        if(code.some(([p,n],j)=>code.slice(j+1).some(([q,m])=>over(p,n,q,m)))||
            pools.some(({at})=>code.some(([p,n])=>over(at,4,p,n)))||
            code.some(([p,n])=>over(offset,14,p,n)||over(base,end-base,p,n)||over(text,1,p,n))||
            pools.some(({at})=>over(offset,14,at,4)||over(base,end-base,at,4)||over(text,1,at,4))||
            over(offset,14,base,end-base)||over(text,1,offset,14)||over(text,1,base,end-base))continue;
        mode.reads=[{at:a+10,reg:2,src:1,plus:0}];
        music.reads=[{at:c+16,reg:2,src:0,plus:0}];
        found.push({offset,frontier:message.offset,runner,base,end,records:[mode,wait,music],
            targets:[mode.target,wait.target,music.target,yieldTag.v],
            messageCandidate:{offset:message.offset,opcode:message.opcode,target:message.target,source:text,runner}});
    }
    return found;
}
module.exports={discover};
