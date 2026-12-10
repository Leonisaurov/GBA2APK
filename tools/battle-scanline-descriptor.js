"use strict";
const R=0x08000000,H=n=>"0x"+(n>>>0).toString(16);
function prepare(rom,sprites,fence=()=>false){
    if(sprites?.kind!=="battle-sprite-template-copy"||typeof fence!=="function")return null;
    const fit=(p,n)=>Number.isInteger(p)&&p>=R+0xc0&&p<=R+rom.length-n,h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((x,i)=>h(p+2*i)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const a=((p+4)&~3)+4*(h(p)&255);
        return fit(a,4)?{a,v:w(a)}:null;
    };
    const entry=sprites.entry-1,boot=bl(entry+60),src=lit(boot+116,4),call=bl(boot+150),
        flags=lit(entry+18,4),half=lit(call+10,0),scan=lit(call+16,0),front=lit(call+18,1),hook=lit(call+30,1);
    if(!eq(entry,[0xb510])||!eq(entry+64,[0x6821,0x2002,0x4008])||!flags||
        !eq(boot,[0xb530,0xb081,0x2000])||
        !eq(boot+122,[0x2582,0x012d,0x1942,0x30a0,0x8003,0x8013,0x3202,0x3002,0x3101,0x299f,0xddf8,0x6820,0x6861,0x68a2])||
        !eq(call,[0xb500,0xb083,0x9000,0x9101,0x9202])||half?.v!==0xa2600001||
        !eq(call+12,[0x4281,0xd111])||!scan||!front||!hook||!(hook.v&1)||!fit(hook.v-1,2)||
        ![scan.v,front.v].every(x=>x>=0x02000000&&x<=0x02040000-3840)||
        !eq(call+20,[0x6001,0x22f0,0x00d2,0x1889,0x6041])||
        !src||(src.v&3)||!fit(src.v,12)||fence(src.v,12)!==false)return null;
    const values=[w(src.v),w(src.v+4),w(src.v+8)];
    if(values[0]<0x04000010||values[0]>0x0400001e||(values[0]&1)||values[1]!==half.v||values[2]!==1)return null;
    return {kind:"native-battle-scanline-descriptor",data:src.v,values,flags:flags.v,entry:sprites.entry,main:sprites.main,
        link:(entry+64)|1,sites:[boot+144,boot+146,boot+148]};
}
function source(q){
    if(q?.kind!=="native-battle-scanline-descriptor")return null;
    return [
        `private static final int[] BATTLE_SCANLINE_DESCRIPTOR={${q.values.map(H).join(",")}};`,
        "static long battleScanlineDescriptor(Game g,int field){int[] r=g.R;",
        `if(field<0||field>2||(r[13]&3)!=0||r[4]!=${H(q.data)}||!g.copyStackWordAvailable(12)||g.copyStackWord(12)!=${H(q.link)}||`,
        `g.rw(${H(q.main+4)})!=${H(q.entry)}||g.rw(${H(q.flags)})!=24)return -1L;`,
        `return ((long)g.readProvedCartWord(r[4]+4*field,BATTLE_SCANLINE_DESCRIPTOR[field]))&0xffffffffL;}`
    ].join("\n");
}
module.exports={prepare,source};
