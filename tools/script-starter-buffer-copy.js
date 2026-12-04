"use strict";
const fs=require("node:fs"),path=require("node:path"),R=0x08000000;
const ram=(a,n)=>((a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n));
const over=(a,n,b,m)=>a<b+m&&b<a+n,hex=v=>"0x"+v.toString(16);

// Only the buffered species named by a separately admitted native reward.
// Verify the stock StringCopy loop, but emit byte operands, not a copy loop.
function prepare(rom,reward,isProtected){
    const row=reward?.buffer,native=reward?.bufferNative,give=reward?.give;
    if(reward?.kind!=="starter-reward-suffix"||row!==reward.records?.[1]||row?.kind!=="buffer-starter-species"||
        give?.kind!=="starter-give-native"||give.species?.length!==3||new Set(give.species).size!==3||
        !native||typeof isProtected!=="function"||row.params?.join()!=="1,2"||row.operands?.length!==2||
        row.operands[0]!==0||give.base!==reward.base||give.end!==reward.end||give.runner!==reward.runner)return null;
    const {base,end,runner}=reward;
    return prepareNative(rom,{base,end,runner,row,native,species:give.species},isProtected);
}

function prepareRival(rom,rival,isProtected){
    const reward=rival?.reward,give=reward?.give,choice=give?.choice,approach=rival?.approach,
        row=rival?.buffer,native=rival?.bufferNative,{base,end,runner}=rival??{};
    const p=row?.offset, variable=row?.operands?.[1], prior=reward?.buffer,
        message=rival?.records?.[6],wait=rival?.records?.[7],remove=rival?.remove,slot=choice?.rows;
    const fit=(a,n)=>Number.isInteger(a)&&Number.isInteger(n)&&n>0&&a>=R+0xc0&&a<=R+rom.length-n;
    const b=a=>rom.readUInt8(a-R),h=a=>rom.readUInt16LE(a-R),w=a=>rom.readUInt32LE(a-R);
    if(rival?.kind!=="starter-rival-dialogue"||reward?.kind!=="starter-reward-suffix"||give?.kind!=="starter-give-native"||
        approach?.kind!=="starter-rival-approach"||approach.reward!==reward||approach.frontier!==rival.offset||
        rival.selection?.choice!==choice||choice?.kind!=="offline-object-choice-proof"||slot?.length!==3||
        rival.records?.length!==8||row!==rival.records[5]||row?.kind!=="buffer-rival-starter-species"||
        approach.branches?.length!==3||rival.alternatives?.length!==3||
        remove!==rival.records[3]||remove?.kind!=="remove-rival-starter-object"||remove.offset!==p-5||
        remove.params?.join()!=="2"||remove.operands?.length!==1||remove.operands[0]===variable||
        ![reward,give,choice,approach,rival.selection].every(x=>x.base===base&&x.end===end&&x.runner===runner)||
        !native||native!==reward.bufferNative||typeof isProtected!=="function"||p!==rival.offset+15||
        row.params?.join()!=="1,2"||row.operands?.length!==2||row.operands[0]!==0||
        !Number.isInteger(variable)||variable<0x4000||variable>=0x8000||rival.frontier!==p+10||
        prior!==reward.records?.[1]||prior?.kind!=="buffer-starter-species"||row.target!==prior.target||
        prior.operands?.[0]!==0||prior.operands?.[1]===variable||
        message?.kind!=="message"||message.offset!==p+4||message.params?.join()!=="4"||message.operands?.length!==1||
        wait?.kind!=="message-wait"||wait.offset!==p+9||wait.params?.length!==0||wait.operands?.length!==0||
        rival.direct?.offset!==message.offset||rival.direct.cursor!==wait.offset||rival.direct.source!==message.operands[0]||
        message.target!==reward.records?.[2]?.target||wait.target!==reward.records?.[3]?.target||
        !fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||
        !fit(p,10)||!fit(message.operands[0],1)||w(p+5)!==message.operands[0])return null;
    const owns=x=>x&&fit(x.offset,1)&&x.opcode===b(x.offset)&&base+4*x.opcode<end&&
        x.target===w(base+4*x.opcode)&&(x.target&1);
    if(![row,prior,message,wait,remove].every(owns)||!fit(remove.offset,3)||h(remove.offset+1)!==remove.operands[0]||!fit(prior.offset,4)||b(prior.offset+1)!==0||h(prior.offset+2)!==prior.operands[1])return null;
    const species=[],indices=new Set(),objects=new Set();
    for(const a of rival.alternatives){
        const matches=approach.branches.filter(x=>x.selector===a.selector);
        const selected=matches[0]?.selection,next=a.row;
        if(matches.length!==1||indices.has(a.selector)||objects.has(a.object)||species.includes(a.species)||
            !slot.includes(selected)||!slot.includes(next)||selected===next||next.localId!==a.object||
            next.records?.[3]?.operands?.[1]!==a.species)return null;
        const [, ,selector,own,set,object]=selected.records??[];
        if(![selector,own,set,object].every((x,i)=>{
            const p=x?.offset;
            return owns(x)&&fit(p,5)&&p===selector.offset+5*i&&p>=selected.root&&p+5<=selected.frontier&&
                x.kind==="var"&&x.target===selector.target&&x.params?.join()==="2,2"&&x.operands?.length===2&&
                h(p+1)===x.operands[0]&&h(p+3)===x.operands[1];
        })||selector.operands[0]!==approach.selector||selector.operands[1]!==a.selector||
            own.operands[0]!==prior.operands[1]||own.operands[1]===a.species||
            set.operands[0]!==variable||set.operands[1]!==a.species||object.operands[0]!==remove.operands[0]||
            object.operands[1]!==a.object)return null;
        species.push(a.species);indices.add(a.selector);objects.add(a.object);
    }
    const proof=prepareNative(rom,{base,end,runner,row,native,species},isProtected);
    return proof?{...proof,kind:"rival-starter-buffer-copy",rival}:null;
}

