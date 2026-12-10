"use strict";
const R=0x08000000,hex=x=>"0x"+x.toString(16),over=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(a,n)=>(a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n);

// A single post-removal acquisition message, followed by a closed stock
// text-color restoration and two ordinary flag setters. No text bytes or
// party commands are exposed here; each requires separate publication.
function discover(rom,{custody,compact,lifecycle,state}={},isProtected){
    if(custody?.kind!=="starter-post-remove-custody"||!compact||!lifecycle||!state||
        typeof isProtected!=="function")return null;
    const {base,end,runner,parent,continuation:offset}=compact;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=R+0xc0&&p<=R+rom.length-n;
    const b=p=>rom.readUInt8(p-R),h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((x,i)=>x===null||h(p+2*i)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,value:w(at)}:null;
    };
    const target=p=>base+4*b(p)<end?w(base+4*b(p)):0;
    const bind=(row,p)=>row?.offset===p&&row.opcode===b(p)&&row.target===target(p)&&(row.target&1);
    const half=custody.remove?.half;
    if(![custody.remove,lifecycle,state].every(q=>q?.base===base&&q.end===end&&q.runner===runner)||
        custody.offset!==parent||custody.remove.frontier!==parent||custody.remove.hide?.answer!==1||
        !fit(custody.remove.offset,3)||!bind(custody.remove.records?.[0],custody.remove.offset)||
        custody.remove.records[0].kind!=="remove-selected-starter-object"||
        !fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||
        !fit(runner-16,136)||!fit(half,22)||state.half!==half||
        !fit(parent,19)||offset!==parent+8||!fit(compact.child,8)||!fit(compact.cart,4)||
        w(compact.cart)!==compact.child||!fit(compact.source,1)||w(parent+2)!==compact.source||
        compact.records?.length!==6||!compact.records.every((r,i)=>bind(r,i<2?parent+[0,6][i]:compact.child+[0,5,6,7][i-2]))||
        compact.records.map(r=>r.kind).join(",")!=="literal-word,standard,message,message-wait,button-wait,return")return null;
    const word=compact.records[0].wordRead+R,restore=w(offset+1),call=target(offset)-1,
        push=bl(call+12),add=bl(push+8),std=compact.records[1].target-1;
    if(!fit(word,48)||!fit(restore,6)||!eq(call,[0xb510,0x1c04])||bl(call+4)!==word||
        !eq(call+8,[0x1c01,0x1c20])||!eq(call+16,[0x2000,0xbc10,0xbc02,0x4708])||
        bl(std+28)!==push||!eq(push,[0xb530,0x1c04,0x1c0d,0x68a1])||
        !eq(push+12,[0x60a5,0xbc30,0xbc01,0x4700])||!fit(add,40)||
        !eq(add,[0xb500,0x1c02,0x1c0b,0x7811,0x1c48,0x2813,0xdc09,0x0088,0x1c11,
            0x310c,0x1809,0x600b,0x7810,0x3001,0x7010,0x2000,0xe000,0x2001,0xbc02,0x4708])||
        target(restore+5)!==compact.records[5].target||b(restore+5)!==compact.records[5].opcode)return null;
    const dst=h(restore+1),src=h(restore+3),copy=target(restore)-1,ptr=bl(copy+12),c7=lifecycle.records?.[1]?.target-1;
    if(dst<0x8000||src<0x8000||dst===src||
        lifecycle.records?.[1]?.kind!=="save-replace-lifecycle-state"||
        !eq(c7+4,[0x8819,0x8011,0x6881,0x780a,0x801a,0x3101,0x6081,0x2000,0x4770])||
        !eq(copy,[0xb530,0x1c04])||bl(copy+4)!==half||bl(copy+20)!==half||bl(copy+28)!==ptr||
        !eq(copy+8,[0x0400,0x0c00])||!eq(copy+16,[0x1c05,0x1c20])||
        !eq(copy+24,[0x0400,0x0c00])||!eq(copy+32,[0x8800,0x8028,0x2000,0xbc30,0xbc02,0x4708])||
        !eq(ptr,[0xb570,0x0400,0x0c04,0x1c26])||lit(ptr+8,0)?.value!==0x3fff||
        !eq(ptr+10,[0x4284,0xd804,0x2000])||!eq(ptr+24,[0x0420,0x2800])||
        !fit(ptr+28,2)||(h(ptr+28)&0xff00)!==0xdb00)return null;
    const hi=ptr+32+((h(ptr+28)<<24)>>23),first=lit(hi,0),bias=lit(hi+2,3),
        saved=lit(c7,2),live=lit(c7+2,3),bounded=custody.remove.results?.rows?.[0];
    if(hi<ptr+32||hi>ptr+512||!first||first.value<end||(first.value&3)||bias?.value!==0xffff8000||
        !eq(hi+4,[0x18f1,0x0089,0x1809,0x6808,0xbc70,0xbc02,0x4708])||
        bounded?.site!==hi+10||custody.remove.reader?.site!==hi+10||!saved||!live||
        !ram(live.value,4)||(live.value&1)||saved.value!==live.value+2)return null;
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
    const cells=[dst,src].map(v=>first.value+4*(v-0x8000));
    if(cells.some((cell,i)=>cell>=limit||!fit(cell,4)||w(cell)!==[live.value,saved.value][i]||isProtected(cell,4)!==false))return null;
    const left=offset+5,right=offset+8,flag=[h(left+1),h(right+1)],t=target(left),
        bit=t-1,helper=bl(bit+10);
    const proved=state.records?.filter(x=>x.kind==="bit-set"&&x.target===t&&x.opcode===b(left))??[];
    if(flag[0]===flag[1]||flag.some(f=>f<1||f>=0x4000||f===custody.flag)||
        !proved.some(q=>fit(q.offset,3)&&q.offset>=state.offset&&q.offset+3<=state.frontier&&bind(q,q.offset))||
        target(right)!==t||b(right)!==b(left)||!eq(bit,[0xb500])||bl(bit+2)!==half||
        !eq(bit+6,[0x0400,0x0c00])||!eq(bit+14,[0x2000,0xbc02,0x4708])||
        !eq(helper,[0xb510,0x0400,0x0c04,0x1c20])||!fit(bl(helper+8),2)||
        !eq(helper+12,[0x1c02,0x2a00,0xd006,0x2007,0x4020,0x2101,0x4081,0x7810,0x4301,0x7011,
            0x2000,0xbc10,0xbc02,0x4708]))return null;
    const spans=[[base,end-base],[runner-16,136],[compact.child,8],[compact.source,1],[compact.cart,4],
        [call,24],[push,20],[add,40],[copy,44],[bit,20],[helper,40],[ptr,hi-ptr+18],[first.value,limit-first.value],
        [half,22],[word,48],[c7,22],...[first,bias,saved,live].map(x=>[x.at,4])];
    if(spans.some(([p,n])=>over(parent,19,p,n)||over(restore,6,p,n))||over(parent,19,restore,6))return null;
    const rec=(offset,kind,params,operands)=>({offset,opcode:b(offset),target:target(offset),kind,params,operands});
    const records=[rec(offset,"call-restore-native-text-color",[4],[restore]),
        rec(restore,"copy-native-text-color",[2,2],[dst,src]),rec(restore+5,"return",[],[]),
        rec(left,"bit-set",[2],[flag[0]]),rec(right,"bit-set",[2],[flag[1]])];
    return {kind:"starter-acquisition-tail",base,end,runner,offset,frontier:offset+11,custody,compact,results:custody.remove.results,half,word,records,
        readers:cells.map((cell,i)=>({site:hi+10,cell,id:[dst,src][i],addr:[live.value,saved.value][i],dest:i?live.value:null,
            link:copy+(i?33:17),caller:runner+111,cursor:restore+(i?5:3),returnAt:left,base,end})),
        targets:[...new Set(records.map(q=>q.target))]};
}

