"use strict";
const ROM=0x08000000;
const overlap=(a,n,b,m)=>a<b+m&&b<a+n;

// Native command and launch ABI only. This does not certify transition
// tables, battle rendering, rosters, or the following script opcode.
function prove(rom,{tag,mode,flags}={}){
    const fit=(p,n)=>Number.isInteger(p)&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const ram=(p,n)=>Number.isInteger(p)&&((p>=0x02000000&&p<=0x02040000-n)||(p>=0x03000000&&p<=0x03008000-n));
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,i)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|i<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?w(at):null;
    };
    if(!(tag&1)||!ram(mode,1)||!ram(flags,2)||(flags&1)||overlap(mode,1,flags,2))return null;
    const a=tag-1,e=bl(a+2),m=bl(e+8),f=bl(e+20),battle=lit(e+2,4),main=lit(e+40,1),
        cb=lit(e+42,0),transition=bl(e+46),pause=bl(e+50),run=lit(pause,1);
    if(!eq(a,[0xb500])||!eq(a+6,[0x2001,0xbc02,0x4708])||
        !eq(e,[0xb510])||!eq(e+4,[0x2008,0x6020])||!eq(e+12,[0x0600,0x0e00,0x2809,0xd109])||
        !eq(e+24,[0x2103,0x4001,0x2900,0xd003,0x6820,0x2110,0x4308,0x6020])||
        !eq(e+44,[0x6088])||!eq(e+54,[0xbc10,0xbc01,0x4700])||
        lit(m,0)!==mode||!eq(m+2,[0x7800,0x4770])||lit(f,0)!==flags||!eq(f+2,[0x8800,0x4770])||
        !eq(pause+2,[0x2001,0x7008,0x4770])||!ram(run,1)||!ram(battle,4)||(battle&3)||
        !ram(main,12)||(main&3)||!(cb&1)||!fit(cb-1,2)||!fit(transition,2)||
        [[run,1],[battle,4],[main,12],[mode,1],[flags,2]].some(([p,n],i,all)=>
            all.slice(0,i).some(([q,z])=>overlap(p,n,q,z))))return null;
    return {tag,native:{battle,main,callback:cb,transition,pause,run},targets:[tag,e|1,cb,transition|1]};
}

function prepare(rom,{quest}={},fence=()=>false){
    const parser=quest?.motion?.parser,offset=quest?.frontier;
    if(quest?.kind!=="trainer-child-quest-state"||parser?.kind!=="trainer-battle-parser-mode9"||
        quest.offset!==parser.child+13||offset!==parser.child+27||quest.taken===offset||
        quest.records?.length!==3||quest.records[0].offset!==quest.offset||
        quest.records[2].offset!==offset-6||quest.records[2].operands?.[1]!==quest.taken||
        !Number.isInteger(offset)||offset<ROM+0xc0||offset>=ROM+rom.length||
        typeof fence!=="function"||fence(offset,1)!==false)return null;
    if(rom.readUInt16LE(offset-13-ROM)!==0x187||rom.readUInt16LE(offset-10-ROM)!==0x800d||
        rom.readUInt16LE(offset-8-ROM)!==2||rom.readUInt8(offset-5-ROM)!==1||
        rom.readUInt32LE(offset-4-ROM)!==quest.taken)return null;
    const opcode=rom.readUInt8(offset-ROM),slot=parser.base+4*opcode;
    if(slot>=parser.end||slot<ROM+0xc0||slot>ROM+rom.length-4)return null;
    const target=rom.readUInt32LE(slot-ROM);
    const native=prove(rom,{tag:target,mode:parser.modeRAM,flags:parser.descRows[2]?.dst});
    return native&&{kind:"rival-trainer-encounter",quest,offset,frontier:offset+1,
        records:[{offset,opcode,target,kind:"trainer-encounter",params:[],operands:[]}],...native};
}
function nominateReceipt(rom,{engine,mode}={}){
    const fit=(p,n)=>Number.isInteger(p)&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const p=mode?.child+27;
    if(!engine||!fit(p-14,15)||rom.readUInt16LE(p-13-ROM)!==0x187||
        rom.readUInt16LE(p-10-ROM)!==0x800d||rom.readUInt16LE(p-8-ROM)!==2||
        rom.readUInt8(p-5-ROM)!==1)return null;
    const taken=rom.readUInt32LE(p-4-ROM);
    if(!fit(taken,1)||overlap(taken,1,p-14,15))return null;
    const s=engine.base+4*rom.readUInt8(p-ROM);
    if(!fit(s,4)||s>=engine.end)return null;
    const q=prove(rom,{tag:rom.readUInt32LE(s-ROM),mode:mode.modeRAM,flags:mode.flags});
    return q&&{kind:"rival-trainer-encounter",...q};
}
function nominate(rom,args){return nominateReceipt(rom,args)?.targets??[];}
module.exports={prove,prepare,nominate,nominateReceipt};
