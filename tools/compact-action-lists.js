"use strict";
// Numeric meanings of the IDs and the owner's direction/variant remain open.
const ROM=0x08000000;
function inspect(b,load,provePages=false){
    const fit=(p,n)=>Number.isInteger(p)&&p>=0xc0&&p+n<=b.length,h=p=>b.readUInt16LE(p),w=p=>b.readUInt32LE(p),
        eq=(p,ops)=>fit(p,2*ops.length)&&ops.every((v,i)=>v===null||h(p+2*i)===v),
        lit=(p,r)=>{if(!fit(p,2)||h(p)>>>8!==0x48+r)return null;
            const s=((p+4)&~3)+4*(h(p)&255);return fit(s,4)?{s,v:w(s)}:null;},
        branch=p=>p+4+((h(p)<<21)>>20),
        bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
            p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const p=load-48,sw=p-14,prod=sw-20;
    if(!eq(p,[0x0fd6,0x46b0,0x4694,0x44c4,0x4666,0x2201,0x4032,0x4646,0x1b92,0x181e,0x0093,
        0x00f6,0x189b,0x005b,0x1876,0x18f6,0x00b6,0x46b0,0x46a1,0x2600,null,0x4498,0x4643,
        0x200c,0x5d9c,null,null,0x0029,0x6084,null,null,0x68a8,0x1c41,0x60a9,0x2c07,0xd002,0x3601,0x2e04,0xd1ee]))return null;
    // The byte is consumed as a 32-bit ID in a newly allocated record
    // before testing the end marker. Thus the marker itself is observable.
    if(!fit(bl(load+2),2)||!fit(bl(load+10),2)||bl(load+2)===bl(load+10))return null;
    if(!eq(sw,[0x0083,0x2806,0xd900,null,null,0x58f6,0x46b7])||(h(sw+6)&0xf800)!==0xe000||
        !eq(prod,[null,0x58e0,null,0x58e3,0x18c9,0x2300,0xad02,0x9503,0x9502,0x60ab]))return null;
    const swTable=lit(sw+8,6),shape=lit(prod,3),subtype=lit(prod+4,3),data=lit(load-8,3),
        selector=lit(prod-70,3),first=lit(prod-66,1),slot=lit(prod-20,1);
    if(!eq(prod-70,[null,0x58e2,null,0x0113,0x18e3,0x1859,0x6809,0x3101,0xd000,null,
        null,0x0109,0x1859,0x6809,0x3101,0xd000,null,0x0011,null,0x0109,
        0x1861,0x6849,0x3101,0xd000,null])||
        !eq(prod-20,[null,0x468c,0x4463,0x681b,0x3301,0x1e59,0x418b,0x2103,0x425b,0x4019])||
        !selector||!slot||!first||selector.v!==shape?.v+4||((slot.v-8)&15)||slot.v<0x20||slot.v>0x2000)return null;
    const second=(slot.v-8)>>>4;
    if(first.v!==slot.v-12||second>255||(h(prod-50)&0xff00)!==0x2100||
       (h(prod-50)&255)!==second||(h(prod-34)&0xff00)!==0x3100||(h(prod-34)&255)!==second)return null;
    for(const [choice,offset] of [52,38,22].entries()){
        const source=prod-offset;
        if((h(source)&0xf800)!==0xe000) return null;
        const target=branch(source);
        if(!eq(target,[0x2100|choice,null])||(h(target+2)&0xf800)!==0xe000||branch(target+2)!==prod)return null;
    }
    if(!swTable||!shape||!subtype||!data)return null;
    const off=data.v-ROM,control=swTable.v-ROM,bytes=7*40*4,defaultArm=branch(sw+6);
    if((off&3)||(control&3)||!fit(control,28)||!fit(off,bytes)||
        !(control+28<=off||off+bytes<=control)||off<p+78&&off+bytes>prod||
        [swTable,shape,subtype,data,selector,first,slot].some(l=>off<l.s+4&&off+bytes>l.s))return null;
    const targets=Array.from({length:7},(_,i)=>w(control+4*i)-ROM);
    if(!targets.includes(p)||!fit(defaultArm,2)||new Set(targets).size<2||targets.some(x=>
        (x&1)||x<sw+14||x>sw+0x400||!fit(x,2)||(h(x)&0xf800)===0xf800))return null;
    // The preceding producer leaves the original selector in r2. On
    // each table arm, prove exactly what reaches the arithmetic join:
    // the fixed signed remainder sequence above, no writes, or MOVS 0
    // followed by an unconditional direct branch to the same join.
    let pages;
    if(provePages){
        const join=p+18;
        pages=targets.map(t=>{
            if(t===p)return "parity";
            if(t===join)return "identity";
            if(t>=p&&t<p+78||off<t+4&&t<off+bytes||control<t+4&&t<control+28)return null;
            if(!eq(t,[0x2200,null])||(h(t+2)&0xf800)!==0xe000||branch(t+2)!==join)return null;
            return "zero";
        });
        if(pages.some(x=>!x))return null;
    }
    if(shape.v<0x20||shape.v>0x2000||subtype.v<0x20||subtype.v>0x2000||
       ((shape.v|subtype.v)&3)||shape.v===subtype.v)return null;
    const rows=[];
    for(let i=0;i<bytes;i+=4){
        const row=Array.from({length:4},(_,j)=>b.readUInt8(off+i+j)),e=row.indexOf(7);
        if(row.some((v,j)=>v>7||e>=0&&j>e&&v!==0))return null;
        rows.push(Object.freeze(e===-1?row:row.slice(0,e+1)));
    }
    if(new Set(rows.map(x=>x.join())).size<8||!rows.some(r=>r.includes(7)))return null;
    return {base:data.v,shapeSlot:shape.v,subtypeSlot:subtype.v,selectorSlot:selector.v,variantTable:slot.v,rows,load:ROM+load,targets,...(pages?{pages}:{})};
}
function rowOperand(plan,source,owner,liveOwner,index,readWord){
    if(!plan||(owner&3)!==0||owner!==liveOwner||!Number.isInteger(index)||index<0||index>=4)return null;
    const end=Math.max(plan.shapeSlot,plan.subtypeSlot,plan.selectorSlot,plan.variantTable+48)+4;
    if(!(owner>=0x02000000&&owner+end<=0x02040000||owner>=0x03000000&&owner+end<=0x03008000))return null;
    const shape=readWord(owner+plan.shapeSlot),selector=readWord(owner+plan.selectorSlot),
        subtype=readWord(owner+plan.subtypeSlot);
    // Proved nonnegative subset. A negative selector uses a different
    // path through signed arithmetic and is not adopted by this probe.
    if(!Number.isInteger(shape)||shape<0||shape>=7||
       !Number.isInteger(selector)||selector<0||selector>=4||!Number.isInteger(subtype))return null;
    let priority=0;
    for(let i=0;i<4;i++){
        const state=readWord(owner+plan.variantTable-12+16*selector+4*i);
        if(!Number.isInteger(state))return null;
        if(state!==-1){priority=i;break;}
    }
    const kind=subtype+priority,policy=plan.pages?.[shape]??"parity";
    const page=policy==="zero"?0:policy==="identity"?selector:selector&1;
    const row=page*10+kind;
    if(kind<0||kind>=10||source!==plan.base+160*shape+4*row)return null;
    const commands=plan.rows[shape*40+row];
    return index<commands.length?commands[index]:null;
}

