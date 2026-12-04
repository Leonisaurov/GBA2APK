"use strict";

const {proveDispatch}=require("./script-special-call");
const ROM=0x08000000;
const overlaps=(a,n,b,m)=>a<b+m&&b<a+n;

// Read only the selected trainer classes and their one shared native branch.
// A caller must separately establish script ownership and emit the native code.
function proveMusic(rom,{dispatch,ids,opponent,modeRAM}={},fence=()=>false){
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const ram=(p,n)=>Number.isInteger(p)&&((p>=0x02000000&&p<=0x02040000-n)||(p>=0x03000000&&p<=0x03008000-n));
    const b=p=>rom.readUInt8(p-ROM),h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const branch=p=>fit(p,2)&&(h(p)&0xf800)===0xe000?p+4+((h(p)<<21)>>20):-1;
    const lit=(p,i)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|i<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    if(!(dispatch?.callback&1)||!Array.isArray(ids)||ids.length>16||
        new Set(ids).size!==ids.length||ids.some(x=>!Number.isInteger(x)||x<1||x>1023)||
        !ram(opponent,2)||(opponent&1)||!ram(modeRAM,2)||(modeRAM&1)||modeRAM===opponent||typeof fence!=="function")return null;
    const a=dispatch.callback-1,c=bl(a+32),trainer=lit(a+28,0),table=lit(c+4,2),bank=lit(a+46,1),quest=lit(a+2,0);
    if(!eq(a,[0xb500])||!quest||!ram(quest.v,1)||!eq(a+4,[0x7800,0x3802,0x0600,0x0e00,0x2801,0xd942])||lit(a+16,0)?.v!==modeRAM||!eq(a+18,[0x8800,0x2801,0xd03e,0x2808,0xd03c])||!trainer||trainer.v!==opponent||!eq(a+30,[0x8800])||
        !eq(c,[0x0400,0x0c00])||!table||(table.v&3)||
        !eq(c+6,[0x0081,0x1809,0x00c9,0x1889,0x7889,0x207f,0x4008,0x4770])||
        !eq(a+36,[0x0600,0x0e00,0x280d,0xd831,0x0080])||!bank||(bank.v&3)||
        !eq(a+48,[0x1840,0x6800,0x4687])||!fit(bank.v,14*4))return null;
    const addresses=ids.map(id=>table.v+40*id+2);
    if(addresses.some(p=>!fit(p,1)||fence(p,1)!==false)||fence(bank.v,4)!==false)return null;
    const target=w(bank.v),song=lit(target,0),enqueue=branch(target+2),queue=bl(enqueue);
    if(!song||song.v<1||song.v>65535||!fit(queue,2)||!eq(enqueue+4,[0xbc01,0x4700]))return null;
    const code=[[a,54],[c,22],[bank.v,56],[target,4],[song.at,4],[enqueue,8],[trainer.at,4],[table.at,4],[bank.at,4]];
    if(addresses.some(p=>code.some(([start,n])=>overlaps(p,1,start,n))))return null;
    const rows=addresses.map((address,i)=>({id:ids[i],address,value:b(address)}));
    if(rows.some(r=>(r.value&127)!==0))return null;
    return {trainerBase:table.v,rows,opponent,questState:quest.v,song:song.v,queue:queue|1,
        category:{site:a+50,cell:bank.v,target},classByte:{site:c+14,link:(a+36)|1,target:c|1},
        targets:[a|1,c|1,target|1,queue|1]};
}

// Early code roots only; no result can be used to inline table or script reads.
function nominate(rom,{engine,mode}={}){
    const R=ROM,fit=(p,n)=>Number.isInteger(p)&&p>=R+0xc0&&p<=R+rom.length-n,
        h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R),b=p=>rom.readUInt8(p-R);
    if(!engine||!fit(mode?.child,16))return [];
    const child=mode.child,apply=h(child+1),motion=w(child+3),wait=h(child+8);
    if(apply!==0x800f||wait!==0||!fit(motion,2)||h(motion)!==0xfe67||
        h(child+11)!==0x38||h(child+14)!==0x187)return [];
    const command=p=>{
        const opcode=b(p),slot=engine.base+4*opcode;
        return fit(slot,4)&&slot<engine.end?{offset:p,opcode,target:w(slot)}:null;
    };
    const prefix=[command(child),command(child+7)];
    if(prefix.some(x=>!x||!(x.target&1)||!fit(x.target-1,4))||
        h(prefix[0].target-1)!==0xb530||h(prefix[1].target-1)!==0xb510)return [];
    const music=command(child+10),quest=command(child+13);
    if(!music||!quest||music.target!==quest.target)return [];
    const [m,q]=[[music,0x38],[quest,0x187]].map(([r,id])=>proveDispatch(rom,{...engine,...r,operands:[id]}));
    if(!m||!q||!fit(q.callback-1,12)||h(q.callback-1)!==0x4802||
        h(q.callback+1)!==0x4903||h(q.callback+3)!==0x7809||h(q.callback+5)!==0x8001||h(q.callback+7)!==0x4770)return [];
    const receipt=proveMusic(rom,{dispatch:m,ids:[],opponent:mode.opponent,modeRAM:mode.modeRAM});
    return receipt?[...receipt.targets,q.callback]:[];
}