function prepareNative(rom,{base,end,runner,row,native,species},isProtected){
    const p=row.offset,variable=row.operands[1],fn=row.target-1;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=R+0xc0&&p<=R+rom.length-n;
    const b=p=>rom.readUInt8(p-R),h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R);
    const eq=(p,a)=>!(p&1)&&fit(p,a.length*2)&&a.every((x,i)=>h(p+2*i)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);return fit(at,4)?{at,v:w(at)}:null;
    };
    if(!fit(base,end-base)||(base&3)||(end&3)||end-base>1024||end-base<128||!fit(p,4)||
        variable<0x4000||variable>=0x8000||row.opcode!==b(p)||b(p+1)!==0||h(p+2)!==variable||
        base+4*row.opcode>=end||w(base+4*row.opcode)!==row.target||!(row.target&1)||
        !eq(runner,[0xb510,0x1c04,0x7860,0x2801,0xd019])||
        !eq(runner+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20])||
        !eq(bl(runner+106),[0x4708])||!eq(runner+110,[0x0600,0x0e00,0x2801,0xd1e3]))return null;
    const half=bl(fn+10),get=bl(fn+18),copy=bl(fn+44),resolver=bl(get+8),slot=lit(fn+26,1),table=lit(fn+38,0);
    if(!eq(fn,[0xb510,0x6881,0x780c,0x3101,0x6081])||
        !eq(fn+14,[0x0400,0x0c00])||!eq(fn+22,[0x0400,0x0c00])||
        !eq(fn+28,[0x00a4,0x1864,0x6822,0x210b,0x4341])||!eq(fn+40,[0x1809,0x1c10])||
        !eq(fn+48,[0x2000,0xbc10,0xbc02,0x4708])||
        !eq(half,[0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770])||
        !eq(get,[0xb510,0x0400,0x0c04,0x1c20])||
        !eq(get+12,[0x2800,0xd001,0x8800,0xe000,0x1c20,0xbc10,0xbc02,0x4708])||
        !eq(copy,[0xb500,0x1c03,0xe002,0x701a,0x3301,0x3101,0x780a,0x1c10,0x28ff,0xd1f8,0x20ff,0x7018,0x1c18,0xbc02,0x4708])||
        !slot||!table||copy!==native.copy||get!==native.get||resolver!==native.resolver||
        slot.v!==native.stringBuffers||table.v!==native.nameTable||
        !fit(slot.v,12)||(slot.v&3)||!fit(table.v,11)||isProtected(slot.v,4)!==false)return null;
    const destination=w(slot.v),next=w(slot.v+4),last=w(slot.v+8);
    if(!ram(destination,72)||next-destination!==32||last-next!==20)return null;
    // For ordinary script mode 0, VarGet's signed BRANCH LE leads to
    // the checked SaveBlock1 pointer + (id*2 - 0x7000).
    const max=lit(resolver+8,0),mode=lit(resolver+30,0),
        save=lit(resolver+154,0),bias=lit(resolver+158,2);
    if(!eq(resolver,[0xb570,0x0400,0x0c04,0x1c26])||max?.v!==0x3fff||
        !eq(resolver+10,[0x4284,0xd804,0x2000])||
        !eq(resolver+24,[0x0420,0x2800,0xdb4c])||
        !mode||!ram(mode.v,1)||!eq(resolver+32,[0x7800,0x2801,0xd006,0x2801,0xdd37])||
        !save||!ram(save.v,4)||(save.v&3)||bias?.v!==0xffff9000||
        !eq(resolver+156,[0x0071])||!eq(resolver+160,[0x1889,0x6800,0x1840]))return null;
    const delta=2*variable-0x7000;
    if(delta<4096||delta>8190)return null;
    const occupied=[[base,end-base],[runner,120],[p,4],[fn,56],[half,22],[get,28],[copy,30],[resolver,184],
        [slot.v,12],...[slot,table,max,mode,save,bias].map(x=>[x.at,4])],rows=[];
    for(const id of species){
        const source=table.v+id*11,bytes=[];
        if(!Number.isInteger(id)||id<1||id>412||!fit(source,11)||
            occupied.some(([at,n])=>over(at,n,source,11)))return null;
        for(let i=0;i<11;i++){
            const v=b(source+i);bytes.push(v);if(v===255)break;if(v>246)return null;
        }
        if(bytes.length<2||bytes.at(-1)!==255||isProtected(source,bytes.length)!==false)return null;
        rows.push({id,source,bytes});
    }
    // VarGet returns via its saved stack link; live LR still names its
    // internal resolver return, while the dispatch frame proves the owner.
    return {slotSite:fn+32,glyphSite:copy+12,slot:slot.v,destination,slotReturn:(get+12)|1,copyReturn:(fn+48)|1,
        runnerReturn:(runner+110)|1,base,end,cursor:p+4,mode:mode.v,save:save.v,delta,rows};
}

