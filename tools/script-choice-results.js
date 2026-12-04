"use strict";
const fs=require("node:fs"),path=require("node:path"),yesno=require("./script-choice-yesno");
const R=0x08000000,hex=x=>"0x"+x.toString(16),over=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(a,n)=>(a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n);

function tools(rom,engine){
    const {base,end,runner}=engine,c=engine.catalog;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=R+0xc0&&p<=R+rom.length-n;
    const b=p=>rom.readUInt8(p-R),h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R);
    const eq=(p,a)=>!(p&1)&&fit(p,a.length*2)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,j)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|j<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    const rec=(p,kind,params,operands)=>{
        const opcode=b(p),slot=base+4*opcode,info=(kind==="release"?c.kinds:c.opcodes).get(opcode);
        if(slot>=end||info?.kind!==kind||info.target!==w(slot)||!(info.target&1)||!fit(info.target-1,2))return null;
        return {...info,offset:p,opcode,params,operands};
    };
    return {base,end,runner,fit,b,h,w,eq,bl,lit,rec};
}

// Publish neither outcome body. The guest performs both comparisons using
// its own task's RAM value, including cancellation and unrecognized input.
function discover(rom,{engine,prompt,isProtected}={}){
    if(!prompt||!engine?.catalog?.opcodes?.get)return null;
    const live=yesno.discover(rom,{engine,root:prompt.offset});
    if(!live||["base","end","runner","offset","frontier","child","cart"].some(k=>live[k]!==prompt[k])||
        ["address","width","task","schedulerState"].some(k=>live.result[k]!==prompt.result?.[k]))return null;
    const {base,end,runner,fit,b,h,w,eq,bl,lit,rec}=tools(rom,engine),offset=live.frontier,frontier=offset+23;
    if(!fit(offset,23))return null;
    const id=h(offset+1),y=w(offset+7),n=w(offset+18);
    if(id<0x8000||h(offset+12)!==id||h(offset+3)!==1||h(offset+14)!==0||
        b(offset+6)!==1||b(offset+17)!==1||!fit(y,1)||!fit(n,1)||over(y,1,n,3))return null;
    const c=rec(offset,"compare",[2,2],[id,1]),d=rec(offset+11,"compare",[2,2],[id,0]),
        g=rec(offset+5,"goto-if",[1,4],[1,y]),f=rec(offset+16,"goto-if",[1,4],[1,n]),
        e=rec(offset+22,"end",[],[]);
    if(!c||!d||!g||!f||!e||c.target!==d.target||g.target!==f.target)return null;
    const a=c.target-1,half=bl(a+4),resolver=bl(a+12),cond=g.target-1,endAt=e.target-1,
        matrix=lit(cond+20,1),word=bl(cond+14),compare=bl(a+32),stop=bl(endAt+2);
    if(!eq(a,[0xb530,0x1c04])||bl(a+20)!==half||!eq(a+8,[0x0400,0x0c00])||
        !eq(a+16,[0x8805,0x1c20])||!eq(a+24,[0x1c01,0x0409,0x0c09,0x1c28])||
        !eq(a+36,[0x70a0,0x2000,0xbc30,0xbc02,0x4708])||
        !eq(compare,[0xb500,0x0400,0x0c00,0x0409,0x0c09,0x4288,0xd201,0x2000,0xe004,
            0x4288,0xd001,0x2002,0xe000,0x2001,0xbc02,0x4708])||
        !eq(half,[0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770])||
        !eq(cond,[0xb530,0x1c05,0x68a8,0x7804,0x3001,0x60a8,0x1c28])||!eq(cond+18,[0x1c02])||
        !eq(cond+22,[0x0060,0x1900,0x78ab,0x18c0,0x1840,0x7800,0x2801,0xd103,0x1c28,0x1c11])||
        !eq(cond+46,[0x2000,0xbc30,0xbc02,0x4708])||!eq(bl(cond+42),[0x6081,0x4770])||
        !eq(word,[0xb570,0x1c03,0x6898,0x7806,0x3001,0x6098,0x7805,0x1c42,0x609a,0x7844,0x1c51,
            0x6099,0x7850,0x3101,0x6099,0x0200,0x1900,0x0200,0x1940,0x0200,0x1980,0xbc70,0xbc02,0x4708])||
        !matrix||!fit(matrix.v,18)||![1,0,0,0,1,0,0,0,1,1,1,0,0,1,1,1,0,1].every((v,i)=>b(matrix.v+i)===v)||
        !eq(endAt,[0xb500])||!eq(endAt+6,[0x2000,0xbc02,0x4708])||!eq(stop,[0x2100,0x7041,0x6081,0x4770]))return null;
    if(!eq(resolver,[0xb570,0x0400,0x0c04,0x1c26])||lit(resolver+8,0)?.v!==0x3fff||
        !eq(resolver+10,[0x4284,0xd804,0x2000])||!eq(resolver+24,[0x0420,0x2800])||
        !fit(resolver+28,2)||(h(resolver+28)&0xff00)!==0xdb00)return null;
    const hi=resolver+32+((h(resolver+28)<<24)>>23),first=lit(hi,0),bias=lit(hi+2,3);
    if(hi<resolver+32||hi>resolver+512||!first||first.v<end||(first.v&3)||bias?.v!==0xffff8000||
        !eq(hi+4,[0x18f1,0x0089,0x1809,0x6808,0xbc70,0xbc02,0x4708]))return null;
    // Associate this slot to the RAM pointer array ending at the following independently
    // checked native callback table, not an unbounded device pointer guess.
    let last=0;
    for(let p=base;p<end;p+=4){
        const tag=w(p),u=tag-1;if(!(tag&1)||!eq(u,[0xb500])||bl(u+2)!==half||
            !eq(u+6,[0x0400,0x0b80])||!eq(u+12,[0x1841])||
            !eq(u+16,[0x4281,0xd207,0x6808])||!eq(bl(u+22),[0x4700])||
            !eq(u+26,[0xe009])||!eq(u+48,[0x2000,0xbc02,0x4708]))continue;
        const v=lit(u+10,1)?.v, limit=lit(u+14,0)?.v;
        if(!v||v<=first.v||v-first.v>256||(v&3)||!limit||limit<=v||limit-v>2048||(limit&3)||
            !fit(first.v,limit-first.v))continue;
        if(last&&last!==v)return null;
        last=v;
    }
    for(let p=first.v;p<last;p+=4){const v=w(p);if((v&1)||!ram(v,2))return null;}
    const cell=first.v+4*(id-0x8000),addr=live.result.address,site=hi+10;
    if(cell>=last||(typeof isProtected==="function"&&isProtected(cell,4)!==false)||w(cell)!==addr||!ram(addr,2)||(addr&1))return null;
    const spans=[[offset,23],[y,1],[n,3]],other=[[base,end-base],[runner-16,136],[a,46],
        [compare,32],[half,22],[word,48],[cond,54],[matrix.at,4],[matrix.v,18],[endAt,12],[stop,8],
        [resolver,hi-resolver+18],[first.at,4],[bias.at,4],[first.v,last-first.v],
        [live.offset,8],[live.child,10],[live.cart,4],[live.messageSource.source,1]];
    if(spans.some(([p,z],i)=>!fit(p,z)||other.some(([q,m])=>over(p,z,q,m))||
        spans.slice(i+1).some(([q,m])=>over(p,z,q,m))))return null;
    return {kind:"starter-choice-results",base,end,runner,prompt,offset,frontier,
        yes:{target:y},no:{target:n,releaseAt:n+1,endAt:n+2},half,word,take:cond,table:matrix.v,
        records:[c,g,d,f,e],targets:[...new Set([c.target,g.target,e.target])],
        rows:[offset+3,offset+14].map(cursor=>({site,cursor,id,cell,addr,link:a+17,caller:runner+111,base,end,
            parent:live.offset,scheduler:live.result.schedulerState}))};
}

