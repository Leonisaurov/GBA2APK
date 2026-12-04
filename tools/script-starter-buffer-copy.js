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
    const {base,end,runner}=reward,p=row.offset,variable=row.operands[1],fn=row.target-1;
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
    for(const id of give.species){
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
module.exports={prepare,source,emit};
