"use strict";
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n,hex=x=>"0x"+x.toString(16);
const ram=(p,n)=>(p>=0x02000000&&p<=0x02040000-n)||(p>=0x03000000&&p<=0x03008000-n);

// Seed only a unique native wrapper reached from a proved script runner's
// opcode table. This does not grant any script bytes or runtime hooks.
function nominateHandler(rom,{base,end,runner}={}){
    const fit=(p,n)=>Number.isInteger(p)&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((x,i)=>h(p+2*i)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    if((base&3)||(end&3)||!Number.isInteger(end)||end-base<128||end-base>1024||!fit(base,end-base)||
        !eq(runner,[0xb510,0x1c04,0x7860,0x2801,0xd019])||
        !eq(runner+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20])||
        !eq(bl(runner+106),[0x4708]))return null;
    const tags=new Set();
    for(let slot=base;slot<end;slot+=4){
        const tag=w(slot),hand=tag-1,c=bl(hand+6);
        if((tag&1)&&eq(hand,[0xb510,0x1c04,0x68a0])&&
            eq(hand+10,[0x60a0,0x2000,0xbc10,0xbc02,0x4708])&&
            eq(c,[0xb530,0x1c05])&&eq(c+10,[0x1c28])&&eq(bl(c+12),[0x7800,0x4770])&&
            eq(c+16,[0x0600,0x0e00,0x8020,0x8820,0x3801,0x2808,0xd868,0x0080])&&
            eq(c+34,[0x1840,0x6800,0x4687]))tags.add(tag);
    }
    return tags.size===1?[...tags][0]:null;
}

// Code nomination only: the native mode-9 descriptor, not a guessed ROM
// script address, ties this continuation to the original script engine.
function nominateMode9Child(rom,engine){
    const tag=nominateHandler(rom,engine);
    if(!tag)return null;
    const fit=(p,n)=>Number.isInteger(p)&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((x,i)=>h(p+2*i)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,i)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|i<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?w(at):null;
    };
    const config=bl(tag+5),modes=lit(config+32,1);
    if((modes&3)||!fit(modes,36))return null;
    const leaf=w(modes+32),parse=bl(leaf+4),desc=lit(leaf,0),child=lit(leaf+8,0);
    if(!eq(leaf+2,[0x1c29])||!eq(leaf+10,[0xe00a])||!eq(leaf+34,[0xbc30,0xbc02,0x4708])||
        !eq(parse,[0xb530,0x1c04,0x1c0d,0x7920,0x2806,0xd835,0x0080])||
        !eq(parse+16,[0x1840,0x6800,0x4687])||!fit(desc,72)||(desc&3)||!fit(child,16))return null;
    const types=[0,1,1,5,2,2,5,5,6],widths=[2,2,2,4,4,4,4,4,4],dst=[],
        init=bl(config+4),loads=[0,6,40,14,20,24,28,36,32],stores=[4,8,42,18,22,26,30,38,34];
    if(!eq(init+2,[0x2100])||!eq(init+16,[0x2100])||!eq(init+44,[0x4770]))return null;
    for(let i=0;i<types.length;i++){
        const at=desc+8*i,v=w(at),n=widths[i];
        if(!ram(v,n)||(v&(n-1))||(h(at+4)&255)!==types[i]||lit(init+loads[i],0)!==v||
            !eq(init+stores[i],[n===2?0x8001:0x6001])||
            dst.some(([p,j])=>over(p,j,v,n)))return null;
        dst.push([v,n]);
    }
    if(dst[0][0]!==lit(config+8,4))return null;
    return {handler:tag,child,leaf:leaf|1,modeRAM:dst[0][0],opponent:dst[1][0],flags:dst[2][0]};
}