function noTail(rom,{engine,results,hide}={}){
    if(!engine||results?.kind!=="starter-choice-results"||hide?.results!==results||hide.answer!==0||
        hide.offset!==results.no.target||hide.frontier!==results.no.releaseAt||
        ![engine,hide].every(x=>["base","end","runner"].every(k=>x[k]===results[k])))return null;
    const {base,end,runner,fit,b,eq,bl,lit,rec}=tools(rom,engine),offset=hide.frontier;
    if(!fit(offset,2))return null;
    const opcode=b(offset),slot=base+4*opcode,e=rec(offset+1,"end",[],[]),stop=e?.target-1;
    if(slot>=end||!e||e.target!==results.records[4].target)return null;
    const tag=rom.readUInt32LE(slot-R),rel=tag-1;
    if(!(tag&1)||!eq(rel,[0xb510]))return null;
    const reference=[...engine.catalog.kinds.values()].filter(x=>x.kind==="release"&&x.params?.length===0);
    if(reference.length!==1)return null;
    const all=reference[0].target-1,endNative=bl(stop+2),actor=lit(rel+6,4),selected=lit(rel+8,0);
    // Single-actor release mirrors RELEASEALL's original helpers but first
    // clears the engine-selected actor's finished movement if active.
    if(!eq(stop,[0xb500])||!eq(stop+6,[0x2000,0xbc02,0x4708])||!eq(endNative,[0x2100,0x7041,0x6081,0x4770])||
        !eq(all,[0xb500])||!eq(all+6,[0x20ff,0x2100,0x2200])||
        !eq(all+16,[0x1c01,0x0609,0x0e09,0x00c8,0x1840,0x0080])||!eq(all+30,[0x1840])||
        !eq(all+44,[0x2000,0xbc02,0x4708])||
        !actor||!ram(actor.v,576)||(actor.v&3)||lit(all+28,1)?.v!==actor.v||
        !selected||!ram(selected.v,1)||over(actor.v,576,selected.v,1)||
        !eq(rel+10,[0x7801,0x00c8,0x1840,0x0080,0x1901,0x7808,0x07c0,0x2800,0xd002,0x1c08])||
        !eq(rel+34,[0x20ff,0x2100,0x2200])||
        !eq(rel+44,[0x1c01,0x0609,0x0e09,0x00c8,0x1840,0x0080,0x1900])||
        !eq(rel+70,[0x2000,0xbc10,0xbc02,0x4708]))return null;
    if([[2,2],[30,32],[40,12],[58,32],[62,36],[66,40]].some(([p,q])=>!fit(bl(all+q),2)||bl(rel+p)!==bl(all+q)))return null;
    const r={offset,opcode,target:tag,kind:"release-map-actors",params:[],operands:[]};
    if([[base,end-base],[runner-16,136],[rel,78],[all,50],[stop,12],[endNative,8],
        [actor.at,4],[selected.at,4],[results.offset,23],[results.yes.target,1]]
        .some(([q,z])=>over(offset,2,q,z)))return null;
    return {base,end,runner,offset,frontier:offset+2,records:[r,e],targets:[r.target,e.target]};
}

