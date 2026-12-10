"use strict";
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n,hex=x=>"0x"+x.toString(16);

// Exact initial *empty* move-slot constructor. Does not admit move learning
// or replacement or any broader battle resource table.
function discover(rom,{give}={},isProtected=()=>false){
    if(give?.kind!=="starter-give-native"||give.species?.length!==3||typeof isProtected!=="function")return null;
    const row=give.records?.[0],level=row?.operands?.[1],box=give.native?.box;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const b=p=>rom.readUInt8(p-ROM),h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,i)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|i<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    if(row?.kind!=="give-native-party-creature"||!Number.isInteger(level)||level<1||level>100||
        !eq(box,[0xb5f0])||!eq(box+698,[0x1c38])||
        !eq(box+704,[0xb008,0xbc38,0x4698,0x46a1,0x46aa,0xbcf0,0xbc01,0x4700]))return null;
    const a=bl(box+700),getter=bl(a+18),levelGet=bl(a+30),ptr=lit(a+40,0),stop=lit(a+50,2),ptr2=lit(a+62,0),
        mask=lit(a+88,1),put=bl(a+102),repl=bl(a+122);
    if(!eq(a,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb081,0x4680,0x210b,0x2200])||
        !eq(a+22,[0x1c04,0x0424,0x0c24,0x4640])||!eq(a+34,[0x0600,0x0e00,0x4682])||
        !eq(a+42,[0x00a6,0x1830,0x6800,0x8801])||
        !eq(a+52,[0x0c10,0x4281,0xd028,0x4691,0x2300])||
        !eq(a+64,[0x1837,0x6838,0x1818,0x8802,0x21fe,0x0209,0x1c08,0x4010,0x4654,0x0261,0x4288,0xdc19])||
        !eq(a+90,[0x1c08,0x1c04,0x4014,0x4640,0x1c21,0x9300])||
        !eq(a+106,[0x0400,0x4649,0x0c0d,0x9b00,0x4548,0xd104,0x4640,0x1c21])||
        !eq(a+126,[0x9b00,0x3302,0x6838,0x1818,0x8800,0x42a8,0xd1d8,0xb001,0xbc38,0x4698,0x46a1,0x46aa,0xbcf0,0xbc01,0x4700])||
        !ptr||ptr2?.v!==ptr.v||(ptr.v&3)||stop?.v!==0xffff0000||mask?.v!==0x1ff||
        ![getter,levelGet,put,repl].every(x=>fit(x,2)))return null;
    const pp=lit(put+58,0),setter=bl(put+42),jump=lit(setter+138,1);
    if(!eq(put,[0xb5f0,0xb081,0x1c07,0x4668,0x8001,0x2500,0x466e,0x1c2c,0x340d,0x1c38,0x1c21,0x2200])||
        bl(put+24)!==getter||
        !eq(put+28,[0x0400,0x0c00,0x2800,0xd113,0x1c38,0x1c21,0x466a])||
        !eq(put+46,[0x1c29,0x3111,0x8830,0x0042,0x1812,0x0092])||
        !eq(put+60,[0x1812,0x1c38])||bl(put+64)!==setter||!eq(put+68,[0x8830,0xe00d])||
        !eq(put+92,[0x3501,0x2d03])||
        !pp||!eq(setter,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x1c07,0x468a,0x1c14])||
        !eq(setter+128,[0x4650,0x2850,0xd900,0xe2c0,0x0080])||
        !eq(setter+140,[0x1840,0x6800,0x4687])||!jump||(jump.v&3)||!fit(jump.v,4*81))return null;
    const ppLeaf=w(jump.v+4*17);
    if([18,19,20].some(i=>w(jump.v+4*i)!==ppLeaf)||
        !eq(ppLeaf,[0x4648,0x4450,0x3809,0x7821,0x7001])||
        !fit(ppLeaf+10,2)||(h(ppLeaf+10)&0xf800)!==0xe000)return null;
    const forbidden=[[box,720],[a,156],[getter,2],[levelGet,2],[put,112],[setter,148],[jump.v,4*81],
        [ppLeaf,12],[ptr.at,4],[ptr2.at,4],[stop.at,4],[mask.at,4],[pp.at,4],[jump.at,4]];
    const allowed=new Map();
    function data(p,n){
        if(!fit(p,n)||isProtected(p,n)!==false||forbidden.some(([q,m])=>over(p,n,q,m)))return false;
        const earlier=allowed.get(p);
        if(earlier!==undefined)return earlier===n;
        for(const [q,m] of allowed)if(over(p,n,q,m))return false;
        allowed.set(p,n);return true;
    }
    const rows=[];
    for(const species of give.species){
        if(!Number.isInteger(species)||species<1||species>1023||rows.some(r=>r.species===species))return null;
        const cell=ptr.v+4*species;
        if(!data(cell,4))return null;
        const list=w(cell),moves=[],seen=new Set(),values=[];
        if(list&1)return null;
        for(let i=0;i<=4;i++){
            const address=list+2*i;
            if(!data(address,2))return null;
            const value=h(address);values.push(value);
            if(value===65535)break;
            const learnt=value>>>9,id=value&511;
            if(learnt<1||learnt>100||id===0||i&&learnt<(values[i-1]>>>9))return null;
            if(learnt>level)break;
            if(i===4||seen.has(id))return null;
            const at=pp.v+12*id;
            if(!data(at,1))return null;
            const points=b(at);
            if(points<1||points>64)return null;
            seen.add(id);moves.push({id,level:learnt,at,points});
        }
        if(!moves.length)return null;
        rows.push({species,cell,list,values,moves});
    }
    return {kind:"starter-creation-initial-moves",give,level,rows,base:ptr.v,ppBase:pp.v,initial:a,
        initialLink:(box+704)|1,ppLink:(put+68)|1,putLink:(a+106)|1,
        words:[a+46,a+66,a+130],halves:[a+48,a+70,a+134],ppSite:ppLeaf+6,
        targets:[a+1,put+1,ppLeaf+1]};
}
function source(q){
    const out=["package com.gba2apk.game;","final class NativeStarterInitialMoves {",
        "    private static boolean box(int b){return (b&3)==0&&((b>=0x02000000&&b<=0x02040000-80)||(b>=0x03000000&&b<=0x03008000-80));}",
        "    private static boolean saved(Game g,int offset,int val){return g.copyStackWordAvailable(offset)&&g.copyStackWord(offset)==val;}",
        `    private static boolean init(Game g,int[] r){return box(r[8])&&r[10]==${q.level}&&saved(g,32,${hex(q.initialLink)});}`,
        "    static int word(Game g,int site){int[] r=g.R;int p=site==0?r[0]:r[7];",
        "        if(init(g,r)){"];
    for(const row of q.rows){
        const {cell,list,species,values}=row;
        out.push(`            if(p==${hex(cell)}&&r[6]==${4*species}&&(site==0?r[4]==${species}:site==1?r[3]>=0&&r[3]<${2*(values.length-(values[values.length-1]===65535?1:0))}&&(r[3]&1)==0:site==2&&r[3]>=2&&r[3]<${2*values.length}&&(r[3]&1)==0))return g.readProvedCartWord(p,${hex(list)});`);
    }
    out.push("        }","        return g.rw(p);","    }",
        "    static int half(Game g,int site){int[] r=g.R;int p=r[0];",
        "        if(init(g,r)){");
    for(const row of q.rows){
        const {cell,list,species,values}=row;
        out.push(`            if(site==0&&r[4]==${species}&&r[6]==${4*species}&&p==${hex(list)})return g.readProvedCartHalf(p,${values[0]});`);
        for(let i=0;i<values.length;i++){
            const site=i===0?"site==1":i===values.length-1&&values[i]===65535?"site==2":"(site==1||site==2)";
            out.push(`            if(${site}&&r[7]==${hex(cell)}&&r[6]==${4*species}&&r[3]==${2*i}&&p==${hex(list+2*i)})return g.readProvedCartHalf(p,${values[i]});`);
        }
    }
    out.push("        }","        return g.ldrh(p);","    }",
        "    static int pp(Game g){int[] r=g.R;int p=r[4],b=r[7],slot=r[10]-17,delta=r[9]-b-32;",
        `        if(box(b)&&slot>=0&&slot<4&&delta>=0&&delta<=36&&delta%12==0&&r[0]==r[9]+8+slot&&saved(g,0,b)&&saved(g,28,${hex(q.ppLink)})&&saved(g,52,${hex(q.putLink)})&&saved(g,88,${hex(q.initialLink)})&&g.copyStackWordAvailable(32)&&g.copyStackWordAvailable(48)&&g.copyStackWordAvailable(56)){`,
        "            int move=g.copyStackWord(32)&65535, cell=g.copyStackWord(48), i=g.copyStackWord(56);");
    for(const row of q.rows)row.moves.forEach((m,i)=>{
        out.push(`            if(cell==${hex(row.cell)}&&slot==${i}&&i==${2*i}&&move==${m.id}&&p==${hex(m.at)})return g.readProvedCartByte(p,${m.points});`);
    });
    out.push("        }","        return g.rb(p);","    }","}","");
    return out.join("\n");
}
function sites(q){
    if(q?.kind!=="starter-creation-initial-moves")return new Map();
    return new Map([...q.words.map((at,i)=>[at,`R[0]=NativeStarterInitialMoves.word(g,${i});`]),
        ...q.halves.map((at,i)=>[at,`R[${[1,2,0][i]}]=NativeStarterInitialMoves.half(g,${i});`]),
        [q.ppSite,"R[1]=NativeStarterInitialMoves.pp(g);"]]);
}
function emit(dir,q){require("node:fs").writeFileSync(require("node:path").join(dir,"NativeStarterInitialMoves.java"),source(q));}
module.exports={discover,source,sites,emit};
