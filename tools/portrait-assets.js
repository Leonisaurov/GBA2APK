"use strict";
const fs=require("fs"),path=require("path"),{decodeLz77}=require("./bios-visual-lowering");
const ROM=0x08000000,END=0x02040000,hex=v=>"0x"+(v>>>0).toString(16);
const over=(a,n,b,m)=>a<b+m&&b<a+n;
function prove(rom,{command,selectors}={},isProtected=()=>false){
    if(!Number.isInteger(command)||!(command&1)||!Array.isArray(selectors)||!selectors.length||selectors.length>16||
        new Set(selectors).size!==selectors.length||selectors.some(n=>!Number.isInteger(n)||n<1||n>255)||
        typeof isProtected!=="function")return null;
    const fit=(p,n)=>Number.isInteger(p)&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);return fit(at,4)?{at,v:w(at)}:null;
    };
    const link=p=>(p+4)|1;
    const cmd=command-1,show=bl(cmd+38),box=bl(show+80),adapter=bl(box+44),
        bridge=bl(adapter+52),sprite=bl(bridge+74),palette=bl(sprite+274);
    const task=lit(show+44,4),arena=lit(show+116,1),bank=lit(box+28,1);
    if(!eq(cmd,[0xb530,0x1c05])||!fit(bl(cmd+4),2)||!eq(cmd+8,[0x0400,0x0c00])||!fit(bl(cmd+12),2)||
        !eq(cmd+16,[0x1c04,0x0424,0x0c24,0x68a8,0x7801,0x3001,0x60a8,0x7802,0x3001,0x60a8,0x1c20])||
        !eq(cmd+42,[0x1c20,0x2100])||!fit(bl(cmd+46),2)||!eq(cmd+50,[0x2000,0xbc30,0xbc02,0x4708])||
        !eq(show,[0xb5f0,0x4647,0xb480,0x0400,0x0c00,0x4680,0x0609,0x0e0f,0x0612,0x0e16])||
        !task||!(task.v&1)||!fit(task.v-1,2)||!fit(bl(show+48),2)||
        !eq(show+52,[0x0600,0x0e00,0x28ff,0xd149,0x04f9,0x20a0,0x0380,0x1809,0x1409,0x04f2,0x1812,
            0x1412,0x4640,0x2300])||!eq(show+84,[0x1c05,0x062d,0x0e2d,0x1c20,0x2150])||
        !fit(bl(show+94),2)||!eq(show+104,[0x1c38,0x1c31,0x2208,0x2308])||
        !fit(bl(show+112),2)||!arena||arena.v<0x03000000||arena.v>0x03007d80||(arena.v&3)||
        !eq(box,[0xb530,0xb084,0x0400,0x0c00,0x2380,0x021b,0x0409,0x1409,0x9100,0x0412,0x1412,0x9201,
            0x2100,0x9102])||!bank||(bank.v&3)||!fit(bank.v,8*(Math.max(...selectors)+1))||
        !eq(box+30,[0x00c4,0x1864,0x88a1,0x9103,0x2100,0x1c1a,0x2301])||
        !eq(box+48,[0x0400,0x0c05,0x88a0])||!fit(bl(box+54),2)||!eq(box+58,[0x3010,0x0600,0x0e00])||
        !fit(bl(box+64),2)||!eq(box+90,[0xb004,0xbc30,0xbc02,0x4708]))return null;
    // Preserve the original wrappers, sprite allocation and normal/shiny
    // dispatch. PicBox's fixed 0x8000 personality selects the normal row.
    if(!eq(adapter,[0xb5f0,0x4647,0xb480,0xb085,0x9c0b,0x9d0c,0x9e0d,0x9f0e,0x0400,0x0c00,0x061b,0x0e1b,
        0x0636,0x0e36,0x043f,0x0c3f,0x0424,0x1424,0x9400,0x042d,0x142d,0x9501,0x9602,0x9703,0x2400,0x9404])||
        !eq(adapter+56,[0x0400,0x0c00,0xb005])||
        !eq(bridge,[0xb5f0,0x464f,0x4646,0xb4c0,0xb086,0x9c0d,0x9d0e,0x9e0f,0x9f10,0x46b8,0x9f11,0x46b9])||
        !eq(bridge+64,[0x4644,0x9403,0x2400,0x9404,0x9705])||
        !eq(sprite,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb08c,0x9103,0x9204])||
        !eq(sprite+258,[0x4652,0x9200,0x4648,0x9001,0x9802,0x9903,0x9a04,0x9b08]))return null;

    const set=bl(palette+86),loader=bl(palette+90),scratch=lit(loader+8,4),swi=bl(loader+12),
        mask=lit(loader+20,1),normal=lit(set+28,1),shiny=lit(set+42,1);
    if(!eq(palette,[0xb5f0,0x4647,0xb480,0x1c0f,0x4690,0x9906,0x9a07,0x0400,0x0c04,0x1c26,0x061b,0x0e1d,
        0x46ac,0x0409,0x0c0b,0x1c19,0x0612,0x2a00,0xd11e])||lit(palette+38,0)?.v!==0xffff||
        !eq(palette+40,[0x4283,0xd10f])||!eq(palette+78,[0x8043,0x1c20,0x1c39,0x4642])||
        !eq(set,[0xb510,0x0400,0x0c04,0x0c08])||lit(set+8,3)?.v!==0xffff||
        !eq(set+10,[0x4019,0x4048,0x0c11,0x4048,0x401a,0x4050,0x2807,0xd906,0x00e0])||
        normal?.v!==bank.v||!shiny||shiny.v===normal.v||!fit(shiny.v,8*(Math.max(...selectors)+1))||
        !eq(set+30,[0xe005])||!eq(set+40,[0x00e0])||!eq(set+44,[0x1840,0xbc10,0xbc02,0x4708])||
        !eq(loader,[0xb530,0xb082,0x1c05,0x6828])||!scratch||scratch.v<0x02000000||scratch.v>END-32||(scratch.v&3)||
        !eq(loader+10,[0x1c21])||!eq(swi,[0xdf11,0x4770])||!eq(loader+16,[0x9400,0x88aa])||
        mask?.v!==0xffff0000||!eq(loader+22,[0x9801,0x4008,0x4310,0x9001,0x4668])||
        !fit(bl(loader+32),2)||!eq(loader+36,[0xb002,0xbc30,0xbc01,0x4700]))return null;
    const front=bl(sprite+174),frontBank=lit(front+44,1),decoder=bl(front+82),graphicsSwi=bl(decoder+152);
    // Ordinary front-sprite decompression only; don't infer special-form
    // branches, shiny palettes, or any unrelated shared SWI17 consumer.
    const gfxOk=eq(sprite+160,[0x4649,0x9100,0x9501,0x9802,0x9904,0x9a05,0x1c3b])&&
        eq(sprite+116,[0x2080,0x0180])&&fit(bl(sprite+120),2)&&eq(sprite+124,[0x1c07,0x2f00])&&
        eq(front,[0xb5f0,0xb081,0x1c0e,0x1c1d,0x9b06,0x9907,0x0400,0x0c04,0x1c27,0x0612,0x0e12,0x061b,
            0x0609,0x0e09,0x1c08,0x2b00,0xd128,0x2a00,0xd00c,0x2900,0xd104,0x00e0])&&
        frontBank&&!(frontBank.v&3)&&fit(frontBank.v,8*(Math.max(...selectors)+1))&&
        eq(front+46,[0xe00b])&&eq(front+72,[0x1840,0x9200,0x1c29,0x1c22,0x1c33])&&
        eq(decoder,[0xb5f0,0x4647,0xb480,0x1c06,0x1c0c,0x1c17,0x1c1d,0x9806,0x0600,0x0e00,0x4680,0x2fc9,0xd130])&&
        !selectors.includes(0xc9)&&eq(decoder+124,[0x20ce,0x0040,0x4287,0xdd07])&&
        eq(decoder+148,[0x6830,0x1c21])&&graphicsSwi===swi&&eq(decoder+156,[0x1c20,0x1c39]);
    const spans=[[cmd,58],[show,194],[box,98],[adapter,64],[bridge,96],[sprite,340],[palette,180],
        [set,52],[loader,44],[swi,4],...[task,arena,bank,normal,shiny,scratch,mask].map(x=>[x.at,4])];
    if(gfxOk)spans.push([front,156],[decoder,188],[frontBank.at,4]);
    const ranges=[],rows=[];
    for(const id of selectors){
        const pal=bank.v+8*id,data=w(pal),tag=h(pal+4);
        if((pal&3)||!fit(pal,8)||tag!==id||h(pal+6)!==0||(data&3)||!fit(data,6))return null;
        rows.push({id,palette:{descriptor:pal,source:data,tag}});
        ranges.push([pal,8]);
        if(gfxOk){
            const desc=frontBank.v+8*id,s=w(desc);
            if((desc&3)||!fit(desc,8)||h(desc+4)!==2048||h(desc+6)!==id||(s&3)||!fit(s,6))return null;
            rows.at(-1).graphics={descriptor:desc,source:s};
            ranges.push([desc,8]);
        }
    }
    if(ranges.some(([p,n],i)=>isProtected(p,n)!==false||spans.some(([q,m])=>over(p,n,q,m))||
        ranges.slice(i+1).some(([q,m])=>over(p,n,q,m))))return null;
    const bankBytes=8*(Math.max(...selectors)+1),used=[...spans,...ranges,
        [bank.v,bankBytes],[shiny.v,bankBytes],...(gfxOk?[[frontBank.v,bankBytes]]:[])],assets=[];
    for(const r of rows)for(const [key,n] of [["palette",32],["graphics",2048]]){
        const a=r[key];if(!a)continue;
        const d=decodeLz77(rom,a.source);
        if(!d||d.size!==n||key==="palette"&&d.data.some((v,j)=>(j&1)&&(v&128)))return null;
        const bytes=ROM+d.end-a.source;
        if(bytes<=4||isProtected(a.source,bytes)!==false||used.some(([p,m])=>over(a.source,bytes,p,m))||
            assets.some(z=>over(a.source,bytes,z.source,z.bytes)&&
                !(z.source===a.source&&z.bytes===bytes&&z.size===n)))return null;
        Object.assign(a,{end:ROM+d.end,bytes,decoded:d.data});
        assets.push({source:a.source,bytes,size:n});
    }
    return {command,show,box,loader,swi,decoder:gfxOk?decoder:null,scratch:scratch.v,
        links:{box:link(show+80),loader:link(palette+90),palette:link(sprite+274),
            paletteSwi:link(loader+12),front:gfxOk?link(front+82):0,decode:gfxOk?link(sprite+174):0,
            graphicsSwi:gfxOk?link(decoder+152):0},rows};
}
function prepare(rom,candidates,isProtected=()=>false){
    const plans=[],sites=new Map(),swis=new Map();
    if(!Array.isArray(candidates)||candidates.length>16)return {plans,sites,swis};
    const grouped=new Map();
    for(const c of candidates)if(Number.isInteger(c?.command)&&Array.isArray(c.selectors)){
        if(!grouped.has(c.command))grouped.set(c.command,new Set());
        for(const x of c.selectors)grouped.get(c.command).add(x);
    }
    for(const [command,set] of grouped){
        const p=prove(rom,{command,selectors:[...set]},isProtected);if(!p)continue;
        const id=plans.length,link=`NativePortraitAssets.`;
        const fields=[[p.box+34,`R[1]=${link}box${id}(g,false);`],[p.box+52,`R[0]=${link}box${id}(g,true);`],
            [p.loader+6,`R[0]=${link}palette${id}(g,false);`],[p.loader+18,`R[2]=${link}palette${id}(g,true);`]];
        if(p.decoder!==null)fields.push([p.decoder+148,`R[0]=${link}graphics${id}(g);`]);
        if(fields.some(([pc])=>sites.has(pc)))return {plans:[],sites:new Map(),swis:new Map()};
        for(const row of fields)sites.set(...row);
        const previous=swis.get(p.swi);
        swis.set(p.swi,`${previous?previous+"||":""}${link}unpack${id}(g)`);
        plans.push(p);
    }
    return {plans,sites,swis};
}
function emit(dir,plans){
    if(!plans.length)return;
    const out=["package com.gba2apk.game;","final class NativePortraitAssets {",
        "private static boolean word(Game g,int off,int v){return g.copyStackWordAvailable(off)&&g.copyStackWord(off)==v;}"];
    const data=(a,name)=>{
        const chunks=[];
        for(let j=0;j<a.decoded.length;j+=512){
            let s="";
            for(const v of a.decoded.slice(j,j+512))s+=v.toString(16).padStart(2,"0");
            chunks.push(JSON.stringify(s));
        }
        out.push(`private static final String[] ${name}={${chunks.join(",")}};`);
    };
    for(const [i,p] of plans.entries()){
        const {links:l}=p;
        for(const [j,r] of p.rows.entries()){
            data(r.palette,`P${i}_${j}`);if(r.graphics)data(r.graphics,`G${i}_${j}`);
        }
        out.push(`static int box${i}(Game g,boolean later){int[] r=g.R;int d=r[4];if(word(g,24,${hex(l.box)}))switch(d){`);
        for(const r of p.rows)out.push(`case ${hex(r.palette.descriptor)}:if(later?word(g,12,${r.id}):r[0]==${r.id})return g.readProvedCartHalf(d+4,${r.id});break;`);
        out.push("}return g.ldrh(d+4);}");
        out.push(`private static boolean palPath${i}(Game g){return word(g,16,${hex(l.loader)})&&word(g,40,${hex(l.palette)});}`);
        out.push(`static int palette${i}(Game g,boolean tag){int d=g.R[5];if(palPath${i}(g))switch(d){`);
        for(const r of p.rows)out.push(`case ${hex(r.palette.descriptor)}:return tag?g.readProvedCartHalf(d+4,${r.id}):g.readProvedCartWord(d,${hex(r.palette.source)});`);
        out.push("}return tag?g.ldrh(d+4):g.rw(d);}");
        if(p.decoder!==null){
            out.push(`private static boolean gfxPath${i}(Game g){int[] r=g.R;return r[5]==0x8000&&r[8]==1&&word(g,20,${hex(l.front)})&&word(g,44,${hex(l.decode)});}`);
            out.push(`static int graphics${i}(Game g){int[] r=g.R;int d=r[6];if(gfxPath${i}(g))switch(d){`);
            for(const r of p.rows)out.push(`case ${hex(r.graphics.descriptor)}:if(r[7]==${r.id})return g.readProvedCartWord(d,${hex(r.graphics.source)});break;`);
            out.push("}return g.rw(d);}");
        }
        out.push(`static boolean unpack${i}(Game g){int[] r=g.R;int d=r[1];`,
            `if(r[14]==${hex(l.paletteSwi)}&&d==${hex(p.scratch)}&&r[4]==d&&palPath${i}(g))switch(r[5]){`);
        for(const [j,r] of p.rows.entries())out.push(`case ${hex(r.palette.descriptor)}:if(r[0]!=${hex(r.palette.source)})return false;g.installBiosDecoded(${hex(r.palette.source)},d,0,${hex(r.palette.end)},d+32,d+32,false,false,true,P${i}_${j});return true;`);
        out.push("}");
        if(p.decoder!==null){
            out.push(`if(r[14]==${hex(l.graphicsSwi)}&&d==r[4]&&(d&3)==0&&d>=0x02000000&&d<=0x0203e000&&gfxPath${i}(g))switch(r[6]){`);
            for(const [j,r] of p.rows.entries())out.push(`case ${hex(r.graphics.descriptor)}:if(r[7]!=${r.id}||r[0]!=${hex(r.graphics.source)})return false;g.installBiosDecoded(${hex(r.graphics.source)},d,0,${hex(r.graphics.end)},d+2048,d+2048,false,false,true,G${i}_${j});return true;`);
            out.push("}");
        }
        out.push("return false;}");
    }
    out.push("}");
    fs.writeFileSync(path.join(dir,"NativePortraitAssets.java"),out.join("\n")+"\n",{flag:"wx"});
}
module.exports={prove,prepare,emit};