// Inputs are independently owned entry addresses, not ROM search hits.
// This nomination grants neither approach, child script, nor battle start.
function discover(rom,{engine,entries}={},isProtected=()=>false){
    if(!engine||!Array.isArray(entries)||!entries.length||entries.length>16||typeof isProtected!=="function")return null;
    const {base,end,runner}=engine;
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
    if((base&3)||(end&3)||end-base<128||end-base>1024||!fit(base,end-base)||
        !eq(runner,[0xb510,0x1c04,0x7860,0x2801,0xd019])||
        !eq(runner+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20])||
        !eq(bl(runner+106),[0x4708]))return null;
    const records=[],mode=9;
    let target=null;
    for(const p of entries){
        if(!fit(p,14)||records.some(r=>over(p,14,r.offset,14)))return null;
        const opcode=b(p),slot=base+4*opcode,tag=slot<end?w(slot):0;
        const trainer=h(p+2),flags=h(p+4),defeat=w(p+6),victory=w(p+10);
        if(b(p+1)!==mode||!(tag&1)||(target!==null&&tag!==target)||trainer<1||trainer>1023||flags!==3||
            !fit(defeat,1)||!fit(victory,1)||defeat===victory)return null;
        target=tag;
        records.push({offset:p,opcode,target,kind:"trainer-battle-configure",params:[1,2,2,4,4],
            operands:[mode,trainer,flags,defeat,victory],frontier:p+14});
    }
    const hand=target-1,config=bl(hand+6),init=bl(config+4),byte=bl(config+12),modeRAM=lit(config+8,4),
        modes=lit(config+32,1);
    if(!eq(hand,[0xb510,0x1c04,0x68a0])||!eq(hand+10,[0x60a0,0x2000,0xbc10,0xbc02,0x4708])||
        !eq(config,[0xb530,0x1c05])||!eq(config+10,[0x1c28])||
        !eq(config+16,[0x0600,0x0e00,0x8020,0x8820,0x3801,0x2808,0xd868,0x0080])||
        !eq(config+34,[0x1840,0x6800,0x4687])||!modeRAM||!ram(modeRAM.v,2)||(modeRAM.v&1)||
        !eq(byte,[0x7800,0x4770])||!modes||(modes.v&3)||!fit(modes.v,36))return null;
    const modeCell=modes.v+4*(mode-1),leaf=w(modeCell),desc=lit(leaf,0),child=lit(leaf+8,0),
        parse=bl(leaf+4);
    if(!eq(leaf+2,[0x1c29])||!eq(leaf+10,[0xe00a])||!eq(leaf+34,[0xbc30,0xbc02,0x4708])||
        !desc||(desc.v&3)||!fit(desc.v,72)||!child||!fit(child.v,1))return null;
    const types=lit(parse+14,1),half=bl(parse+72),word=bl(parse+86);
    if(!eq(parse,[0xb530,0x1c04,0x1c0d,0x7920,0x2806,0xd835,0x0080])||
        !eq(parse+16,[0x1840,0x6800,0x4687])||!types||(types.v&3)||!fit(types.v,28)||
        !eq(half,[0x1c01,0x7808,0x7849,0x0209,0x4308,0x4770])||
        !eq(word,[0x1c02,0x7810,0x7851,0x0209,0x4308,0x7891,0x0409,0x4308,0x78d1,0x0609,0x4308,0x4770]))return null;
    const dispatch=Array.from({length:7},(_,i)=>w(types.v+4*i)),
        expected=[56,70,84,98,106,114,124],branches=[
        [0x1c28],[0x1c28],[0x1c28],[0x6821,0x2000,0x7008,0xe006],[0x6821,0x2000,0x8008,0xe002],
        [0x6821,0x2000,0x6008],[0x6820,0x6005,0xbc30,0xbc01,0x4700]];
    for(let i=0;i<7;i++)if(dispatch[i]!==parse+expected[i]||!eq(dispatch[i],branches[i]))return null;
    if(bl(dispatch[0]+2)!==byte||bl(dispatch[1]+2)!==half||bl(dispatch[2]+2)!==word||
        !eq(dispatch[0]+6,[0x6821,0x7008,0x3501,0xe018])||
        !eq(dispatch[1]+6,[0x6821,0x8008,0x3502,0xe011])||
        !eq(dispatch[2]+6,[0x6821,0x6008,0x3504,0xe00a])||
        !eq(parse+120,[0x3408,0xe7c4]))return null;
    // The semantic grammar ties each original descriptor destination to a
    // separate InitTrainerBattleVariables store, not an arbitrary RAM address.

    // Offsets are derived by phase grouping: mode/opponent + extra fields.
    const initOffsets=[0,6,40,14,20,24,28,36,32],
        initWrites=[4,8,42,18,22,26,30,38,34],
        role=[0,1,1,5,2,2,5,5,6],positions=[0,1,3,5,5,9,13,13,13],
        sizes=[2,2,2,4,4,4,4,4,4],descRows=[];
    if(!eq(init+2,[0x2100])||!eq(init+16,[0x2100])||!eq(init+44,[0x4770]))return null;
    for(let i=0;i<9;i++){
        const p=desc.v+8*i,t=b(p+4),dst=w(p),proof=lit(init+initOffsets[i],0);
        if(t!==role[i]||!proof||dst!==proof.v||(dst&(sizes[i]-1))||!ram(dst,sizes[i])||
            !eq(init+initWrites[i],[sizes[i]===2?0x8001:0x6001])||
            descRows.some(r=>over(dst,sizes[i],r.dst,r.width)))return null;
        descRows.push({at:p,type:t,dst,width:sizes[i],pos:positions[i],site:dispatch[t]+(t<=2?6:0)});
    }
    if(descRows[0].dst!==modeRAM.v)return null;
    const own=[[base,end-base],[runner-16,136],[hand,20],[config,40],[leaf,38],[parse,24],[dispatch[0],80],
        [byte,4],[half,12],[word,24],[init,46],[modeRAM.at,4],[modes.at,4],[desc.at,4],[child.at,4],[types.at,4]];
    const ranges=[[modes.v,36],[types.v,28],[desc.v,72]];
    if(ranges.some(([p,n],i)=>own.some(([q,m])=>over(p,n,q,m))||
        ranges.slice(i+1).some(([q,m])=>over(p,n,q,m)))||
        isProtected(modeCell,4)!==false||[...dispatch.keys()].some(i=>isProtected(types.v+4*i,4)!==false)||
        descRows.some(({at})=>isProtected(at,5)!==false)||
        records.some(r=>[[r.offset,14],[r.operands[3],1],[r.operands[4],1],[child.v,1]]
            .some(([p,n])=>[...own,...ranges].some(([q,m])=>over(p,n,q,m)))))return null;
    return {kind:"trainer-battle-parser-mode9",base,end,runner,records,child:child.v,descRows,mode,modeCell,modeRAM:modeRAM.v,
        typeTable:types.v,modeTable:modes.v,dispatch,modeTarget:leaf,configure:config,parser:parse,
        readers:{modeSwitch:config+36,typeSwitch:parse+18,typeByte:parse+6,byte,half,word},
        links:{hand:(hand+10)|1,runner:(runner+111)|1,init:(config+16)|1,parse:(leaf+8)|1,
            args:dispatch.slice(0,3).map(p=>(p+6)|1)},targets:[target,config+1,parse+1,leaf+1,...dispatch.map(p=>p+1)]};
}

