"use strict";
const fs=require("fs"),path=require("path"),ROM=0x08000000,hex=n=>"0x"+(n>>>0).toString(16);
const overlap=(a,n,b,m)=>a<b+m&&b<a+n;
function prove(rom,p,isProtected=()=>false){
    if(![0,1].includes(p?.answer)||!(p.task&1)||p.records?.length!==1||
        p.records[0].kind!=="hide-starter-portrait"||p.records[0].offset!==p.offset||
        !Array.isArray(p.targets)||!p.targets.includes(p.task)||
        !p.targets.includes(p.records[0].target)||typeof isProtected!=="function")return null;
    const fit=(p,n)=>Number.isInteger(p)&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((v,i)=>v===null||h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    const record=p.records[0],base=p.base,end=p.end;
    if(!fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||!fit(p.offset,1))return null;
    const opcode=rom.readUInt8(p.offset-ROM),wrapper=record.target-1,hide=bl(wrapper+4),taskLit=lit(hide+2,0),dispatch=base+4*opcode;
    if(record.opcode!==opcode||dispatch>=end||w(dispatch)!==record.target||
        !eq(wrapper,[0xb510,0x1c04,null,null,0x1c01,0x2900,0xd004,0x1c20])||
        !eq(hide,[0xb500])||taskLit?.v!==p.task)return null;
    const t=p.task-1,box=bl(t+66),returnWrapper=bl(box+32),cleanup=bl(returnWrapper+6);
    const arena=lit(cleanup+12,0),src=lit(cleanup+142,0),free=bl(cleanup+130);
    const freeArena=lit(free+4,0),allocator=bl(free+8);
    if(!eq(t+40,[0x2802,0xd002,0x2803,0xd011,0xe016,0x200c,0x5e21,0x0108,0x1840,0x0080,null,0x1840,0x7b21])||
        !eq(t+70,[0x8920,0x3001,0x8120,0xe008])||
        !eq(box,[0xb530,0x1c04,0x0609,0x0e0d])||!eq(box+12,[0x7860,0x0780,0x2800,0xd004,0x78e0,0x0680,0x0ec0])||
        !eq(box+30,[0x1c28])||!eq(box+36,[0xbc30,0xbc01,0x4700])||
        !eq(returnWrapper,[0xb500,0x0400,0x0c00,null,null,0x0400,0x0c00,0xbc02,0x4708])||
        !arena||arena.v<0x02000000||arena.v>0x0203ffa0||(arena.v&3)||!src||!fit(src.v,12)||(src.v&3)||
        !eq(cleanup,[0xb5f0,0x4647,0xb480,0x0400,0x0c04,0x2200,null,0x7a81,0x1c03,0x42a1,0xd00c,0x1c19,0x1c50,0x0600,0x0e02,0x2a07,0xd806,0x0050,0x1880,0x0080,0x1840,0x7a80,0x42a0,0xd1f3,0x2a08,0xd105])||
        !eq(cleanup+64,[0x0050,0x1880,0x0080,0x18c5,0x6829,0x4688,0x1d19,0x1840,0x6807,0x8929])||
        !eq(cleanup+128,[0x4640,null,null,0x1c38,null,null,0x1c29,null,0xc81c,0xc11c,0x2000,0xbc08,0x4698,0xbcf0,0xbc02,0x4708])||
        bl(cleanup+136)!==free||!freeArena||!eq(free,[0xb500,0x1c01,null,0x6800,null,null,0xbc01,0x4700])||
        // Both helpers pop the return PC into a low register, not into
        // LR. On the normal no-further-BL allocator path the live LR
        // still names its call inside free(), not the edge back to cleanup.
        !eq(allocator,[0xb5f0,0x2900,0xd10a])||
        !eq(allocator+0xb6,[0x68a0,0x6841,0x3110,0x6862,0x1889,0x6041,0xbcf0,0xbc01,0x4700]))return null;
    // An independent original caller proves this is the per-slot empty
    // template, not an OAM prefix or a neighboring raw resource.
    const inits=[];
    for(let i=Math.max(ROM+0xc0,cleanup-1536);i<cleanup;i+=2){
        if(!eq(i,[0xb5f0,null,null,0x2207,0x1c19,0x1c20,0xc8e0,0xc1e0,0x330c,0x3a01,0x2a00,0xdaf7,0x2000,0xbcf0,0xbc02,0x4708]))continue;
        const a=lit(i+2,4),b=lit(i+4,3);
        if(a?.v===src.v&&b?.v===arena.v)inits.push({i,a,b});
    }
    if(inits.length!==1)return null;
    const {i,a,b}=inits[0],words=[w(src.v),w(src.v+4),w(src.v+8)];
    if(words.some(x=>x!==0)||isProtected(src.v,12)!==false||
        [[base,end-base],[p.offset,1],[wrapper,32],[hide,54],[taskLit.at,4],[t,102],[box,44],[returnWrapper,18],[cleanup,160],[free,16],[allocator,0xc8],[i,32],...[arena,src,freeArena,a,b].map(q=>[q.at,4])]
            .some(([x,n])=>overlap(x,n,src.v,12)))return null;
    return {site:cleanup+144,source:src.v,arena:arena.v,words,
        links:[(free+12)|1,(returnWrapper+10)|1,(box+36)|1,(t+70)|1]};
}
function prepare(rom,receipts,isProtected=()=>false){
    const plans=[],sites=new Map();
    if(!Array.isArray(receipts)||receipts.length>16)return {plans,sites};
    for(const p of receipts){
        const q=prove(rom,p,isProtected);if(!q)continue;
        const prev=sites.get(q.site);
        if(prev){
            if(plans.some(x=>JSON.stringify(x)===JSON.stringify(q)))continue;
            return {plans:[],sites:new Map()};
        }
        sites.set(q.site,`NativePortraitCleanup.copy${plans.push(q)-1}(g)`);
    }
    return {plans,sites};
}
function emit(dir,plans){
    if(!plans.length)return;
    const out=["package com.gba2apk.game;","final class NativePortraitCleanup {",
        "private static boolean word(Game g,int at,int v){return g.copyStackWordAvailable(at)&&g.copyStackWord(at)==v;}"];
    for(const [i,p] of plans.entries()){
        const [lr,wrapper,box,task]=p.links.map(hex);
        out.push(`static boolean copy${i}(Game g){int[] r=g.R;int s=r[0],d=r[1],sp=r[13],slot=d-${hex(p.arena)};`,
            `if(r[14]!=${lr}||s!=${hex(p.source)}||r[5]!=d||slot<0||slot>=96||slot%12!=0||r[4]<0||r[4]>255)return false;`,
            "if((sp&3)!=0||!(sp>=0x02000000&&sp<=0x0203ffd8||sp>=0x03000000&&sp<=0x03007fd8))return false;",
            `if(!word(g,20,${wrapper})||!word(g,24,${box})||!word(g,36,${task})||g.rb(d+10)!=r[4])return false;`,
            ...p.words.map((v,j)=>`r[${2+j}]=g.readProvedCartWord(s+${4*j},${hex(v)});`),
            "r[0]=s+12;return true;}");
    }
    out.push("}");
    fs.writeFileSync(path.join(dir,"NativePortraitCleanup.java"),out.join("\n")+"\n",{flag:"wx"});
}
module.exports={prove,prepare,emit};