function prepare(rom,provePages=false){
    const plans=[],sites=new Map(),find=require("./halfword-candidates");
    for(const load of find(rom,0xffff,0x5d9c,0x132,rom.length-29)){
        const plan=inspect(rom,load,provePages);
        if(!plan)continue;
        const call=`NativeCompactActionLists.read${plans.length}(g)`;
        plans.push(plan);sites.set(plan.load,{guard:`${call}>=0`,assignment:`R[4]=${call};`});
        if(plans.length>8)return {plans:[],sites:new Map()};
    }
    return {plans,sites};
}
function emit(dir,{plans}){
    if(!plans.length)return;
    const fs=require("node:fs"),path=require("node:path");
    const out=["package com.gba2apk.game;","final class NativeCompactActionLists {"];
    plans.forEach((plan,i)=>{
        const {base,shapeSlot,subtypeSlot,selectorSlot,variantTable}=plan,
            limit=Math.max(shapeSlot,subtypeSlot,selectorSlot,variantTable+48)+4;
        // Typed list of numeric IDs, with a non-ID for bytes never read after
        // the terminator. No padding byte or other cartridge data is embedded.
        const lists=plan.rows.map(r=>r.join("").padEnd(4,"-")).join("");
        const pages=plan.pages?.map(x=>x==="zero"?0:x==="identity"?1:2).join("");
        out.push(`private static final String COMMANDS${i}="${lists}";`,`
static int read${i}(Game g){
    int[] r=g.R;
    int owner=r[9],sp=r[13],cursor=r[6];
    if(!Program.NO_CARTRIDGE||(owner&3)!=0||(sp&3)!=0||r[5]!=sp+8||
       !(sp>=0x02000000&&sp<=0x0203ffe4||sp>=0x03000000&&sp<=0x03007fe4)||
       !(owner>=0x02000000&&owner<=0x02040000-${limit}||owner>=0x03000000&&owner<=0x03008000-${limit})||
       cursor<0||cursor>=4||r[3]!=r[8]||g.rw(sp+16)!=cursor)return -1;
    int shape=g.rw(owner+${shapeSlot}),selector=g.rw(owner+${selectorSlot}),subtype=g.rw(owner+${subtypeSlot});
    if(shape<0||shape>=7||selector<0||selector>=4||subtype< -3||subtype>=10)return -1;
    int record=owner+${variantTable-12}+16*selector,priority=0;
    for(int i=0;i<4;i++)if(g.rw(record+4*i)!=-1){priority=i;break;}
    int kind=subtype+priority;
    if(kind<0||kind>=10)return -1;
    ${pages?`int policy="${pages}".charAt(shape)-'0';
    int page=policy==0?0:policy==1?selector:(selector&1);
    `:''}int offset=160*shape+40*${pages?'page':'(selector&1)'}+4*kind;
    if(r[8]!=${base}+offset)return -1;
    int id=COMMANDS${i}.charAt(offset+cursor)-'0';
    return id>=0&&id<=7?id:-1;
}`);
    });
    out.push("}");
    fs.writeFileSync(path.join(dir,"NativeCompactActionLists.java"),out.join("\n")+"\n",{flag:"wx"});
}
module.exports={inspect,rowOperand,prepare,emit};
