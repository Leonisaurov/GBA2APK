"use strict";
const fs=require("fs"),path=require("path"),find=require("./halfword-candidates");
const ROM=0x08000000,HEADER=0xc0,IWRAM=0x03000000,END=0x03007ffc;
const lambdaHex=n=>"0x"+(n>>>0).toString(16);
const overlaps=(a,n,b,m)=>a<b+m&&b<a+n;

// A save section directory is not a blob: each field is an unsigned offset
// into one of three disjoint source buffers, plus a payload byte count.
function inspect(rom,begin){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const valid=(p,n)=>Number.isInteger(p)&&p>=HEADER&&p+n<=rom.length;
    const thumb=(p,ops)=>!(p&1)&&valid(p,2*ops.length)&&ops.every((op,i)=>{
        const mask=(op&0xf800)===0x4800||(op&0xf000)===0x3000||(op&0xf000)===0x2000?0xff00:
            op===0xf000||op===0xf800?0xf800:0xffff;
        return (h(p+2*i)&mask)===op;
    });
    const lit=p=>{
        const at=((p+4)&~3)+(h(p)&255)*4;
        return valid(at,4)?{at,value:w(at)}:null;
    };
    const branch=p=>p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047);
    const signature=[0xb530,0x4b00,0x4800,0x4a00,0x8811,0x6800,0x1840,0x6018,0x8850,0x8098,
        0x4d00,0x3300,0x3200,0x2400,0x8810,0x6829,0x1809,0x6019,0x8850,0x8098,0x3300,0x3200,
        0x3c00,0x2c00,0xdaf4,0x2400,0x4900,0x4d00,0x4800,0x1c0b,0x3300,0x1c02,0x3200,0x8810,
        0x6829,0x1809,0x6019,0x8850,0x8098,0x3300,0x3200,0x3400,0x2c00,0xddf4,0xbc30,0xbc01,0x4700];
    if(!thumb(begin,signature))return null;
    const exact=[[0x16,8],[0x18,4],[0x28,8],[0x2a,4],[0x2c,1],[0x2e,0],
        [0x4e,8],[0x50,4],[0x52,1]];
    if(exact.some(([at,n])=>(h(begin+at)&255)!==n))return null;
    const n1=(h(begin+0x1a)&255)+1,middle=1+n1,n2=(h(begin+0x54)&255)-middle+1,total=middle+n2;
    if(n1<2||n2<2||total>32||(h(begin+0x32)&255)!==middle||
        (h(begin+0x3c)&255)!==8*middle||(h(begin+0x40)&255)!==4*middle)return null;
    const refs=[2,4,6,20,52,54,56].map(off=>lit(begin+off));
    if(refs.some(r=>!r||overlaps(r.at,4,begin,94)))return null;
    const [dest,one,source,two,destAgain,three,sourceAgain]=refs.map(r=>r.value);
    if(dest!==destAgain||source!==sourceAgain||[dest,one,two,three].some(p=>p<IWRAM||p>END||(p&3))||
        dest+8*total>END||new Set([one,two,three]).size!==3||
        [one,two,three].some(p=>overlaps(p,4,dest,8*total)))return null;
    const at=source-ROM;
    if(!valid(at,4*total)||(at&3)||overlaps(at,4*total,begin,94)||
        refs.some(r=>overlaps(at,4*total,r.at,4)))return null;

    // Cross-check a real saving caller that enumerates the same 8-byte
    // records and copies payloads, leaving the proven sector footer intact.
    let footer=0;
    for(let p=Math.max(HEADER,begin-0x500);p<begin+0x500&&valid(p,6);p+=2){
        if(!thumb(p,[0x4900,0xf000,0xf800])||!lit(p)||lit(p).value!==dest)continue;
        const driver=branch(p+2);
        if(!thumb(driver,[0xb5f0,0x1c0f,0x0400,0x0c02,0x4900,0x4800,0x6008,
            0x4800,0x4282,0xd00d,0x1c10,0x1c39,0xf000,0xf800])||
           !thumb(driver+0x64,[0x2c00,0xd9f6])||(h(driver+0x64)&255)!==total-1)continue;
        const write=branch(driver+0x18);
        if(!thumb(write+0x3a,[0x00f0,0x1900,0x6801,0x468a,0x8884])||
            !thumb(write+0x64,[0x4660,0x6801,0x4a00,0x1888,0x8006])||
            !thumb(write+0x84,[0x42a3,0xd20b,0x4662,0x6811,0x18c9,0x4656,0x18f0,
                0x7800,0x7008,0x1c58,0x0400,0x0c03,0x42a3,0xd3f4]))continue;
        const t=lit(write+0x68);
        if(!t||t.value<0x3f4||t.value>0x1ff4||(t.value&15)!==4)continue;
        if(overlaps(at,4*total,p,6)||overlaps(at,4*total,driver,0x68)||overlaps(at,4*total,write,0xa0)||
            overlaps(at,4*total,t.at,4))return null;
        footer=t.value;break;
    }
    if(!footer)return null;
    const sections=[];
    for(const size of [1,n1,n2]){
        let expected=0;
        for(let i=0;i<size;i++){
            const p=at+4*sections.length,offset=h(p),bytes=h(p+2);
            if(offset!==expected||bytes<4||bytes>footer||(bytes&3)||offset+bytes>65536)return null;
            sections.push({offset,bytes});expected+=bytes;
        }
    }
    return {site:ROM+begin,source,dest,middle,sections};
}
function prepare(rom){
    const plans=[],sites=new Map();
    if(rom.length<HEADER+94)return {plans,sites};
    for(const p of find(rom,0xffff,0xb530,HEADER,rom.length-93)){
        const plan=inspect(rom,p);
        if(!plan)continue;
        const i=plans.push(plan)-1;
        const cases=[
            [8,1,0,"R[3]",0],[16,0,2,"R[3]",0],
            [28,0,0,"R[3]",1],[36,0,2,"R[3]",1],
            [66,0,0,"R[3]",2],[74,0,2,"R[3]",2]
        ];
        for(const [off,reg,field,cursor,group] of cases)
            sites.set(plan.site+off,`R[${reg}]=NativeSaveSectionLayout.field${i}(g,R[2],${cursor},R[4],${field},${group});`);
        if(plans.length>=8)break;
    }
    return {plans,sites};
}
function emit(dir,plans){
    const lines=["package com.gba2apk.game;","final class NativeSaveSectionLayout {"];
    for(const [i,p] of plans.entries()){
        const total=p.sections.length;
        lines.push(`    private static final int[] OFFSET${i}={${p.sections.map(r=>r.offset)}};`,
            `    private static final int[] LENGTH${i}={${p.sections.map(r=>r.bytes)}};`,
            `    static int field${i}(Game g,int source,int dest,int remaining,int field,int group){`,
            `        int delta=source-${lambdaHex(p.source)},row=delta>>>2;`,
            `        if(row>=${total}||(delta&3)!=0||dest!=${lambdaHex(p.dest)}+8*row||`,
            `            !(group==0?row==0:group==1?row>0&&row<${p.middle}&&remaining==${p.middle}-1-row:row>=${p.middle}&&remaining==row))`,
            "            return g.ldrh(source+field);",
            `        return field==0?OFFSET${i}[row]:LENGTH${i}[row];`,
            "    }");
    }
    lines.push("}");
    fs.writeFileSync(path.join(dir,"NativeSaveSectionLayout.java"),lines.join("\n")+"\n",{flag:"wx"});
}
module.exports={inspect,prepare,emit};

