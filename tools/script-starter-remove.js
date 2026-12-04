"use strict";
const R=0x08000000,hex=x=>"0x"+x.toString(16),over=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(a,n)=>(a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n);

// Hold only the original REMOVEOBJECT command and its live last-talked
// resolver. All following instructions, including any party changes,
// are unowned. Authorization is the original live selected-object gate.
function discover(rom,{hide,placement,engine}={},isProtected){
    const choice=hide?.choice,result=hide?.results;
    if(hide?.answer!==1||choice?.kind!=="offline-object-choice-proof"||result?.kind!=="starter-choice-results"||
        !placement||!engine||typeof isProtected!=="function")return null;
    const {base,end,runner}=engine,offset=hide.frontier;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=R+0xc0&&p<=R+rom.length-n;
    const b=p=>rom.readUInt8(p-R),h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((x,i)=>x===null||h(p+2*i)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,i)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|i<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,value:w(at)}:null;
    };
    const target=p=>base+4*b(p)<end?w(base+4*b(p)):0;
    const bind=(r,n)=>fit(r?.offset,n)&&r.opcode===b(r.offset)&&r.target===target(r.offset)&&(r.target&1);
    if(![choice,hide,result,placement].every(q=>q.base===base&&q.end===end&&q.runner===runner)||
        !fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||
        !fit(runner-16,136)||!fit(hide.offset,4)||hide.offset!==result.yes?.target||offset!==hide.offset+1||
        hide.records?.length!==1||!bind(hide.records[0],1)||hide.records[0].offset!==hide.offset||
        hide.records[0].kind!=="hide-starter-portrait"||placement.owner?.header!==choice.header||
        placement.records?.length!==3||!bind(placement.records[0],3)||
        placement.records[0].kind!=="remove-lifecycle-live-object"||
        placement.records[0].target!==target(offset)||placement.records[0].opcode!==b(offset))return null;
    const a=target(offset)-1,half=bl(a+2),getter=bl(a+10),resolver=bl(getter+8),slot=lit(a+18,1),
        id=h(offset+1),addr=choice.native?.lastTalked,check=result.rows?.[0],confirmed=result.prompt?.result;
    if(!fit(half,22)||half!==placement.half||half!==result.half||
        !eq(half,[0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770])||
        !slot||slot.value!==choice.native?.save||!ram(slot.value,4)||(slot.value&3)||
        !fit(bl(a+26),2)||
        !eq(a,[0xb500,null,null,0x0400,0x0c00,null,null,0x0600,0x0e00,null,0x680a,0x7951,0x7912,null,null,
            0x2000,0xbc02,0x4708])||
        !eq(getter,[0xb510,0x0400,0x0c04,0x1c20])||
        !eq(getter+12,[0x2800,0xd001,0x8800,0xe000,0x1c20,0xbc10,0xbc02,0x4708])||
        !eq(resolver,[0xb570,0x0400,0x0c04,0x1c26])||lit(resolver+8,0)?.value!==0x3fff||
        !eq(resolver+10,[0x4284,0xd804,0x2000])||!eq(resolver+24,[0x0420,0x2800])||
        !fit(resolver+28,2)||(h(resolver+28)&0xff00)!==0xdb00||
        !ram(addr,2)||(addr&1)||!confirmed||!ram(confirmed.address,2)||(confirmed.address&1)||
        !ram(confirmed.schedulerState,1)||!check||check.addr!==confirmed.address||check.scheduler!==confirmed.schedulerState||
        id<0x8000||id===check.id||addr===confirmed.address||
        lit(choice.native.interaction+176,4)?.value!==addr)return null;
    const hi=resolver+32+((h(resolver+28)<<24)>>23),first=lit(hi,0),bias=lit(hi+2,3);
    if(hi<resolver+32||hi>resolver+512||!first||first.value<end||(first.value&3)||bias?.value!==0xffff8000||
        !eq(hi+4,[0x18f1,0x0089,0x1809,0x6808,0xbc70,0xbc02,0x4708])||
        check.site!==hi+10||!Number.isInteger(check.id)||check.id<0x8000||
        check.cell!==first.value+4*(check.id-0x8000))return null;
    let limit=0;
    for(let p=base;p<end;p+=4){
        const u=w(p)-1;
        if(!eq(u,[0xb500])||bl(u+2)!==half||!eq(u+6,[0x0400,0x0b80])||!eq(u+12,[0x1841])||
            !eq(u+16,[0x4281,0xd207,0x6808])||!eq(bl(u+22),[0x4700])||!eq(u+26,[0xe009])||
            !eq(u+48,[0x2000,0xbc02,0x4708]))continue;
        const next=lit(u+10,1)?.value,last=lit(u+14,0)?.value;
        if(!next||next<=first.value||next-first.value>256||(next&3)||
            !last||last<=next||last-next>2048||(last&3)||!fit(first.value,last-first.value))continue;
        if(limit&&next!==limit)return null;
        limit=next;
    }
    const cell=first.value+4*(id-0x8000);
    if(cell>=limit||check.cell>=limit||!fit(cell,4)||w(cell)!==addr||w(check.cell)!==confirmed.address||
        isProtected(cell,4)!==false)return null;
    const spans=[[base,end-base],[runner-16,136],[hide.offset,4],[a,36],[getter,28],[resolver,hi-resolver+18],
        [half,22],[slot.at,4],[first.at,4],[bias.at,4],[choice.header,28],[choice.events,20]];
    if(spans.some(([p,n])=>over(cell,4,p,n))||[[base,end-base],[runner-16,136],[a,36],[getter,28],
        [resolver,hi-resolver+18],[half,22],[first.value,limit-first.value]].some(([p,n])=>over(offset,3,p,n)))return null;
    return {base,end,runner,offset,frontier:offset+3,half,choice,hide,results:result,
        reader:{site:hi+10,cell,addr,id,cursor:offset+3,link:getter+13,localLink:a+15,
            caller:runner+111,base,end,scheduler:confirmed.schedulerState,result:confirmed.address},
        records:[{offset,opcode:b(offset),target:a|1,kind:"remove-selected-starter-object",params:[2],operands:[id]}],
        targets:[a|1]};
}