function source(q,scope){
    const {base,end,links}=q;
    if(scope!==undefined){
        const {ctx,plan,owners}=scope??{},id=i=>Number.isInteger(i)&&i>=0&&i<=16384;
        if(!Number.isInteger(ctx)||(ctx&3)||!(ctx>=0x02000000&&ctx<=0x02040000-124||
            ctx>=0x03000000&&ctx<=0x03008000-124)||!id(plan)||!(owners instanceof Map)||
            owners.size!==q.records.length||q.records.some(r=>!id(owners.get(r.offset))))return null;
    }
    const permit=r=>scope?`NativeScriptRecords.ownerMatches${scope.plan}(g,${scope.owners.get(r.offset)})?cursor:0`:"cursor";
    const out=["package com.gba2apk.game;","final class NativeTrainerParser {",
        "private static boolean ram(int p){return (p&3)==0&&(p>=0x02000000&&p<=0x02040000-124||p>=0x03000000&&p<=0x03008000-124);}",
        "private static int word(Game g,int off){return g.copyStackWordAvailable(off)?g.copyStackWord(off):0;}",
        "private static int active(Game g,boolean parser){int d=parser?12:0,s=g.R[13];",
        `if(word(g,d+8)!=${hex(links.hand)}||word(g,d+16)!=${hex(links.runner)}||parser&&word(g,8)!=${hex(links.parse)})return 0;`,
        "int c=word(g,d);",
        `if(!ram(c)||word(g,c-s+92)!=${hex(base)}||word(g,c-s+96)!=${hex(end)})return 0;`,
        ...(scope?[`if(c!=${hex(scope.ctx)}||(word(g,c-s)&65535)!=256)return 0;`]:[]),
        "int cursor=word(g,c-s+8);",
        "switch(cursor){",...q.records.map(x=>`case ${hex(x.offset+1)}:return ${permit(x)};`),
        "default:return 0;}}",
        "private static int row(Game g){int origin=active(g,true);",
        `if(origin==0||g.ldrh(${hex(q.modeRAM)})!=${q.mode})return -1;`];
    q.descRows.forEach((r,i)=>out.push(`if(g.R[4]==${hex(r.at)}&&g.R[5]==origin+${r.pos})return ${i};`));
    out.push("return -1;}",
        "static int mode(Game g){int[] r=g.R;int p=r[0],origin=active(g,false);",
        `if(origin!=0&&r[5]==origin&&r[1]==${hex(q.modeTable)}&&r[4]==${hex(q.modeRAM)}&&p==${hex(q.modeCell)}&&r[14]==${hex(links.init)}&&g.ldrh(r[4])==${q.mode})return g.readProvedCartWord(p,${hex(q.modeTarget)});`,
        "return g.rw(p);}",
        `private static final int[] TYPES={${q.descRows.map(x=>x.type).join(",")}};`,
        "static int typeByte(Game g){int i=row(g),p=g.R[4]+4;",
        "return i>=0?g.readProvedCartByte(p,TYPES[i]):g.rb(p);}",
        "static int typeTarget(Game g){int[] r=g.R;int i=row(g),p=r[0];",
        `if(i>=0&&r[1]==${hex(q.typeTable)}&&p==r[1]+4*TYPES[i])switch(TYPES[i]){`);
    q.dispatch.forEach((p,i)=>out.push(`case ${i}:return g.readProvedCartWord(p,${hex(p)});`));
    out.push("default:break;}return g.rw(p);}",
        "static int destination(Game g,int type){int i=row(g),p=g.R[4];",
        "if(i>=0&&TYPES[i]==type)switch(i){");
    q.descRows.forEach((r,i)=>out.push(`case ${i}:return g.readProvedCartWord(p,${hex(r.dst)});`));
    out.push("default:break;}return g.rw(p);}",
        "static int argument(Game g,int width,int i,int p){int[] r=g.R; int link=r[14];",
        `if(width==1&&i==0&&link==${hex(links.init)}){int origin=active(g,false);`,
        `if(origin!=0&&r[5]==origin&&r[4]==${hex(q.modeRAM)}&&p==origin)return g.readProvedCartByte(p,${q.mode});`,
        "return g.rb(p);}",
        "int k=row(g); if(k<0||p!=r[5]+i)return g.rb(p);",
        `if(width==1&&k==0&&i==0&&link==${hex(links.args[0])})return g.readProvedCartByte(p,${q.mode});`,
        `if(width==2&&(k==1||k==2)&&i>=0&&i<2&&link==${hex(links.args[1])}||width==4&&(k==4||k==5)&&i>=0&&i<4&&link==${hex(links.args[2])})switch(active(g,true)){`);
    q.records.forEach(r=>out.push(`case ${hex(r.offset+1)}:switch(k){`,
        ...[1,2,4,5].map((j,k)=>`case ${j}:return g.readProvedCartByte(p,${hex(r.operands[k+1])}>>>(8*i));`),
        "default:break;}break;"));
    return [...out,"default:break;} return g.rb(p);}","}",""].join("\n");
}
// A previously proved Thumb jump table may already translate this load.
// Match its entire exact table and effective source/destination before accepting
// that receipt; neither replace the generic dispatch nor claim its other users.
function coversTypeSwitch(q,site,p){
    return q?.kind==="trainer-battle-parser-mode9"&&site===q.readers.typeSwitch&&
        p?.table===q.typeTable&&p.rd===0&&(p.indexReg??p.rd)===0&&
        p.indexBias===undefined&&p.loadOffset===undefined&&
        (p.values===undefined||p.scale===2)&&
        [p.targets,p.values??p.targets].every(xs=>Array.isArray(xs)&&
            xs.length===q.dispatch.length&&xs.every((v,i)=>v===q.dispatch[i]));
}
function sites(q){
    if(q?.kind!=="trainer-battle-parser-mode9")return new Map();
    const m=new Map(),r=q.readers;
    m.set(r.modeSwitch,"R[0]=NativeTrainerParser.mode(g);");
    m.set(r.typeSwitch,"R[0]=NativeTrainerParser.typeTarget(g);");
    m.set(r.typeByte,"R[0]=NativeTrainerParser.typeByte(g);");
    for(const d of q.descRows)m.set(d.site,`R[${d.type===6?0:1}]=NativeTrainerParser.destination(g,${d.type});`);
    for(const [at,n,reg,src,i] of [[r.byte,1,0,0,0],[r.half+2,2,0,1,0],[r.half+4,2,1,1,1],
        [r.word+2,4,0,2,0],[r.word+4,4,1,2,1],[r.word+10,4,1,2,2],[r.word+16,4,1,2,3]])
        m.set(at,`R[${reg}]=NativeTrainerParser.argument(g,${n},${i},R[${src}]+${i});`);
    return m;
}
function emit(dir,q,scope){
    const guarded=scope&&source(q,scope);
    if(!guarded)throw new TypeError("trainer parser requires original script custody");
    require("node:fs").writeFileSync(require("node:path").join(dir,"NativeTrainerParser.java"),guarded,{flag:"wx"});
}
module.exports={nominateHandler,nominateMode9Child,coversTypeSwitch,discover,source,sites,emit};
