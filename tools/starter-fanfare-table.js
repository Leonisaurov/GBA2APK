"use strict";
const R=0x08000000,hex=n=>"0x"+(n>>>0).toString(16);
const ram=(p,n)=>(p>=0x02000000&&p<=0x02040000-n)||(p>=0x03000000&&p<=0x03008000-n);
const overlaps=(p,n,q,m)=>p<q+m&&q<p+n;

// Only cells reaching the first match and the same selected-row reads from
// the independently admitted script request. Audio streams are not grants.
function discover(rom,{reward,firstReader}={},isProtected=()=>false){
    const {base,end,offset,frontier,half,records,fanfare}=reward??{};
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=R+0xc0&&p<=R+rom.length-n;
    const b=p=>rom.readUInt8(p-R),h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R);
    const eq=(p,...a)=>!(p&1)&&fit(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    const play=records?.[4],wait=records?.[5];
    const owns=r=>r&&fit(r.offset,1)&&r.opcode===b(r.offset)&&base+4*r.opcode<end&&r.target===w(base+4*r.opcode)&&(r.target&1);
    if(reward?.kind!=="starter-reward-suffix"||reward.give?.kind!=="starter-give-native"||reward.give.frontier!==offset||
        records?.length!==6||!fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||
        !fit(offset,19)||frontier!==offset+19||!owns(play)||!owns(wait)||
        play.kind!=="play-starter-fanfare"||wait.kind!=="wait-starter-fanfare"||
        play.offset!==offset+15||wait.offset!==offset+18||play.params?.length!==1||play.params[0]!==2||
        play.operands?.length!==1||wait.params?.length!==0||wait.operands?.length!==0)return null;
    const song=h(play.offset+1),wrapper=play.target-1,lookup=bl(wrapper+10),inner=bl(lookup+20),enqueue=bl(lookup+24),
        table=lit(lookup+8,2),waitWrapper=wait.target-1;
    if(!song||song!==play.operands[0]||song!==fanfare?.song||lookup!==fanfare.lookup||table?.v!==fanfare.table||
        !table||(table.v&3)||!fit(table.v,56)||
        !eq(wrapper,0xb500)||bl(wrapper+2)!==half||!eq(wrapper+6,0x0400,0x0c00)||!eq(wrapper+14,0x2000,0xbc02,0x4708)||
        !eq(lookup,0xb500,0x0400,0x0c03,0x2100)||!eq(lookup+10,0x8810,0x4298,0xd109,0x0608,0x0e00)||
        !eq(lookup+28,0xe00b)||!eq(lookup+36,0x3204,0x3101,0x290d,0xd9ee,0x2000)||
        bl(lookup+46)!==inner||bl(lookup+50)!==enqueue||
        !eq(lookup+54,0xbc01,0x4700)||!eq(waitWrapper,0xb500)||lit(waitWrapper+2,1)?.v!==fanfare.poll||
        bl(waitWrapper+4)!==fanfare.mode2||!eq(fanfare.mode2,0x2202,0x7042,0x6041,0x4770))return null;
    const fallback=lit(inner+6,0),counter0=lit(inner+14,1),counter=lit(inner+46,2),player=lit(inner+32,0),
        mirror=lit(inner+38,0),stop=bl(inner+34),start=bl(inner+52),task=lit(enqueue+2,4)?.v;
    if(!fallback||!counter||!counter0||!player||!mirror||!ram(fallback.v,1)||!ram(counter.v,2)||(counter.v&1)||
        counter0.v!==counter.v||!ram(player.v,64)||(player.v&3)||mirror.v!==table.v||
        !eq(inner,0xb510,0x0600,0x0e04)||!eq(inner+8,0x7800,0x2802,0xd108)||
        !eq(inner+16,0x20ff,0x8008,0xe010)||!fit(stop,2)||!fit(start,2)||
        !eq(inner+40,0x00a1,0x1809,0x8808)||!eq(inner+48,0x8849,0x8011)||
        !eq(inner+56,0xbc10,0xbc01,0x4700)||task!==fanfare.task||!(task&1)||
        !eq(task-1,0xb510,0x0600,0x0e04)||lit(task-1+6,1)?.v!==counter.v||
        !eq(task-1+8,0x8808,0x2800,0xd004,0x3801,0x8008,0xe007)||
        lit(task-1+24,0)?.v!==player.v||!fit(bl(task-1+26),2)||!fit(bl(task-1+32),2))return null;
    const ids=Array.from({length:14},(_,i)=>h(table.v+4*i)),index=ids.indexOf(song),row=table.v+4*index;
    if(index<0||ids.lastIndexOf(song)!==index||row!==fanfare.row)return null;
    const duration=h(row+2);
    if(!duration||duration>0x7fff)return null;
    const scan=ids.slice(0,index+1).map((value,i)=>({at:table.v+4*i,value})),used=[...scan,{at:row+2,value:duration}];
    const spans=[[base,end-base],[offset,19],[wrapper,20],[waitWrapper,14],[lookup,58],[inner,62],[start,36],[stop,2],
        [task-1,42],[enqueue,32],...[table,fallback,counter,counter0,player,mirror].map(x=>[x.at,4])];
    // The initial straight-line block can have its first halfword lowered
    // by the earlier exact literal-field reader. This is not permission to
    // republish that byte pair: the rooted entry retains its guarded body,
    // while the separately emitted loop block starts at index 1.
    let delegatedFirst=null;
    if(firstReader!==undefined){
        const site=lookup+10, address=table.v, width=2, value=ids[0],
            body=`if (R[2] == ${hex(address)}u) { R[0] = ${hex(value)}u; } else { R[0] = gba_ldrh(R[2]+0); }`;
        if(index<=0||firstReader?.site!==site||firstReader?.body!==body||isProtected(address,width)!==true)return null;
        delegatedFirst={site,address,width,value,body};
    }
    if(used.some(c=>((!delegatedFirst||c.at!==delegatedFirst.address)&&isProtected(c.at,2)!==false)||
        spans.some(([a,n])=>overlaps(c.at,2,a,n))))return null;
    return {kind:"starter-fanfare-table",reward,table:table.v,index,row,song,duration,scan,counter:counter.v,player:player.v,start,
        delegatedFirst,load:[lookup+10,inner+44,inner+48],lookupLink:(wrapper+14)|1,matchLink:(lookup+24)|1};
}

