"use strict";

const hex=n=>"0x"+(n>>>0).toString(16);
const ROM=0x08000000, GROUP_STRIDE=4*101, SPECIES_STRIDE=28, GROWTH_LANE=19, GROUPS=6;

// Original constructor data only. No species-info span, level range, learnset,
// or global ROM read entitlement is returned.
function discover(rom,{give}={},isProtected=()=>false){
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,i)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|i<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    const n=give?.native,record=give?.records?.[0], rows=give?.choice?.rows;
    if(give?.kind!=="starter-give-native"||give.records?.length!==1||!record||
        record.kind!=="give-native-party-creature"||record.offset!==give.offset||
        give.frontier!==give.offset+15||!fit(give.offset,15)||
        record.operands?.length!==6||record.operands[1]!==5||rom.readUInt8(give.offset+3-ROM)!==5||
        give.choice?.kind!=="offline-object-choice-proof"||rows?.length!==3||
        give.species?.length!==3||new Set(give.species).size!==3)return null;
    const {box,create,give:nativeGive}=n??{}, wrapper=record.target-1, level=record.operands[1];
    if(!(record.target&1)||bl(wrapper+96)!==nativeGive||bl(nativeGive+54)!==create||
        !eq(wrapper,[0xb570,0x464e,0x4645,0xb460,0xb082])||!eq(nativeGive,[0xb5f0,0x4647,0xb480,0xb085])||
        !eq(create,[0xb5f0,0x4647,0xb480,0xb087])||
        !eq(box,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb088,0x1c07,0x9c10,0x9812,0x250e,0x446d,0x8029,0xae04,0x7032,0x466d,0x3511,0x702b])||
        !fit(box,0x124+44)||bl(create+66)!==box||!eq(create+56,[0x4640,0x1c31,0xaa04,0x7812,0x9b06]))return null;
    const slice=box+0x124, species=lit(slice,4), xp=lit(slice+30,1), writeData=bl(slice+40);
    if(!species||!xp||((species.v|xp.v)&3)||!fit(species.v,SPECIES_STRIDE)||
        !fit(xp.v,GROUPS*GROUP_STRIDE)||(xp.v+GROUPS*GROUP_STRIDE>species.v&&xp.v<species.v+SPECIES_STRIDE)||
        !eq(slice+2,[0x466a,0x89d1,0x00c8,0x1a40,0x0080,0x1900,0x7cc1,0x20ca,0x0040,0x1c0a,0x4342,0x466b,0x7c18,0x0080])||
        !eq(slice+32,[0x1840,0x1812,0x1c38,0x2119])||
        !eq(slice-12,[0x1c38,0x210b,0x466a,0x320e])||
        !eq(writeData,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x1c07,0x468a,0x1c14])||
        bl(slice-4)!==writeData)return null;
    const jump=lit(writeData+138,1);
    if(!jump||(jump.v&3)||!fit(jump.v,81*4)||
        !eq(writeData+128,[0x4650,0x2850,0xd900,0xe2c0,0x0080])||
        !eq(writeData+140,[0x1840,0x6800,0x4687])||
        !eq(writeData+32,[0x1c38,0x2200])||!eq(writeData+40,[0x4680]))return null;
    const leaf=w(jump.v+25*4);
    if(!eq(leaf,[0x7821,0x7860,0x0200,0x1809,0x78a0,0x0400,0x1809,0x78e0,0x0600,0x1809,0x4640,0x6041])||
        !fit(leaf+24,2)||(h(leaf+24)&0xf800)!==0xe000)return null;
    const finish=leaf+28+((h(leaf+24)<<21)>>20);
    const checksum=bl(finish+8), encrypt=bl(finish+16);
    if(!eq(finish,[0x4650,0x280a,0xdd06,0x1c38])||!eq(finish+12,[0x83b8,0x1c38])||
        !eq(finish+20,[0xbc38,0x4698,0x46a1,0x46aa,0xbcf0,0xbc01,0x4700])||
        !fit(checksum,2)||!fit(encrypt,2)||encrypt!==bl(writeData+122)||encrypt===bl(writeData+80))return null;
    const result=[], spans=[[slice-16,60],[species.at,4],[xp.at,4],[writeData,16],[give.offset,15],[create,112],[box,0x2d8],[nativeGive,142],[wrapper,124],[jump.at,4],[jump.v,81*4],[leaf,26],[finish,34],[writeData,146]];
    for(const [i,id] of give.species.entries()){
        const row=rows[i], setter=row?.records?.[3];
        if(!Number.isInteger(id)||id<1||id>1023||setter?.kind!=="var"||
            setter.operands?.[0]!==record.operands[0]||setter.operands?.[1]!==id||
            !fit(setter.offset,5)||setter.offset<row.root||setter.offset+5>row.frontier||
            h(setter.offset+1)!==record.operands[0]||h(setter.offset+3)!==id)return null;
        const growthAt=species.v+SPECIES_STRIDE*id+GROWTH_LANE;
        if(!fit(growthAt,1)||growthAt>=xp.v&&growthAt<xp.v+GROUPS*GROUP_STRIDE)return null;
        const growth=rom.readUInt8(growthAt-ROM),at=xp.v+growth*GROUP_STRIDE+4*level;
        if(growth>=GROUPS||!fit(at,4)||isProtected(at,4)||spans.some(([p,n])=>at<p+n&&p<at+4))return null;
        const value=w(at);
        if(!value||value>0x7fffffff)return null;
        result.push({species:id,growth,growthAt,at,value});
    }
    return {kind:"starter-experience-cell-proof",give,level,constructor:box,consumer:writeData,groupStride:GROUP_STRIDE,
        leaf,finish,links:[(slice+44)|1,(create+70)|1,(nativeGive+58)|1,(wrapper+100)|1],
        speciesStride:SPECIES_STRIDE,growthLane:GROWTH_LANE,rows:result,
        cells:[...new Set(result.map(r=>r.at))].map(at=>({at,width:4}))};
}

