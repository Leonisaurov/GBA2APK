"use strict";
const fs=require("fs"),path=require("path"),ROM=0x08000000,END=0x02040000,hex=n=>"0x"+(n>>>0).toString(16);
const overlaps=(a,n,b,m)=>a<b+m&&b<a+n;
const ew=(a,n)=>Number.isInteger(a)&&a>=0x02000000&&a<=END-n;
function prove(rom,p,isProtected=()=>false){
    if(!p||!Array.isArray(p.rows)||!p.rows.length||p.rows.length>16||!Number.isInteger(p.box)||
        p.rows.some(r=>!r.graphics||!r.palette||!Number.isInteger(r.id)||r.id<1||r.id>255||r.palette.tag!==r.id)||
        new Set(p.rows.map(r=>r.id)).size!==p.rows.length||typeof isProtected!=="function")return null;
    const fit=(a,n)=>Number.isInteger(a)&&a>=ROM+0xc0&&a<=ROM+rom.length-n;
    const h=a=>rom.readUInt16LE(a-ROM),w=a=>rom.readUInt32LE(a-ROM);
    const eq=(a,s)=>!(a&1)&&fit(a,2*s.length)&&s.every((v,i)=>h(a+2*i)===v);
    const bl=a=>fit(a,4)&&(h(a)&0xf800)===0xf000&&(h(a+2)&0xf800)===0xf800?
        a+4+((h(a)<<21)>>9)+2*(h(a+2)&2047):-1;
    const lit=(a,r)=>{
        if(!fit(a,2)||(h(a)&0xff00)!==(0x4800|r<<8))return null;
        const at=((a+4)&~3)+4*(h(a)&255);return fit(at,4)?{at,v:w(at)}:null;
    };
    const adapter=bl(p.box+44),bridge=bl(adapter+52),sprite=bl(bridge+74),
        t=lit(sprite+188,5),o=lit(sprite+190,0),noTag=lit(sprite+232,0),af=lit(sprite+250,0),cb=lit(sprite+254,0),
        animSet=bl(sprite+242),anim=lit(animSet+10,0),animOwner=lit(animSet+8,1);
    if(!t||!ew(t.v,24)||(t.v&3)||!o||(o.v&3)||!fit(o.v,8)||w(o.v)!==0xc0000000||w(o.v+4)!==0||
        noTag?.v!==0xffff||!af||(af.v&3)||!fit(af.v,4)||!cb||!(cb.v&1)||!eq(cb.v-1,[0x4770])||
        !anim||(anim.v&3)||!fit(anim.v,4)||animOwner?.v!==t.v||
        !eq(animSet,[0xb500,0x0600,0x2800,0xd107])||!eq(animSet+12,[0x6088,0xe007])||
        !eq(animSet+32,[0xbc01,0x4700])||
        bl(sprite+120)!==bl(sprite+132)||!fit(bl(sprite+120),2)||
        !eq(sprite+116,[0x2080,0x0180])||!eq(sprite+124,[0x1c07,0x2f00,0xd008,0x2020])||
        !eq(sprite+136,[0x4680,0x2800,0xd108])||
        !eq(sprite+192,[0x4684,0x9906,0x0409,0x9109,0x9a07,0x0412,0x920a,0x2380,0x011b,0x4640,0x1c39,
            0x1c1e,0x2203,0x6001,0x8083,0x3008,0x1989,0x3a01,0x2a00,0xdaf8])||
        !eq(sprite+234,[0x8028,0x4660,0x6068,0x4648])||!eq(sprite+246,[0x4641,0x60e9])||
        !eq(sprite+252,[0x6128])||!eq(sprite+256,[0x6168])||bl(sprite+274)<0||
        !eq(sprite+278,[0x9a09,0x1411,0x980a,0x1402,0x1c28,0x2300]))return null;
    const creator=bl(sprite+290),arena=lit(creator+12,0),ctor=bl(creator+48),ctorArena=lit(ctor+42,1);
    if(!arena||!ew(arena.v,64*68)||(arena.v&3)||ctorArena?.v!==arena.v||
        !eq(creator,[0xb5f0,0xb081,0x1c07,0x061b,0x0e1c,0x2300])||
        !eq(creator+14,[0x4684,0x040d,0x0416,0x0118,0x18c0,0x0080,0x4460,0x303e,0x7800,0x07c0,0x2800,0xd10c,
            0x9400,0x1c18,0x1c39,0x142a,0x1433])||
        !eq(creator+52,[0x0600,0x0e00,0xe008])||
        !eq(creator+64,[0x1c58,0x0600,0x0e03,0x2b3f,0xd9e4,0x2040,0xb001,0xbcf0,0xbc02,0x4708])||
        !eq(ctor,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x4688,0x1c15,0x1c1e,0x9c08,0x0600,0x0e00,0x4682])||
        !eq(ctor+36,[0x0100,0x4450,0x0080])||!eq(ctor+44,[0x1847,0x1c38])||!fit(bl(ctor+48),2)||
        !eq(ctor+94,[0x4641,0x6848,0x6841,0x6800,0x6038,0x6079,0x4641,0x6888,0x60b8,0x6908,0x6138,0x6179,0x6948,0x61f8]))return null;
    const data=[t,o,noTag,af,cb,anim,animOwner,arena,ctorArena];
    if(isProtected(o.v,8)!==false||
        [[p.box,98],[adapter,64],[bridge,96],[sprite,340],[animSet,36],[creator,84],[ctor,126],[anim.v,4],[af.v,4],
            ...data.map(x=>[x.at,4]),...p.rows.flatMap(r=>[r.graphics,r.palette].flatMap(a=>[[a.descriptor,8],[a.source,a.bytes]]))]
            .some(([a,n])=>overlaps(o.v,8,a,n)))return null;
    return {sites:[ctor+98,ctor+100],template:t.v,oam:o.v,anim:anim.v,affine:af.v,callback:cb.v,
        spriteArena:arena.v,tagChoices:p.rows.map(r=>r.id),first:w(o.v),second:w(o.v+4),
        fromCreator:(creator+52)|1,fromPortrait:(sprite+294)|1};
}
function prepare(rom,portraitPlans,isProtected=()=>false){
    const plans=[],sites=new Map();
    if(!Array.isArray(portraitPlans)||portraitPlans.length>16)return {plans,sites,oamSites:sites};
    for(const p of portraitPlans){
        const q=prove(rom,p,isProtected);if(!q)continue;
        if(q.sites.some(a=>sites.has(a)))return {plans:[],sites:new Map(),oamSites:new Map()};
        const i=plans.push(q)-1;
        q.sites.forEach((a,j)=>{
            const test=`NativePortraitOam.matches${i}(g,R[8],R[0])`,body=`NativePortraitOam.word${i}(g,R[0],${j===0})`;
            sites.set(a,{test,body,reg:j===0?1:0,hi:j===0});
        });
    }
    return {plans,sites,oamSites:sites};
}
function emit(dir,plans){
    if(!plans.length)return;
    const out=["package com.gba2apk.game;","final class NativePortraitOam {",
        "private static boolean word(Game g,int off,int v){return g.copyStackWordAvailable(off)&&g.copyStackWord(off)==v;}",
        "private static boolean ew(int a,int n){return (a&3)==0&&a>=0x02000000&&a<=0x02040000-n;}",
        "private static boolean over(int a,int n,int b,int m){return a<b+m&&b<a+n;}"];
    for(const [i,p] of plans.entries()){
        const delta=o=>hex(p.template+o)+"-sp";
        const tags=p.tagChoices.map(r=>"tag!="+r).join("&&");
        out.push(`static boolean matches${i}(Game g,int src,int ptr){int[] r=g.R;int sp=r[13],index=r[10];`,
            "if((sp&3)!=0||!(sp>=0x02000000&&sp<=0x0203ffc8||sp>=0x03000000&&sp<=0x03007fc8))return false;",
            `if(src!=${hex(p.template)}||ptr!=${hex(p.oam)}||r[8]!=src||index<0||index>=64||r[7]!=${hex(p.spriteArena)}+68*index||`,
            `   !word(g,28,${hex(p.fromCreator)})||!word(g,32,0)||!word(g,40,src)||!word(g,44,2048)||!word(g,52,${hex(p.fromPortrait)}))return false;`,
            `if(!g.copyStackWordAvailable(${delta(0)})||!word(g,${delta(4)},ptr)||!word(g,${delta(8)},${hex(p.anim)})||`,
            `   !g.copyStackWordAvailable(${delta(12)})||!word(g,${delta(16)},${hex(p.affine)})||!word(g,${delta(20)},${hex(p.callback)}))return false;`,
            `int tags=g.copyStackWord(${delta(0)}),tag=tags>>>16;if((tags&65535)!=65535||(${tags}))return false;`,
            `int table=g.copyStackWord(${delta(12)});if(!ew(table,32)||over(table,32,src,24)||!g.copyStackWordAvailable(table-sp))return false;`,
            "int base=g.copyStackWord(table-sp);if(!word(g,48,base)||!ew(base,8192)||over(base,8192,table,32)||over(base,8192,src,24))return false;",
            "for(int j=0;j<4;j++){int off=table+8*j-sp;",
            "   if(!word(g,off,base+2048*j)||!g.copyStackWordAvailable(off+4)||(g.copyStackWord(off+4)&65535)!=2048)return false;}",
            "return true;}",
            `static int word${i}(Game g,int ptr,boolean hi){return g.readProvedCartWord(ptr+(hi?4:0),hi?${hex(p.second)}:${hex(p.first)});}`);
    }
    out.push("}");
    fs.writeFileSync(path.join(dir,"NativePortraitOam.java"),out.join("\n")+"\n",{flag:"wx"});
}
module.exports={prove,prepare,emit};
