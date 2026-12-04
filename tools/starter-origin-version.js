"use strict";

const R=0x08000000, hex=n=>"0x"+(n>>>0).toString(16);
const over=(a,n,b,m)=>a<b+m&&b<a+n;

function discover(rom,{give}={},isProtected=()=>false){
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=R+0xc0&&p<=R+rom.length-n;
    const b=p=>rom.readUInt8(p-R),h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R);
    const eq=(p,a)=>!(p&1)&&fit(p,a.length*2)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    const record=give?.records?.[0],n=give?.native,{base,end,offset}=give??{};
    if(give?.kind!=="starter-give-native"||!n||give.records.length!==1||record?.kind!=="give-native-party-creature"||
        !fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||
        !fit(offset,15)||record.offset!==offset||give.frontier!==offset+15||
        b(offset)!==record.opcode||base+4*record.opcode>=end||w(base+4*record.opcode)!==record.target||
        !(record.target&1)||b(offset+3)!==5||record.operands?.[1]!==5)return null;
    const {create,box,give:award}=n, wrapper=record.target-1;
    if(!eq(wrapper,[0xb570,0x464e,0x4645,0xb460,0xb082])||bl(wrapper+96)!==award||
        !eq(award,[0xb5f0,0x4647,0xb480,0xb085])||bl(award+54)!==create||
        !eq(create,[0xb5f0,0x4647,0xb480,0xb087])||bl(create+66)!==box||
        !eq(box,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb088,0x1c07]))return null;
    const from=box+0x184, source=lit(from,2), setter=bl(from+6), dispatch=lit(setter+138,1);
    if(!source||!fit(source.v,1)||isProtected(source.v,1)!==false||
        !eq(from-10,[0x1c38,0x2124,0xaa04])||bl(from-4)!==setter||
        !eq(from+2,[0x1c38,0x2125])||!eq(from+10,[0x2004,0x9006,0x1c38,0x2126,0x464a])||bl(from+20)!==setter||
        !eq(setter,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x1c07,0x468a,0x1c14])||
        !eq(setter+64,[0x1c06,0x6839,0x1c38,0x2203])||!eq(setter+76,[0x1c05])||
        !eq(setter+128,[0x4650,0x2850,0xd900,0xe2c0,0x0080])||!eq(setter+140,[0x1840,0x6800,0x4687])||
        !dispatch||(dispatch.v&3)||!fit(dispatch.v,81*4))return null;
    const getter=bl(setter+72),leaf=w(dispatch.v+37*4),mask=lit(leaf+10,0);
    if(!eq(getter,[0xb570,0x1c05,0x1c08,0x0612,0x0e14,0x2600,0x2118])||!fit(bl(getter+14),2)||
        !eq(getter+18,[0x2817,0xd900,0xe143,0x0080])||
        !eq(leaf,[0x7821,0x200f,0x4001,0x01c9,0x886a])||mask?.v!==0xfffff87f||
        !eq(leaf+12,[0x4010,0x4308,0x8068])||!fit(leaf+18,2)||(h(leaf+18)&0xf800)!==0xe000)return null;
    const finish=leaf+22+((h(leaf+18)<<21)>>20),sum=bl(finish+8),encrypt=bl(finish+16);
    if(!eq(finish,[0x4650,0x280a,0xdd06,0x1c38])||!eq(finish+12,[0x83b8,0x1c38])||
        !eq(finish+20,[0xbc38,0x4698,0x46a1,0x46aa,0xbcf0,0xbc01,0x4700])||
        !fit(sum,2)||sum!==bl(setter+86)||!fit(encrypt,2)||encrypt!==bl(setter+122)||encrypt===bl(setter+80))return null;
    const value=b(source.v);
    if(value<1||value>15||[[base,end-base],[offset,15],[wrapper,124],[award,142],[create,112],[box,0x2d8],
        [setter,146],[dispatch.v,81*4],[leaf,20],[finish,34],[getter,33],[source.at,4],[dispatch.at,4],[mask.at,4]]
        .some(([p,n])=>over(p,n,source.v,1)))return null;
    return {kind:"starter-origin-version",give,site:leaf,source:source.v,value,lr:(getter+18)|1,
        links:[(from+10)|1,(create+70)|1,(award+58)|1,(wrapper+100)|1]};
}
function sites(q){
    return q?.kind==="starter-origin-version"?new Map([[q.site,"R[1]=NativeStarterOriginVersion.read(g);"]]):new Map();
}
function source(q){
    const [setter,box,award,wrapper]=q.links.map(hex);
    return ["package com.gba2apk.game;","final class NativeStarterOriginVersion {",
        "private static boolean word(Game g,int at,int v){return g.copyStackWordAvailable(at)&&g.copyStackWord(at)==v;}",
        "static int read(Game g){int[] r=g.R;int p=r[4],b=r[7],sp=r[13],sub=r[5]-b;",
        "if((sp&3)==0&&(sp>=0x02000000&&sp<=0x02040000-192||sp>=0x03000000&&sp<=0x03008000-192)",
        "&&(b&3)==0&&(b>=0x02000000&&b<=0x02040000-80||b>=0x03000000&&b<=0x03008000-80)",
        `&&p==${hex(q.source)}&&r[10]==37&&sub>=32&&sub<=68&&(sub-32)%12==0&&r[14]==${hex(q.lr)}`,
        `&&word(g,28,${setter})&&word(g,92,${box})&&word(g,144,${award})&&word(g,188,${wrapper}))return g.readProvedCartByte(p,${q.value});`,
        "return g.rb(p);","}","}",""].join("\n");
}
function emit(dir,q){require("node:fs").writeFileSync(require("node:path").join(dir,"NativeStarterOriginVersion.java"),source(q),{flag:"wx"});}
module.exports={discover,sites,source,emit};