// The later stock pair may reuse an already published table, not claim
// new cartridge cells. Re-check the exact old bytes and native chain against
// its emitted receipt, and tie this occurrence to the distinct mixed text.
function discoverRival(rom,{removal,first,mixed}={},isProtected=()=>false){
    const d=removal?.dialogue,r=d?.reward,prior=first?.reward,direct=d?.direct,witness=removal?.followup?.message,
        message=d?.records?.[6],messageWait=d?.records?.[7],ctx=removal?.ctx,offset=d?.frontier;
    const {base,end,runner}=d??{};
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=R+0xc0&&p<=R+rom.length-n;
    const b=p=>rom.readUInt8(p-R),h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R);
    if(removal?.kind!=="rival-removal-state-proof"||d?.kind!=="starter-rival-dialogue"||
        first?.kind!=="starter-fanfare-table"||r?.kind!=="starter-reward-suffix"||prior?.kind!==r.kind||
        r.give?.kind!=="starter-give-native"||!r.give.choice||prior.give?.choice!==r.give.choice||
        ![r,prior,removal].every(x=>x.base===base&&x.end===end&&x.runner===runner)||
        !fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||
        !ram(ctx,104)||(ctx&3)||!fit(offset-6,10)||isProtected(offset,4)!==false||
        witness?.records?.length!==2||witness.records[0]!==message||witness.records[1]!==messageWait||
        message?.kind!=="message"||message.offset!==offset-6||witness.lo!==message.offset||
        messageWait?.kind!=="message-wait"||messageWait.offset!==offset-1||witness.hi!==messageWait.offset||
        direct?.offset!==message.offset||direct.cursor!==messageWait.offset||direct.source!==message.operands?.[0]||
        !mixed?.mixedRival||!mixed.buffered||mixed.direct!==true||mixed.ctx!==ctx||mixed.base!==base||mixed.end!==end||
        mixed.cursor!==direct.cursor||mixed.source!==direct.source||mixed.size?.names?.map(x=>x.id).join()!=="6,2"||
        !Array.isArray(mixed.bytes)||mixed.bytes.length!==d.directText?.width||mixed.bytes.at(-1)!==255||
        d.directText.source!==direct.source||d.directText.end!==direct.source+mixed.bytes.length||
        !fit(direct.source,mixed.bytes.length)||mixed.bytes.some((x,i)=>x!==b(direct.source+i)))return null;
    const owns=(p,r)=>fit(p,1)&&r&&r.opcode===b(p)&&base+4*r.opcode<end&&r.target===w(base+4*r.opcode)&&(r.target&1);
    if(!owns(message.offset,message)||!owns(messageWait.offset,messageWait)||message.params?.join()!=="4"||
        message.operands?.length!==1||w(message.offset+1)!==direct.source||
        messageWait.params?.length!==0||messageWait.operands?.length!==0||
        ![r.fanfare,prior.fanfare].every(x=>x&&x.song===first.song&&x.row===first.row&&x.table===first.table)||
        !["lookup","poll","task","mode2"].every(k=>r.fanfare[k]===prior.fanfare[k]))return null;
    const [firstPlay,firstWait]=prior.records?.slice(4,6)??[],[play,wait]=r.records?.slice(4,6)??[];
    if(![firstPlay,firstWait,play,wait].every(x=>x&&owns(x.offset,x))||
        firstPlay.kind!=="play-starter-fanfare"||firstWait.kind!=="wait-starter-fanfare"||
        play.kind!==firstPlay.kind||wait.kind!==firstWait.kind||play.target!==firstPlay.target||wait.target!==firstWait.target||
        play.offset!==r.offset+15||wait.offset!==r.offset+18||play.params?.join()!=="2"||play.operands?.join()!==String(first.song)||
        wait.params?.length!==0||wait.operands?.length!==0||
        ![firstWait,wait].every(x=>x.nativeYield?.tag===r.fanfare.poll&&x.nativeYield.width===14)||
        !owns(offset,play)||!owns(offset+3,wait)||h(offset+1)!==first.song)return null;
    // Only revalidate the earlier already-emitted authority, including
    // its optional delegated cell. No range becomes newly writable/readable.
    const f=first.delegatedFirst??undefined,
        old=discover(rom,{reward:prior,firstReader:f},(p,n)=>!!f&&p===f.address&&n===f.width);
    if(!old||!["table","index","row","song","duration","counter","player","start","lookupLink","matchLink"].every(k=>old[k]===first[k])||
        old.load.join()!==first.load?.join()||old.scan.length!==first.scan?.length||
        old.scan.some((x,i)=>x.at!==first.scan[i].at||x.value!==first.scan[i].value)||
        [[base,end-base],[runner-16,136],[direct.source,mixed.bytes.length],[prior.offset,19],
            [old.table,56],[play.target-1,20],[wait.target-1,14],[wait.nativeYield.tag-1,14]]
            .some(([p,n])=>overlaps(offset,4,p,n)))return null;
    return {kind:"rival-fanfare-reuse",first,removal,mixed,base,end,runner,ctx,
        offset,frontier:offset+4,heldCursor:offset+3,records:[{...play,offset},{...wait,offset:offset+3}],
        targets:[play.target,wait.target,wait.nativeYield.tag]};
}
function heldCondition(q,owner){
    if(q?.kind!=="rival-fanfare-reuse"||typeof owner!=="string"||!owner.trim()||
        q.heldCursor!==q.offset+3||!ram(q.ctx,104)||(q.ctx&3))return null;
    const ptr=hex(q.ctx+8)+"-g.R[13]";
    return `((${owner})&&g.copyStackWordAvailable(${ptr})&&g.copyStackWord(${ptr})==${hex(q.heldCursor)})`;
}