// Return zero only to the containing native read hook, which can then
// continue the preexisting guard chain (including any SETVAR owner).
// 'owner' supplies a generated boolean proving the active native object
// scope; without it no Java lane is emitted.
function source(rows,owner){
    const out=["package com.gba2apk.game;","final class NativeScriptChoiceResults {",
        "    static int read(Game g,int p,int site){",
        "        int[] r=g.R; int id=r[6], sp=r[13];",
        "        if(p!=r[1]||r[4]!=id||(sp&3)!=0||!((sp>=0x02000000&&sp<=0x02040000-28)||(sp>=0x03000000&&sp<=0x03008000-28)))return 0;",
        "        int c=g.copyStackWord(0), caller=g.copyStackWord(24);",
        "        if((c&3)!=0||!((c>=0x02000000&&c<=0x02040000-124)||(c>=0x03000000&&c<=0x03008000-124)))return 0;",
        "        int cursor=g.copyStackWord(c-sp+8);"];
    for(const row of rows){
        const guard=typeof owner==="function"?owner(row):null;
        if(!guard||typeof guard!=="string")continue;
        const {site,id,cell,addr,link,caller,base,end,cursor,scheduler}=row;
        out.push(`        if(cursor==${hex(cursor)}&&site==${hex(site)}&&p==${hex(cell)}&&id==${hex(id)}&&r[14]==${hex(link)}&&caller==${hex(caller)}&&g.copyStackWord(c-sp+92)==${hex(base)}&&g.copyStackWord(c-sp+96)==${hex(end)}&&(${guard})&&g.rb(${hex(scheduler)})==0)return g.readProvedCartWord(p,${hex(addr)});`);
    }
    return [...out,"        return 0;","    }","}",""].join("\n");
}
function emit(dir,rows,owner){fs.writeFileSync(path.join(dir,"NativeScriptChoiceResults.java"),source(rows,owner));}
module.exports={discover,noTail,source,emit};