function prepare(rom,{absent}={},fence=()=>false){
    const parser=absent?.parser,offset=absent?.frontier;
    if(absent?.kind!=="trainer-child-motion-absent"||parser?.kind!=="trainer-battle-parser-mode9"||
        offset!==parser.child+10||typeof fence!=="function"||fence(offset,3)!==false||
        offset<ROM||offset>ROM+rom.length-3)return null;
    const opcode=rom.readUInt8(offset-ROM),slot=parser.base+opcode*4-ROM;
    if(!Number.isInteger(slot)||slot<0||slot>rom.length-4||rom.readUInt16LE(offset+1-ROM)!==0x38)return null;
    const record={offset,opcode,target:rom.readUInt32LE(slot),kind:"trainer-encounter-music",params:[2],operands:[0x38]};
    const dispatch=proveDispatch(rom,{...record,base:parser.base,end:parser.end,runner:parser.runner});
    if(!dispatch||fence(dispatch.cell,4)!==false)return null;
    const ids=parser.records.map(r=>r.operands[1]);
    if(ids.length!==3)return null;
    const music=proveMusic(rom,{dispatch,ids,opponent:parser.descRows[1]?.dst,modeRAM:parser.modeRAM},fence);
    return music&&{kind:"trainer-child-encounter-music",parser,absent,offset,frontier:offset+3,
        records:[record],dispatch,...music};
}
function source(q,owner){
    if(q?.kind!=="trainer-child-encounter-music"||q.rows?.length!==3||typeof owner!=="string"||!owner)return null;
    const H=n=>"0x"+(n>>>0).toString(16),d=q.dispatch,c=q.classByte,t=q.category,ctx=q.absent.ctx;
    const returns=(d.wrapper+26)|1;
    return [
        `private static boolean active(Game g){return (${owner});}`,
        "static int special(Game g,int p){int[] r=g.R;int sp=r[13];",
        `if(p==${H(d.cell)}&&r[1]==p&&r[0]==${H(d.tableEnd)}&&r[4]==${H(ctx)}&&r[14]==${H(d.link)}&&`,
        `g.copyStackWordAvailable(0)&&g.copyStackWord(0)==${H(d.caller)}&&g.copyStackWordAvailable(${H(ctx+8)}-sp)&&`,
        `g.copyStackWord(${H(ctx+8)}-sp)==${H(d.cursor)}&&active(g))return g.readProvedCartWord(p,${H(d.callback)});return -1;}`,
        "private static boolean held(Game g){int sp=g.R[13];",
        `return g.copyStackWordAvailable(0)&&g.copyStackWord(0)==${H(returns)}&&g.copyStackWordAvailable(4)&&g.copyStackWord(4)==${H(d.caller)}&&`,
        `g.copyStackWordAvailable(${H(ctx+8)}-sp)&&g.copyStackWord(${H(ctx+8)}-sp)==${H(d.cursor)}&&active(g);}`,
        "static int classByte(Game g){int[] r=g.R;",
        `if(r[2]!=${H(q.trainerBase)}||r[14]!=${H(c.link)}||!held(g)||g.rh(${H(q.opponent)})!=r[0])return -1;`,
        "switch(r[0]){",
        ...q.rows.map(x=>`case ${x.id}:return r[1]==${H(x.address-2)}?g.readProvedCartByte(r[1]+2,${x.value}):-1;`),
        "default:return -1;}}",
        "static int category(Game g){int[] r=g.R;",
        `if(r[0]!=${H(t.cell)}||r[1]!=${H(t.cell)}||r[14]!=${H(c.link)}||!held(g))return -1;`,
        `return g.readProvedCartWord(r[0],${H(t.target)});}`
    ].join("\n");
}
module.exports={nominate,proveMusic,prepare,source};