// Return zero on no match, so existing native result/remove/SETVAR lanes
// and ordinary cart reads still run unchanged.
function source(rows,owner,extra=""){
    const lines=["package com.gba2apk.game;","final class NativeScriptStarterAcquisition {",
        "static int read(Game g,int p,int site){int[] r=g.R;int sp=r[13],id=r[6];",
        "if(p!=r[1]||id!=r[4]||(sp&3)!=0||!((sp>=0x02000000&&sp<=0x02040000-28)||(sp>=0x03000000&&sp<=0x03008000-28)))return 0;",
        "if(!g.copyStackWordAvailable(0)||!g.copyStackWordAvailable(24))return 0;",
        "int c=g.copyStackWord(0),caller=g.copyStackWord(24);",
        "if((c&3)!=0||!((c>=0x02000000&&c<=0x02040000-104)||(c>=0x03000000&&c<=0x03008000-104)))return 0;",
        "if(!g.copyStackWordAvailable(c-sp)||!g.copyStackWordAvailable(c-sp+8)||!g.copyStackWordAvailable(c-sp+92)||!g.copyStackWordAvailable(c-sp+96))return 0;",
        "int cursor=g.copyStackWord(c-sp+8),depth=g.copyStackWord(c-sp)&255;",
        "if(depth!=1||!g.copyStackWordAvailable(c-sp+12))return 0;"];
    for(const row of rows){
        const guard=typeof owner==="function"?owner(row):null;
        if(typeof guard!=="string"||!guard)continue;
        const {site,cell,id,addr,link,caller,cursor,returnAt,base,end,dest}=row;
        lines.push("if(site=="+hex(site)+"&&p=="+hex(cell)+"&&id=="+hex(id)+"&&r[14]=="+hex(link)+"&&caller=="+hex(caller)+
            "&&cursor=="+hex(cursor)+"&&g.copyStackWord(c-sp+12)=="+hex(returnAt)+
            "&&g.copyStackWord(c-sp+92)=="+hex(base)+"&&g.copyStackWord(c-sp+96)=="+hex(end)+
            (dest===null?"":"&&r[5]=="+hex(dest))+"&&("+guard+"))return g.readProvedCartWord(p,"+hex(addr)+");");
    }
    return [...lines,"return 0;","}",extra,"}",""].join("\n");
}
function emit(dir,rows,owner,extra){
    require("node:fs").writeFileSync(require("node:path").join(dir,"NativeScriptStarterAcquisition.java"),source(rows,owner,extra));
}
module.exports={discover,source,emit};