// An independent post-award runtime owner is mandatory. Keep native branch,
// MMIO, scheduling and countdown execution, and the original raw fallback.
function sites(q,owner){
    if(q?.kind!=="starter-fanfare-table"||typeof owner!=="string"||!owner.trim())return new Map();
    return new Map(q.load.map((at,i)=>[at,`R[${[0,0,1][i]}]=NativeStarterFanfareTable.read(g,${i},(${owner}));`]));
}
function source(q){
    const first=q.delegatedFirst?1:0;
    return ["package com.gba2apk.game;","final class NativeStarterFanfareTable {",
        "private static boolean word(Game g,int at,int v){return g.copyStackWordAvailable(at)&&g.copyStackWord(at)==v;}",
        "static int read(Game g,int site,boolean owned){int[] r=g.R;int p=site==0?r[2]:r[1]+(site==2?2:0);",
        `if(owned&&site==0&&r[3]==${q.song}&&r[1]>=${first}&&r[1]<=${q.index}&&p==${hex(q.table)}+4*r[1]&&word(g,0,${hex(q.lookupLink)})){`,
        "switch(r[1]){",...q.scan.slice(first).map((c,i)=>`case ${i+first}:return g.readProvedCartHalf(p,${c.value});`),"}}",
        `if(owned&&r[4]==${q.index}&&r[1]==${hex(q.row)}&&word(g,4,${hex(q.matchLink)})&&word(g,8,${hex(q.lookupLink)})){`,
        `if(site==1&&r[0]==${hex(q.table)})return g.readProvedCartHalf(p,${q.song});`,
        `if(site==2&&r[0]==${q.song}&&r[2]==${hex(q.counter)})return g.readProvedCartHalf(p,${q.duration});`,
        "}return g.ldrh(p);","}","}",""].join("\n");
}
function emit(dir,q){require("node:fs").writeFileSync(require("node:path").join(dir,"NativeStarterFanfareTable.java"),source(q),{flag:"wx"});}
module.exports={discover,discoverRival,heldCondition,sites,source,emit};