function source(plans){
    const out=["package com.gba2apk.game;","final class NativeStarterBufferCopy {",
        "private static boolean ram(int p,int n){return (p>=0x02000000&&p<=0x02040000-n)||(p>=0x03000000&&p<=0x03008000-n);}",
        "private static int species(Game g,boolean copying,int mode,int save,int delta,int base,int end,int cursor,int ret){",
        "int[] r=g.R;int sp=r[13],off=copying?4:0;if((sp&3)!=0||!ram(sp,12)||!g.copyStackWordAvailable(off)||!g.copyStackWordAvailable(off+4))return 0;",
        "int c=g.copyStackWord(off);if((c&3)!=0||!ram(c,104)||g.copyStackWord(off+4)!=ret)return 0;",
        "int d=c-sp,active=g.copyStackWord(d);if((active&0xff00)!=0x100||(active&255)>19||g.copyStackWord(d+8)!=cursor||",
        "g.copyStackWord(d+92)!=base||g.copyStackWord(d+96)!=end||g.rb(mode)!=0)return 0;",
        "int ptr=g.rw(save);if((ptr&3)!=0||!ram(ptr,delta+2))return 0;return g.ldrh(ptr+delta);}",
        "static int slot(Game g,int p,int family){switch(family){"];
    const args=q=>[q.mode,q.save,q.delta,q.base,q.end,q.cursor,q.runnerReturn].map(hex).join(",");
    const literals=b=>b.map(v=>v.toString(16).padStart(2,"0")).join("");
    out.splice(out.length-1,0,"private static int encoded(String s,int j){return (Character.digit(s.charAt(j),16)<<4)|Character.digit(s.charAt(j+1),16);}",
        "private static int read(Game g,int p,int i,String s){int j=i<<1,v=encoded(s,j);",
        "if(i==0){for(int k=0;k<s.length();k+=2){int b=encoded(s,k);if(g.readProvedCartByte(p+(k>>>1),b)!=b)return -1;}return v;}",
        "return g.readProvedCartByte(p,v)==v?v:-1;}");
    for(const [i,q] of plans.entries())
        out.push(`case ${i}:if(p==${hex(q.slot)}&&g.R[4]==p&&g.R[14]==${hex(q.slotReturn)}){int id=species(g,false,${args(q)});`,
            `if(g.R[0]==id&&(${q.rows.map(r=>`id==${r.id}`).join("||")})){int v=g.readProvedCartWord(p,${hex(q.destination)});if(v==${hex(q.destination)})return v;}}break;`);
    out.push("}return 0;}",
        "static int glyph(Game g,int p,int family){int[] r=g.R;switch(family){");
    for(const [i,q] of plans.entries()){
        out.push(`case ${i}:if(r[14]==${hex(q.copyReturn)}&&g.copyStackWord(0)==r[14]&&r[4]==${hex(q.slot)}&&r[1]==p){`,
            `int i=r[3]-${hex(q.destination)};switch(species(g,true,${args(q)})){`);
        for(const row of q.rows)
            out.push(`case ${row.id}:if(i>=0&&i<${row.bytes.length}&&p==${hex(row.source)}+i)return read(g,p,i,"${literals(row.bytes)}");break;`);
        out.push("}}break;");
    }
    return [...out,"}return -1;}","}",""].join("\n");
}
function emit(dir,plans){
    fs.writeFileSync(path.join(dir,"NativeStarterBufferCopy.java"),source(plans),{flag:"wx"});
}
module.exports={prepare,prepareRival,source,emit};
