"use strict";
const fs=require("node:fs"),path=require("node:path"),find=require("./halfword-candidates");
const ROM=0x08000000,hex=x=>"0x"+x.toString(16);
function descriptors(rom,plan){
    const records=new Map(),b=p=>rom.readUInt8(p),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    for(const [body,{instruments,samples}] of plan.entries){
        const s=body-ROM,firstSample=samples[0]??w(s+276+4*(instruments.length+samples.length));
        for(const [index,off] of instruments.entries()){
            const limit=(instruments[index+1]??firstSample)-off,p=s+off;
            if((p&3)||limit<12||h(p+10)!==0)continue;
            let cursor=12;
            const envelopeHeaders=[];
            for(let lane=0;lane<3;lane++)if(b(p+5)&(1<<lane)){
                if(cursor+8>limit||b(p+cursor)!==8+4*b(p+cursor+5)){cursor=-1;break;}
                envelopeHeaders[lane]={offset:cursor,bytes:b(p+cursor),filter:b(p+cursor+6),loopStart:b(p+cursor+1),loopEnd:b(p+cursor+2),
                    sustainStart:b(p+cursor+3),sustainEnd:b(p+cursor+4),
                    nodes:Array.from({length:b(p+cursor+5)},(_,i)=>{
                        const at=p+cursor+8+4*i,point=h(at+2);
                        return {time:point>>>7,value:point&127,slope:rom.readInt16LE(at)};
                    })};
                cursor+=b(p+cursor);
            }
            if(cursor<0||cursor>limit)continue;
            const selector=h(p+8),compact=!!(selector&0x8000);
            const fields={body,table:body+276,volume:b(p),fade:b(p+1),action:b(p+4),envelopes:b(p+5),pan:b(p+6),
                volumeEnvelopeBytes:envelopeHeaders[0]?.bytes??-1,envelopeHeaders};
            if(records.has(body+off))return new Map();
            if(compact){
                const sample=selector&0x7fff;
                if(cursor===limit&&sample<=samples.length)
                    records.set(body+off,{index,kind:"single",sample,fields});
            }else{
                if(selector!==cursor||selector+240!==limit)continue;
                const lanes=Array.from({length:120},(_,note)=>{
                    const pair=h(p+selector+2*note);
                    return {note:pair&255,sample:pair>>>8};
                });
                if(lanes.every(x=>x.note<120&&x.sample<=samples.length))
                    records.set(body+off,{index,kind:"mapped",offset:selector,lanes,fields});
            }
            if(records.size>512)return new Map();
        }
    }
    return records;
}
// The callback comes through a statically checked ARM interworking veneer
// to the instrument (not sample) directory helper. The live return PC and
// still-scaled one-based index identify the exact selected slot on return.
function voiceSites(rom,directory,bank,sites){
    const {source,dest,bytes}=bank,p=source-ROM,h=a=>rom.readUInt16LE(p+a),w=a=>rom.readUInt32LE(p+a);
    const by=new Map((bank.instructions??[]).map(x=>[x.offset,x]));
    const thumb16=(off,op)=>by.get(off)?.thumb&&by.get(off).width===2&&h(off)===op;
    const arm32=(off,op)=>by.get(off)?.thumb===false&&by.get(off).width===4&&w(off)===op;
    const before=[0x7a69,0x2900,0xd01e,0x0020];
    const after=[0x22ff,0x21c0,0x7903,0x019b,0x4013,0x8aaa,0x438a,0x4313,0x82ab,0x7943,
        0x469c,0x2320,0x469b,0x7df2,0x4659,0x0013,0x438b,0x4661,0x0709,0xd501,0x465b,0x4313,
        0x75f3,0x7983,0x061a,0xd501,0x005b,0x70ab];
    let found=false;
    for(const [off,ins] of by){
        if(!ins.thumb||ins.width!==4||off<8||(off&1)||off+4+2*after.length>bytes)continue;
        const hi=h(off),lo=h(off+2);
        if((hi&0xf800)!==0xf000||(lo&0xf800)!==0xf800||
            !before.every((op,i)=>thumb16(off-8+2*i,op))||
            !after.every((op,i)=>thumb16(off+4+2*i,op)))continue;
        const veneer=off+4+((hi<<21)>>9)+2*(lo&2047);
        if(veneer<0||(veneer&3)||veneer+16>bytes||!thumb16(veneer,0x4778)||
            !arm32(veneer+4,0xe59fc000)||!arm32(veneer+8,0xe12fff1c))continue;
        const target=w(veneer+12);
        if(!(target&1)||!directory.instrumentFunctions.has(target-1))continue;
        for(const [role,delta] of [8,22,50].entries()){
            const lr=hex(dest+off+5),call=`NativeMaxmodInstrument.voice(g,R[0],R[4],R[5],${lr},${role})`;
            sites.set(`${source}:${dest}:${off+delta}`,{guard:`${call}>=0`,assignment:`R[3]=${call};`});
        }
        found=true;
    }
    return found;
}
// Fixed metadata read only by checked direct calls to the owned
// directory helper. The mixer owns a different voice layout from the
// copied player: its active instrument is the byte at voice+18.
function directMetadataSites(rom,directory,evaluators){
    const sites=new Map(),h=p=>rom.readUInt16LE(p);
    const forms=[
        {pre:[0x4651],body:[0x2101,0x0002,0x7943,0x4681,0x320c,0x420b,0xd06d,0x7b07,0x19d3,0x9303,0x4643],
            fields:[[8,3,0],[18,7,1]],aliases:true},
        {pre:[0x4651,0x0030],body:[0x88a3,0x7842,0x1a9b,0x43da,0x17d2,0x4013,0x80a3,0x7d61,0x465f,0x2900],
            fields:[[6,2,2]]},
        {pre:[0x4651,0x0030],body:[0x464b,0x4641,0x79da,null,0x7a1b,0x4353,0x7802,0x4353,0x7932,0x0709,0xd501],
            fields:[[16,2,3]]},
    ];
    function localCall(p){
        if(p<0xc0||p+4>rom.length)return null;
        const hi=h(p),lo=h(p+2);
        if((hi&0xf800)!==0xf000||(lo&0xf800)!==0xf800)return null;
        const q=p+4+((hi<<21)>>9)+2*(lo&2047);
        return q>=0xc0&&q+2<=rom.length?q:null;
    }
    function followEnvelopeAliases(p){
        const pan=[0x464b,0x795b,0x079b,0xd519,0x9b03,0x781b,0x4698,0x9b03,0x0021,0x469c,0x0020,0xab05,
            0x4662,0x9300,0x3119,0x0023,null,0x3008,0x44e0];
        const pitch=[0x4643,0x9303,0x464b,0x2204,0x795b,0x4690,0x4213,0xd042,0x9b03,0x799b,0x2b00,0xd13e];
        const sequence=(at,shape)=>shape.every((op,i)=>op===null?(h(at+2*i)&0xff00)===0x4f00:h(at+2*i)===op);
        if(p+0x9e>rom.length||!sequence(p+0x4e,pan)||!sequence(p+0x86,pitch))return;
        const evalVolume=localCall(p+0x2c),evalPan=localCall(p+0x74);
        if(evalVolume===null||evalVolume!==evalPan)return;
        for(const [call,lane] of [[p+0x2c,0],[p+0x74,1]]){
            const before=h(call-2),ldr=(before&0xff00)===0x4f00?call-2:
                before===0x44e0&&h(call-4)===0x3008&&(h(call-6)&0xff00)===0x4f00?call-6:
                before===0x3118&&h(call-4)===0x1da0&&h(call-6)===0x0023&&(h(call-8)&0xff00)===0x4f00?call-8:null;
            if(ldr===null||h(evalVolume)!==0x4738)continue;
            const pool=((ldr+4)&~3)+4*(h(ldr)&255);
            if(pool+4>rom.length||pool>=ldr&&pool<call+4)continue;
            const target=rom.readUInt32LE(pool);
            const list=evaluators.get(target)??[];
            list.push({ret:(ROM+call+4)|1,lane,caller:ROM+p});
            evaluators.set(target,list);
        }
        const returns=[4,0x30,0x78].map(d=>`R[14]==${hex((ROM+p+d)|1)}`);
        for(const [off,extra] of [[0x50,returns.slice(0,2)],[0x8e,returns]]){
            const call="NativeMaxmodInstrument.metadata(g,R[9],R[6],R[4],R[10],R[14],0)";
            sites.set(ROM+p+off,{guard:`(${extra.join("||")})&&R[3]==R[9]&&${call}>=0`,assignment:`R[3]=${call};`});
        }
        for(const [off,lane,extra] of [[0x58,1,returns.slice(0,2)],[0x98,2,returns]]){
            const call=`NativeMaxmodInstrument.envelopeHeader(g,R[9],R[3],R[6],R[4],R[10],R[14],${lane})`;
            sites.set(ROM+p+off,{guard:`(${extra.join("||")})&&${call}>=0`,assignment:`R[3]=${call};`});
        }
    }
    for(const p of find(rom,0xf800,0xf000,0xc4,rom.length-25)){
        const hi=h(p),lo=h(p+2);
        if((lo&0xf800)!==0xf800||
            !directory.instrumentFunctions.has(ROM+p+4+((hi<<21)>>9)+2*(lo&2047)))continue;
        for(const f of forms){
            if(p+4+2*f.body.length>rom.length||
                !f.pre.every((op,i)=>h(p-2*f.pre.length+2*i)===op)||
                !f.body.every((op,i)=>op===null?(h(p+4+2*i)&0xff00)===0x4b00:h(p+4+2*i)===op))continue;
            const ret=hex((ROM+p+4)|1);
            for(const [delta,rd,role] of f.fields){
                const call=`NativeMaxmodInstrument.metadata(g,R[0],R[6],R[4],R[10],${ret},${role})`;
                sites.set(ROM+p+delta,{guard:`${call}>=0`,assignment:`R[${rd}]=${call};`});
            }
            if(f.aliases)followEnvelopeAliases(p);
            if(sites.size>32)return new Map();
        }
    }
    return sites;
}
function envelopeEvalSites(rom,banks,evaluators,sites,directSites){
    // Exact evaluator ABI, including original LR save and loop-point/index arithmetic.
    const shape=[0xb5f0,0x4647,0x46ce,0x4689,0xb580,0x0005,0x9807,0x0019,
        0x4684,0x464b,0x781c,0x4663,0x1ca6,0x00b7,0x46b8,0x19d7,
        0x78bf,0x8828,0x067f,0x0cff,0x601f,0x2800,0xd11f,0x7897,
        0x42a7,0xd103,0x8028,0x7854,0x2002,0xe007,0x7917,0x42a7,
        0xd10c,0x7dcb,0x07db,0xd509,0x8028,0x78d4,0x464b,0x701c,
        0xbcc0,0x46b9,0x46b0,0xbcf0,0xbc02,0x4708,0x7953,0x3b01,
        0x041b,0x0c1b,0x429c,0xd109,0x2300,0x802b,0xe7e4,0x4643,
        0x5e9b,0x4343,0x10db,0x19db,0x4667,0x603b,0x00b6,0x1992,
        0x8852,0x3001,0x0400,0x0c00,0x09d2,0x4282,0xd103,0x2000,
        0x3401,0x0624,0x0e24,0x8028,0xe7ce];
    const ops=[[16,7,"R[2]","R[7]+2",0],[23,7,"R[2]","R[2]+2",1],
        [27,4,"R[2]","R[2]+1",2],[30,7,"R[2]","R[2]+4",3],
        [37,4,"R[2]","R[2]+3",4],[46,3,"R[2]","R[2]+5",5],
        [56,3,"R[2]","R[3]+R[2]",6],[64,2,"R[2]-R[6]","R[2]+2",7]];
    const returns=new Map();
    for(const {source,dest,bytes,instructions} of banks){
        if(source-ROM<0xc0||source-ROM+bytes>rom.length)continue;
        const thumb=new Set(instructions?.filter(x=>x.thumb&&x.width===2).map(x=>x.offset));
        for(const [target,callers] of evaluators){
            const off=(target&~1)-dest;
            if(!(target&1)||off<0||off+2*shape.length>bytes||
                !shape.every((op,i)=>thumb.has(off+2*i)&&rom.readUInt16LE(source-ROM+off+2*i)===op))continue;
            for(const {ret,lane,caller} of callers){
                returns.set(ret,lane);
                // The checked epilogue returns through R1, not LR. Its LR
                // still holds the instrument operand copied from caller R9.
                const after=lane===0?[0x50,0x58,0x8e,0x98]:[0x8e,0x98];
                for(const delta of after){
                    const key=caller+delta,old=directSites.get(key);
                    if(!old)continue;
                    const mark=old.guard.indexOf(")&&");
                    directSites.set(key,{...old,guard:old.guard.slice(0,mark)+
                        "||R[14]==R[9])"+old.guard.slice(mark+1)});
                }
            }
            for(const [i,rd,base,address,kind] of ops){
                const call=`NativeMaxmodInstrument.evaluate(g,R[14],${base},${address},R[4],R[13],R[10],${kind})`;
                sites.set(`${source}:${dest}:${off+2*i}`,{guard:`${call}!=-65536`,assignment:`R[${rd}]=${call};`});
            }
        }
    }
    return returns;
}
function prepare(rom,directory,banks){
    const sites=new Map();
    if(!directory?.instrumentFunctions?.size)return {sites,directSites:new Map()};
    const records=descriptors(rom,directory),w=p=>rom.readUInt32LE(p);
    let voice=false;
    if(!records.size)return {sites};
    const shape=[
        0xe1d030d9,0xe3530000,0xe5d52016,0xaa000006,0xe3540000,0x11d030b8,0x15c43015,
        0xe5c52007,0xe5d50007,0xe8bd4070,0xe12fff1e,0xe1d030b8,0xe1a03883,0xe1a038a3,
        0xe0800082,0xe19030b3,0xe3540000,0xe5c53007,0x11a03423,0x15c43015,
    ];
    for(const bank of banks){
        const {source,dest,bytes}=bank,p=source-ROM;
        if((source|dest)&3||p<0xc0||!Number.isInteger(bytes)||p+bytes>rom.length||
            dest<0x03000000||dest+bytes>0x03007ffc)continue;
        voice=voiceSites(rom,directory,bank,sites)||voice;
        if(sites.size>32)return {sites:new Map()};
        const arm=new Set((bank.instructions??[]).filter(x=>!x.thumb&&x.width===4).map(x=>x.offset));
        for(const off of arm){
            if(off<0||off+4+shape.length*4>bytes||(off&3))continue;
            const bl=w(p+off);
            if(bl>>>24!==0xeb||!shape.every((word,i)=>arm.has(off+4+4*i)&&w(p+off+4+4*i)===word))continue;
            const veneer=off+8+(((bl<<8)>>8)*4);
            if(veneer<0||veneer+12>bytes||!arm.has(veneer)||!arm.has(veneer+4)||
                w(p+veneer)!==0xe59fc000||w(p+veneer+4)!==0xe12fff1c)continue;
            const target=w(p+veneer+8);
            if(!(target&1)||!directory.instrumentFunctions.has(target-1))continue;
            const lr=hex(dest+off+4);
            for(const [delta,mode] of [[4,0],[0x18,1],[0x30,2],[0x40,3]]){
                if(mode===3&&!Array.from(records.values()).some(r=>r.kind==="mapped"))continue;
                const call=mode===3?`NativeMaxmodInstrument.notePair(g,R[0],R[1],R[2],R[3],${lr})`:
                    `NativeMaxmodInstrument.selector(g,R[0],R[1],${lr},${mode})`;
                const value=mode===0?`(byte)(${call}>>>8)`:call;
                sites.set(`${source}:${dest}:${off+delta}`,{guard:`${mode===1?"g.cond(1)&&":""}${call}>=0`,assignment:`R[3]=${value};`});
            }
            if(sites.size>32)return {sites:new Map()};
        }
    }
    const evaluators=new Map(),directSites=directMetadataSites(rom,directory,evaluators),
        envelopeReturns=envelopeEvalSites(rom,banks,evaluators,sites,directSites);
    return {sites,directSites,records,owner:directory.owner,voice,envelopeReturns};
}
function emit(dir,plan){
    if(!plan?.sites.size&&!plan?.directSites?.size)return;
    const {records,owner,voice,directSites,envelopeReturns}=plan,out=["package com.gba2apk.game;","final class NativeMaxmodInstrument {"];
    out.push(`private static boolean bank(Game g){return Program.NO_CARTRIDGE&&`+
        `g.rw(${hex(owner.bankSlot)})==${hex(owner.bankAddress)}&&g.rw(${hex(owner.bankCountSlot)})==${owner.moduleCount};}`);
    out.push("private static boolean owner(Game g,int ret){return g.R[14]==ret&&bank(g);}");
    if(voice||directSites?.size)out.push("private static boolean ram(int p){return (p&3)==0&&((p>=0x02000000&&p<=0x0203ffe8)||"+
        "(p>=0x03000000&&p<=0x03007fe8));}");
    if(voice){
        out.push("static int voice(Game g,int base,int player,int channel,int ret,int role){",
            "if(!owner(g,ret)||!ram(player)||!ram(channel))return -1;",
            "int body=g.rw(player+20),table=g.rw(player+8),slot=g.rb(channel+9);switch(base){");
        for(const [addr,{index,fields:f}] of records){
            if(f.action>3)continue;
            out.push(`case ${hex(addr)}:if(slot!=${index+1}||body!=${hex(f.body)}||table!=${hex(f.table)})return -1;`,
                `return role==0?${f.action}:role==1?${f.envelopes}:role==2?${f.pan}:-1;`);
        }
        out.push("default:return -1;}}");
    }
    if(directSites?.size){
        out.push("static int metadata(Game g,int base,int player,int channel,int slot,int ret,int role){",
            "if(!owner(g,ret)||!ram(player)||!ram(channel)||g.rb(channel+18)!=slot)return -1;",
            "int body=g.rw(player+20),table=g.rw(player+8);switch(base){");
        for(const [addr,{index,fields:f}] of records){
            out.push(`case ${hex(addr)}:if(slot!=${index+1}||body!=${hex(f.body)}||table!=${hex(f.table)})return -1;`,
                `return role==0?${f.envelopes}:role==1?${f.volumeEnvelopeBytes}:role==2?${f.fade}:role==3?${f.volume}:-1;`);
        }
        out.push("default:return -1;}}",
            "static int envelopeHeader(Game g,int base,int address,int player,int channel,int slot,int ret,int kind){",
            "if(!owner(g,ret)||!ram(player)||!ram(channel)||g.rb(channel+18)!=slot)return -1;",
            "int body=g.rw(player+20),table=g.rw(player+8);switch(base){");
        for(const [addr,{index,fields:f}] of records){
            const {envelopeHeaders:e}=f;
            if(!e[1]&&!e[2])continue;
            out.push(`case ${hex(addr)}:if(slot!=${index+1}||body!=${hex(f.body)}||table!=${hex(f.table)})return -1;`);
            if(e[1])out.push(`if(kind==1&&address==${hex(addr+e[1].offset)})return ${e[1].bytes};`);
            if(e[2])out.push(`if(kind==2&&address==${hex(addr+e[2].offset)})return ${e[2].filter};`);
            out.push("return -1;");
        }
        out.push("default:return -1;}}");
    }
    if(envelopeReturns?.size){
        out.push("static int evaluate(Game g,int instrument,int envelope,int address,int node,int sp,int slot,int role){",
            "final int missing=-65536;if(!bank(g)||!ram(sp)||sp==0x0203ffe8||sp==0x03007fe8)return missing;",
            "int lane;switch(g.rw(sp+24)){");
        for(const [ret,lane] of envelopeReturns)out.push(`case ${hex(ret)}:lane=${lane};break;`);
        out.push("default:return missing;}int channel=g.rw(sp+8),player=g.rw(sp+16);",
            "if(!ram(player)||!ram(channel)||g.rb(channel+18)!=slot)return missing;",
            "int body=g.rw(player+20),table=g.rw(player+8);switch(instrument){");
        for(const [addr,{index,fields:f}] of records){
            if(!f.envelopeHeaders.some(e=>e.nodes.length))continue;
            out.push(`case ${hex(addr)}:if(slot!=${index+1}||body!=${hex(f.body)}||table!=${hex(f.table)})return missing;`);
            for(const [lane,e] of f.envelopeHeaders.entries()){
                if(!e?.nodes.length||![...envelopeReturns.values()].includes(lane))continue;
                out.push(`if(lane==${lane}&&envelope==${hex(addr+e.offset)}){`,
                    `if(role>=1&&role<=5){int d=role==1?2:role==2?1:role==3?4:role==4?3:5;`,
                    `return address==envelope+d?(role==1?${e.loopEnd}:role==2?${e.loopStart}:role==3?${e.sustainEnd}:role==4?${e.sustainStart}:${e.nodes.length}):missing;}`,
                    `if(node<0||node>=${e.nodes.length})return missing;`,
                    `if(address!=envelope+4*node+(role==6?8:10))return missing;switch(node){`);
                for(const [i,n] of e.nodes.entries())out.push(`case ${i}:return role==0?${(n.time<<7|n.value)&255}:role==6?${n.slope}:role==7?${n.time<<7|n.value}:missing;`);
                out.push("default:return missing;}}");
            }
            out.push("return missing;");
        }
        out.push("default:return missing;}}");
    }
    out.push("static int selector(Game g,int base,int index,int ret,int mode){if(!owner(g,ret))return -1;switch(base){");
    for(const [addr,r] of records)out.push(r.kind==="single"?
        `case ${hex(addr)}:return index==${r.index*4}&&mode!=2?0x8000|${r.sample}:-1;`:
        `case ${hex(addr)}:return index==${r.index*4}&&mode!=1?${r.offset}:-1;`);
    out.push("default:return -1;}}",
        "static int notePair(Game g,int address,int index,int note,int map,int ret){",
        "if(note<0||note>=120||!owner(g,ret))return -1;switch(address-(note<<1)){");
    for(const [addr,r] of records)if(r.kind==="mapped"){
        const lanes=r.lanes.map(({note,sample})=>(note|(sample<<8)).toString(16).padStart(4,"0")).join("");
        out.push(`case ${hex(addr)}:return index==${r.index*4}&&map==${r.offset}?pair("${lanes}",note):-1;`);
    }
    out.push("default:return -1;}}",
        "private static int pair(String s,int note){int p=note<<2;return Character.digit(s.charAt(p),16)<<12|"+
        "Character.digit(s.charAt(p+1),16)<<8|Character.digit(s.charAt(p+2),16)<<4|Character.digit(s.charAt(p+3),16);}}");
    fs.writeFileSync(path.join(dir,"NativeMaxmodInstrument.java"),out.join("\n")+"\n",{flag:"wx"});
}
module.exports={prepare,emit};