// The hosting site may already own comparison/SETVAR reads. Zero means
// this exact call did not match, so those readers and raw RW continue.
function source(rows,owner){
    const out=["package com.gba2apk.game;","final class NativeScriptChoiceRemove {",
        "    static int read(Game g,int p,int site){",
        "        int[] r=g.R;int id=r[6],sp=r[13];",
        "        if(p!=r[1]||r[4]!=id||(sp&3)!=0||!((sp>=0x02000000&&sp<=0x02040000-28)||(sp>=0x03000000&&sp<=0x03008000-28)))return 0;",
        "        if(!g.copyStackWordAvailable(16)||!g.copyStackWordAvailable(20)||!g.copyStackWordAvailable(24))return 0;",
        "        int c=g.copyStackWord(16),call=g.copyStackWord(20),caller=g.copyStackWord(24);",
        "        if((c&3)!=0||!((c>=0x02000000&&c<=0x02040000-124)||(c>=0x03000000&&c<=0x03008000-124)))return 0;",
        "        if(!g.copyStackWordAvailable(c-sp+8)||!g.copyStackWordAvailable(c-sp+92)||!g.copyStackWordAvailable(c-sp+96))return 0;",
        "        int cursor=g.copyStackWord(c-sp+8);"];
    for(const row of rows){
        const guard=typeof owner==="function"?owner(row):null;
        if(typeof guard!=="string"||!guard)continue;
        const {site,id,cell,addr,link,localLink,caller,base,end,cursor,scheduler,result}=row;
        out.push("        if(site=="+hex(site)+"&&p=="+hex(cell)+"&&id=="+hex(id)+"&&cursor=="+hex(cursor)+
            "&&r[14]=="+hex(link)+"&&call=="+hex(localLink)+"&&caller=="+hex(caller)+
            "&&g.copyStackWord(c-sp+92)=="+hex(base)+"&&g.copyStackWord(c-sp+96)=="+hex(end)+
            "&&("+guard+")&&g.rb("+hex(scheduler)+")==0&&g.rh("+hex(result)+")==1)return g.readProvedCartWord(p,"+hex(addr)+");");
    }
    return [...out,"        return 0;","    }","}",""].join("\n");
}
function emit(dir,rows,owner){
    require("node:fs").writeFileSync(require("node:path").join(dir,"NativeScriptChoiceRemove.java"),source(rows,owner));
}
module.exports={discover,source,emit};