// The managed SRAM implementation publishes a media descriptor from a
// verified trait table. Recognize geometry, not an arbitrary ROM struct.
function prepareSramMedia(rom){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),sites=new Map(),media=new Set(),tables=new Map(),targets=new Map();
    const valid=(p,n)=>p>=HEADER&&p+n<=rom.length,shape=(p,s)=>valid(p,2*s.length)&&s.every((v,j)=>v===h(p+2*j));
    const literal=(p,r)=>{
        if(!valid(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+(h(p)&255)*4;
        return valid(at,4)?{at,value:w(at)}:null;
    };
    function thunk(p,reg){
        if(!valid(p,4)||(h(p)&0xf800)!==0xf000||(h(p+2)&0xf800)!==0xf800)return false;
        const target=p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047);
        return shape(target,[0x4700|reg<<3]);
    }
    for(const p of find(rom,0xffff,0x60ac,HEADER+4,rom.length-7)){
        if(!shape(p-2,[0x9c46,0x60ac,0x60e8,0x002e]))continue;
        const table=literal(p-4,0),at=table?.value-ROM;
        if(!table||!valid(at,32)||(at&3)||w(at+4)!==0||w(at+8)!==1||
            overlaps(at,32,p-4,12)||overlaps(at,32,table.at,4))continue;
        const roles=[0,12,16,20,24,28].map(i=>w(at+i));
        if(roles.some(v=>!(v&1)||!valid(v-ROM-1,2)))continue;
        const f=roles.map(v=>v-ROM-1);
        if(!shape(f[0],[0x4770])||!shape(f[1],[0x2100,0x7001])||!shape(f[1]+6,[0x6041,0x4770])||
            !shape(f[2],[0xb5b0,0xaf02,0x185c,0x2003,0x428c])||
            !shape(f[4],[0x2006,0x4770])||
            !shape(f[5],[0xb5b0,0xaf02,0x185c,0x2003,0x428c]))continue;
        const spec=literal(f[1]+4,1),base=spec?.value-ROM;
        if(!spec||!valid(base,12)||(base&3)||w(base)!==0||w(base+4)!==32768||w(base+8)!==0||
            overlaps(base,12,at,32)||overlaps(base,12,p-4,12)||overlaps(base,12,f[1],10)||
            overlaps(base,12,table.at,4)||overlaps(base,12,spec.at,4))continue;
        media.add(spec.value);tables.set(table.value,new Map([[16,roles[2]],[24,roles[4]],[28,roles[5]]]));
        if(tables.size>=16)break;
    }
    if(!media.size)return {media,sites,targets};
    const read=(at,reg,base,field,value,method)=>{
        const guard=[...media].map(a=>`R[${base}]==${lambdaHex(a)}`).join("||");
        sites.set(ROM+at,`R[${reg}]=(${guard})?${value}:g.${method}(R[${base}]+${field});`);
    };
    const slot=(p,reg,base,offset)=>{
        const terms=[...tables].map(([k,v])=>`R[${base}]==${lambdaHex(k)}?${lambdaHex(v.get(offset))}:`).join("");
        sites.set(ROM+p,`R[${reg}]=${terms}g.rw(R[${base}]+${offset});`);
        targets.set(ROM+p,[...new Set([...tables.values()].map(v=>v.get(offset)))]);
    };
    for(const p of find(rom,0xffff,0x6901,HEADER+6,rom.length-57)){
        if(!shape(p-6,[0x7729,0x980c,0x000c])||
            !shape(p,[0x6901,0x680b,0x684a,0x201f,0x4018,0x4082])||
            !shape(p+14,[0x341d,0x42a2])||(h(p+18)&0xff00)!==0xd300||
            !shape(p+20,[0x7a49,0x2900,0xd01a,0x9905,0x43c9,0x4081,0x43ca,0x18a2,0x400a,0x40c2,0x9b0c,
                0x6898,0x68d9,0x6989,0x910b]))continue;
        read(p+2,3,1,0,0,"rw");read(p+4,2,1,4,32768,"rw");read(p+20,1,1,9,0,"rb");
        if(shape(p+48,[0x910b,0x9905,0x960a,0x9e0b])&&thunk(p+56,6))slot(p+46,1,1,24);
        if(shape(p+90,[0x9a0c,0x6890,0x68d1,0x69ce,0x9200,0x2100,0x231d,0x002a])&&thunk(p+106,6))
            slot(p+96,6,1,28);
        if(shape(p+148,[0x9b0c,0x6898,0x68d9,0x69cc,0x9300,0x211d,0x9b01])&&thunk(p+162,4))
            slot(p+154,4,1,28);
    }
    for(const p of find(rom,0xffff,0x6904,HEADER+6,rom.length-32)){
        if(!shape(p-6,[0xb5f0,0xaf03,0xb081])||
            !shape(p,[0x6904,0x6826,0x6865,0x241f,0x4034,0x40a5,0x2403,0x42a9,0xd20a,0x185e,0x42ae,
                0xd807,0x6884,0x68c5,0x692d,0x9000]))continue;
        read(p+2,6,4,0,0,"rw");read(p+4,5,4,4,32768,"rw");
        if(shape(p+32,[0x0020])&&thunk(p+34,5))slot(p+28,5,5,16);
    }
    return {media,sites,targets};
}
module.exports.prepareSramMedia=prepareSramMedia;