function sites(q){
    if(q?.kind!=="starter-experience-cell-proof")return new Map();
    return new Map([0,2,8,14].map((off,i)=>[q.leaf+off,`R[${i===0?1:0}]=NativeStarterExperience.read(g,${i});`]));
}
function source(q){
    const [setter,box,create,wrapper]=q.links.map(hex);
    return ["package com.gba2apk.game;","final class NativeStarterExperience {",
        "private static boolean word(Game g,int at,int v){return g.copyStackWordAvailable(at)&&g.copyStackWord(at)==v;}",
        "static int read(Game g,int i){int[] r=g.R;int p=r[4],b=r[7],sp=r[13],sub=r[8]-b;",
        "if((sp&3)==0&&(sp>=0x02000000&&sp<=0x02040000-196||sp>=0x03000000&&sp<=0x03008000-196)",
        "&&(b&3)==0&&(b>=0x02000000&&b<=0x02040000-80||b>=0x03000000&&b<=0x03008000-80)",
        `&&r[10]==25&&sub>=32&&sub<=68&&(sub-32)%12==0&&word(g,28,${setter})&&word(g,92,${box})&&word(g,144,${create})&&word(g,188,${wrapper})){`,
        ...q.cells.map(c=>`if(p==${hex(c.at)})switch(i){${Array.from({length:4},(_,i)=>`case ${i}:return g.readProvedCartByte(p+${i},${(q.rows.find(a=>a.at===c.at).value>>>(8*i))&255});`).join("")}}`),
        "}return g.rb(p+i);","}","}",""].join("\n");
}
function emit(dir,q){require("node:fs").writeFileSync(require("node:path").join(dir,"NativeStarterExperience.java"),source(q),{flag:"wx"});}
module.exports={discover,source,sites,emit};
