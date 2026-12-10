"use strict";
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n,hex=x=>"0x"+x.toString(16);

// Only the six base stats consumed inside the original constructor's
// CalculateMonStats, and the five non-HP nature modifier lanes it calls.
// The engine still calculates level, IV/EV, derived HP and all stat writes.
function discover(rom,{give,includeNature=true}={},isProtected=()=>false){
    if(give?.kind!=="starter-give-native"||give.species?.length!==3||typeof isProtected!=="function")return null;
    const structure=discoverConstructor(rom,{...give.native,level:give.records?.[0]?.operands?.[1],
        species:give.species,includeNature},isProtected);
    return structure?{kind:"starter-creation-stat-fields",give,...structure}:null;
}
function discoverConstructor(rom,{create,calc,level,species:ids,includeNature=true}={},isProtected=()=>false){
    if(!Array.isArray(ids)||!ids.length||ids.length>3||typeof isProtected!=="function")return null;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const b=p=>rom.readUInt8(p-ROM),h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,a.length*2)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,i)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|i<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    if(!Number.isInteger(level)||level<1||level>100||
        !eq(create,[0xb5f0,0x4647,0xb480,0xb087])||!eq(create+94,[0x4640])||bl(create+96)!==calc||
        !eq(create+100,[0xb007,0xbc08,0x4698,0xbcf0,0xbc01,0x4700])||
        !eq(calc,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb090,0x1c05])||
        !eq(calc+180,[0x1c28,0x210b,0x2200])||!eq(calc+190,[0x0400,0x0c07,0x1c28])||
        !eq(calc+200,[0x0600,0x0e00,0x9000,0x1c28,0x2138,0x466a]))return null;
    const hp=lit(calc+236,1),other=lit(calc+314,0),div=bl(calc+272),set=bl(calc+212),
        get=bl(calc+186),levelOf=bl(calc+196),special=lit(calc+216,0),natureOf=bl(calc+358),modify=bl(calc+372);
    if(!hp||hp.v!==other?.v||(hp.v&3)||!special||!fit(get,2)||!fit(levelOf,2)||!fit(set,2)||!fit(div,2)||
        !eq(calc+218,[0x4287,0xd106])||
        !eq(calc+238,[0x00fa,0x1bd0,0x0080,0x1840,0x7800,0x0040,0x1981,0x1c20,0x1c16,0x2800,0xda00,
            0x3003,0x1080,0x1808,0x9c00,0x4360,0x2164])||
        !eq(calc+276,[0x1900,0x300a,0x9001])||!eq(calc+306,[0x1c28,0x213a])||bl(calc+310)!==set||
        !eq(calc+316,[0x1bf1,0x0089,0x180e,0x7870,0x0040,0x4652,0x1881,0x4648]))return null;
    const offsets=[322,392,462,532,602],ev=[[],[0x9b08,0x18c1,0x9809],[0x9a0a,0x1881,0x980b],
        [0x9b0c,0x18c1,0x980d],[0x9a0e,0x1881,0x980f]],links=[];
    for(let i=0;i<5;i++){
        const p=calc+offsets[i],stat=i+1,slot=stat+1;
        if(i&&!eq(p,[0x7870+(i<<6),0x0040,...ev[i]]))return null;
        if(!eq(p+10,[0x2800,0xda00,0x3003,0x1080,0x1808,0x9900,0x4348,0x2164])||bl(p+26)!==div||
            !eq(p+30,[0x3005,0x9000|slot,0x1c28])||bl(p+36)!==natureOf||
            !eq(p+40,[0x0600,0x0e00,0xac00|slot,0x8821,0x2200|stat])||bl(p+50)!==modify||
            !eq(p+54,[0x0400,0x0c00,0x9000|slot,0x1c28,0x213a+stat,0x1c22])||bl(p+66)!==set)return null;
        links.push((p+54)|1);
    }
    const table=lit(modify+30,0),divNature=bl(modify+78);
    if(!eq(natureOf,[0xb500,0x2100,0x2200])||bl(natureOf+6)!==get||
        !eq(natureOf+10,[0x2119])||!fit(bl(natureOf+12),2)||!eq(natureOf+16,[0x0600,0x0e00,0xbc02,0x4708])||
        !eq(modify,[0xb530,0x0600,0x0e04,0x0409,0x0c0b,0x0612,0x0e15,0x20ff,0x0600,0x1812,
            0x0e12,0x2a04,0xd901,0x1c18,0xe01d])||
        !eq(modify+32,[0x00a1,0x1909,0x3901,0x1869,0x1809,0x7809,0x0609,0x1609,0x2001,0x4240,
            0x4281,0xd005,0x2901,0xd10d,0x206e,0xe002])||
        !eq(modify+68,[0x205a,0x4358,0x0400,0x0c00,0x2164])||!fit(divNature,2)||
        !eq(modify+82,[0x0400,0x0c00,0xe000,0x1c18,0xbc30,0xbc02,0x4708])||
        !table||!fit(table.v,125)||includeNature&&isProtected(table.v,125)!==false)return null;
    const protectedSpans=[[create,112],[calc,700],[natureOf,24],[modify,96],[hp.at,4],[other.at,4],[table.at,4],
        [get,2],[levelOf,2],[set,2],[div,2],[divNature,2]];
    if(protectedSpans.some(([p,n])=>over(table.v,125,p,n)))return null;
    const natures=includeNature?Array.from({length:25},(_,n)=>Array.from({length:5},(_,s)=>b(table.v+5*n+s))):null;
    if(natures?.some((a,n)=>a.some((v,s)=>v!==(Math.floor(n/5)===n%5?0:s===Math.floor(n/5)?1:s===n%5?255:0))))return null;
    const rows=[];
    for(const species of ids){
        if(!Number.isInteger(species)||species<1||species>1023||species===special.v||rows.some(r=>r.species===species))return null;
        const row=hp.v+28*species;
        if(!fit(row,6)||isProtected(row,6)!==false||over(row,6,table.v,125)||
            protectedSpans.some(([p,n])=>over(row,6,p,n)))return null;
        const stats=Array.from({length:6},(_,j)=>b(row+j));
        if(stats.includes(0))return null;
        rows.push({species,row,stats});
    }
    return {level,base:hp.v,rows,natures,natureBase:includeNature?table.v:null,links,
        sites:[calc+246,...offsets.map(o=>calc+o)],natureSite:includeNature?modify+42:null,entryLink:(create+100)|1,
        targets:[calc+1,natureOf+1,modify+1]};
}
function source(q){
    const out=["package com.gba2apk.game;","final class NativeStarterStats {",
        "    private static boolean box(int b){return (b&3)==0&&((b>=0x02000000&&b<=0x02040000-100)||(b>=0x03000000&&b<=0x03008000-100));}",
        "    private static boolean saved(Game g,int o,int v){return g.copyStackWordAvailable(o)&&g.copyStackWord(o)==v;}",
        "    static int stat(Game g,int i){int[] r=g.R;int p=i==0?r[0]:r[6]+i;",
        `        if(i>=0&&i<6&&box(r[5])&&saved(g,0,${q.level})&&saved(g,92,${hex(q.entryLink)}))switch(r[7]){`];
    for(const {species,row,stats} of q.rows){
        out.push(`        case ${species}: if(p==${hex(row)}+i)switch(i){`);
        stats.forEach((v,i)=>out.push(`            case ${i}: return g.readProvedCartByte(p,${v});`));
        out.push("            default:break;} break;");
    }
    out.push("        default:break;}","        return g.rb(p);","    }");
    if(q.natures){
        out.push(`    private static final int[] LINKS={${q.links.map(hex).join(",")}};`,
            `    private static final byte[] NATURE={${q.natures.flat().map(x=>x===255?-1:x).join(",")}};`,
            "    static int nature(Game g){int[] r=g.R; int p=r[1], id=r[4], stat=r[5]-1;",
            `        if(id>=0&&id<25&&stat>=0&&stat<5&&r[14]==LINKS[stat]&&saved(g,12,${q.level})&&saved(g,104,${hex(q.entryLink)})&&g.copyStackWordAvailable(4)&&box(g.copyStackWord(4))){`,
            "            switch(r[7]){",
            `            ${q.rows.map(x=>"case "+x.species+":").join(" ")}`,
            `                int i=5*id+stat;if(p==${hex(q.natureBase)}+i)return g.readProvedCartByte(p,NATURE[i]&255);break;`,
            "            default:break;}",
            "        }",
            "        return g.rb(p);","    }");
    }
    return [...out,"}",""].join("\n");
}
function sites(q){
    if(q?.kind!=="starter-creation-stat-fields")return new Map();
    const m=new Map(q.sites.map((at,i)=>[at,`R[0]=NativeStarterStats.stat(g,${i});`]));
    if(q.natureSite!==null)m.set(q.natureSite,"R[1]=NativeStarterStats.nature(g);");
    return m;
}
function emit(dir,q){require("node:fs").writeFileSync(require("node:path").join(dir,"NativeStarterStats.java"),source(q));}
module.exports={discover,discoverConstructor,source,sites,emit};
